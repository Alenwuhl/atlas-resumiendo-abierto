import type { CutPlane } from './engine'
import type { StudyData, Unit } from './study'
import type { Bounds, SystemKey, Vec3 } from './types'

/* ---------- colours of the muscles ---------- */

/** `parts` tells apart the parts of what is isolated. */
export type Palette = 'natural' | 'function' | 'nerve' | 'parts'
export const NO_DATA = '#cfc4b6'

/** The model gives each muscle one main function. */
export const FUNCTION_COLORS: Record<string, { name: string; color: string }> = {
  flexion: { name: 'Flexión', color: '#d8453b' },
  extension: { name: 'Extensión', color: '#2f7fc1' },
  abduction: { name: 'Abducción', color: '#e79a22' },
  adduction: { name: 'Aducción', color: '#7d54b0' },
  'medial-rotation': { name: 'Rotación medial', color: '#2f9a72' },
  'lateral-rotation': { name: 'Rotación lateral', color: '#c2508f' },
  elevation: { name: 'Elevación', color: '#8aa52c' },
  depression: { name: 'Descenso', color: '#8a6748' },
  'two-joints': { name: 'Biarticular', color: '#1f9fae' },
}

function hsl(h: number, s: number, l: number): string {
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${channel(0)}${channel(8)}${channel(4)}`
}

export const nerveColors = (study: StudyData): Map<string, string> =>
  distinctColors([...new Set(study.groups.flatMap((g) => g.card?.nerve || []))])

/** One colour each: twelve hues in as many tones as it takes. */
export function distinctColors(keys: string[]): Map<string, string> {
  const tones: Array<[number, number]> = [
    [0.58, 0.47],
    [0.45, 0.68],
    [0.55, 0.3],
    [0.35, 0.5],
  ]
  return new Map(
    keys.map((key, i) => {
      const [s, l] = tones[Math.floor(i / 12) % tones.length] ?? [0.6, 0.5]
      // Steps of five twelfths keep neighbours in the list far apart in hue.
      return [key, hsl((((i * 5) % 12) * 30 + Math.floor(i / 12) * 10) % 360, s, l)]
    }),
  )
}

export function paletteColor(
  palette: Palette,
  unit: Unit,
  entry: string,
  study: StudyData,
  nerves: Map<string, string>,
): string | null {
  if (palette === 'natural' || palette === 'parts' || unit.system !== 'm') return null
  if (palette === 'function') {
    return FUNCTION_COLORS[study.functions[entry] ?? '']?.color ?? NO_DATA
  }
  return nerves.get(unit.card?.nerve ?? '') ?? NO_DATA
}

/* ---------- cut ---------- */

export type CutAxis = 'frontal' | 'sagittal' | 'transverse'

export const CUTS: Record<
  CutAxis,
  {
    name: string
    hint: string
    normal: Vec3
    from: number
    to: number
    turn: number
    rise?: number
  }
> = {
  frontal: {
    name: 'Frontal',
    hint: 'Plano frontal o coronal: avanza de anterior a posterior.',
    normal: [0, 0, 1],
    from: 0.2,
    to: -0.2,
    turn: 0,
  },
  sagittal: {
    name: 'Sagital',
    hint: 'Plano sagital: avanza de izquierda a derecha.',
    normal: [1, 0, 0],
    // The arms of the female model hang farther out.
    from: 0.46,
    to: -0.46,
    turn: 55,
  },
  transverse: {
    name: 'Transversal',
    hint: 'Plano transversal: avanza de superior a inferior.',
    normal: [0, 1, 0],
    from: 1.78,
    to: 0,
    turn: 0,
    rise: 1.3,
  },
}

/** Where to look at a cut from: always the side with the section. */
export const cutTurn = (axis: CutAxis, flipped: boolean) => {
  const { turn, rise } = CUTS[axis]
  if (!flipped) return { turn, rise }
  return rise ? { turn, rise: -rise } : { turn: axis === 'frontal' ? 180 : -turn, rise }
}

/** `advance` goes from 0, where nothing is cut yet, to 100. */
export function cutPlane(
  axis: CutAxis,
  advance: number,
  flipped = false,
  /** What is cut, when it isn't the whole body: the plane goes from one end of it to the other. */
  box: Bounds | null = null,
): CutPlane {
  const { normal } = CUTS[axis]
  const { from, to } = box ? cutSpan(axis, box) : CUTS[axis]
  const share = Math.min(100, Math.max(0, advance)) / 100
  const at = from + (to - from) * share
  // The same plane seen from the other side: what was gone stays, and the other way round.
  return flipped ? { normal: [-normal[0], -normal[1], -normal[2]], at: -at } : { normal, at }
}

/** Just past both ends, so that at 0 all of it is there and at 100 nothing is. */
function cutSpan(axis: CutAxis, { min, max }: Bounds) {
  const i = CUTS[axis].normal.indexOf(1)
  const [low = 0, high = 0] = [min[i], max[i]]
  const spare = (high - low) * 0.01
  return { from: high + spare, to: low - spare }
}

/* ---------- spread ---------- */

/** The parts of one thing come apart from its own middle, never farther than about its size. */
export function partsOffset({ min, max }: Bounds, all: Bounds): Vec3 {
  const middle = (b: Bounds, i: 0 | 1 | 2) => (b.min[i] + b.max[i]) / 2
  const axes = [0, 1, 2] as const
  const size = Math.hypot(...axes.map((i) => all.max[i] - all.min[i]))
  const away = axes.map((i) => (min[i] + max[i]) / 2 - middle(all, i))
  const far = Math.hypot(...away)
  if (far < 1e-6 || !size) return [0, 0, 0]
  const reach = Math.min(far * 1.1 + size * 0.1, size * 0.7) / far
  return away.map((d) => d * reach) as Vec3
}

/** How far each tissue moves out. Superficial ones go farther, bones stay closest. */
const REACH: Record<SystemKey, number> = {
  h: 0,
  c: 0.1,
  o: 0.5,
  e: 0.25,
  m: 1.35,
  f: 1.3,
  p: 1.7,
  a: 0.35,
  v: 0.4,
  n: 0.45,
  l: 0.5,
}

/** Where a piece goes when the body is spread apart, away from its axis. */
export function spreadOffset(system: SystemKey, depth: number, { min, max }: Bounds): Vec3 {
  const x = (min[0] + max[0]) / 2
  const y = (min[1] + max[1]) / 2
  const z = (min[2] + max[2]) / 2 + 0.01
  const away = Math.hypot(x, z) || 1
  const reach = system === 'm' ? REACH.m - (depth || 3) * 0.28 : REACH[system]
  return [
    x * 0.55 * (system === 'h' ? 0.7 : 1) + (x / away) * 0.16 * reach,
    (y - 0.95) * 0.16,
    (z / away) * 0.3 * reach,
  ]
}
