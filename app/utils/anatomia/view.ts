import { SYSTEMS } from './catalog'
import type { Palette } from './tools'
import type { Piece, RegionKey, Sex, SystemKey } from './types'

/** What the reader chose to see. Plain data, so undo is keeping the previous value. */
export interface AtlasView {
  systems: Record<SystemKey, boolean>
  /** 1 every muscle, 2 without the superficial ones, 3 only the deep ones. */
  depth: number
  region: RegionKey | null
  hidden: number[]
  ghosted: number[]
  /** When set, only these pieces show. */
  isolated: number[] | null
  /** Soft tissue turns transparent, to see the rest through it. */
  seeThrough: boolean
  /** Skin and fasciae let the rest be seen: with everything on, they are all there would be. */
  sheerWraps: boolean
  palette: Palette
  sex: Sex
}

/** The chosen structure, as far as drawing is concerned. */
export interface Focus {
  ids: ReadonlySet<number>
  /** Its own system, or null when it is made of several structures. */
  system: SystemKey | null
  /** Others cover it, so they turn transparent. */
  cleared: boolean
  /** Not even the bones or its own system stay solid around it. */
  bare?: boolean
  /** Pieces that are the same as the chosen one, drawn whole: they would show through it. */
  instead?: ReadonlySet<number>
}

/** What transparency applies to: what wraps or fills the body. */
const WRAPPING: ReadonlySet<SystemKey> = new Set(['m', 'f', 'p', 'o', 'e'])

/** What goes around everything else. */
export const isWrap = (key: SystemKey) => key === 'p' || key === 'f'

export const HIDDEN = 0
export const SOLID = 1
export const GHOST = 2
/** Made transparent on purpose: faint, but still there to be seen. */
export const VEIL = 3
export type PieceState = typeof HIDDEN | typeof SOLID | typeof GHOST | typeof VEIL

export function initialView(sex: Sex = 'm'): AtlasView {
  return {
    systems: Object.fromEntries(SYSTEMS.map((s) => [s.key, s.on])) as Record<SystemKey, boolean>,
    depth: 1,
    region: null,
    hidden: [],
    ghosted: [],
    isolated: null,
    seeThrough: false,
    sheerWraps: false,
    palette: 'natural',
    sex,
  }
}

/** Its own region, or one that shows it for context. */
export const showsIn = (piece: Piece, region: RegionKey) =>
  piece.region === region || piece.context === region

/** How one piece is drawn. */
export function pieceState(piece: Piece, view: AtlasView, focus: Focus | null = null): PieceState {
  if (piece.sex && piece.sex !== view.sex) return HIDDEN
  if (view.hidden.includes(piece.id)) return HIDDEN
  if (view.isolated) return view.isolated.includes(piece.id) ? SOLID : HIDDEN
  // Inside others, whatever system or region is on: it shows only while it is the chosen one.
  if (piece.extra) {
    if (!focus?.ids.has(piece.id)) return HIDDEN
    return view.ghosted.includes(piece.id) ? VEIL : SOLID
  }
  if (!view.systems[piece.system]) return HIDDEN
  if (view.region && !showsIn(piece, view.region)) return HIDDEN
  // The source gives no depth for a few muscles: treat them as deep, so they never vanish.
  if (piece.system === 'm' && (piece.depth || 3) < view.depth) return HIDDEN
  if (view.ghosted.includes(piece.id)) return VEIL
  if (focus?.ids.has(piece.id)) return SOLID
  if (focus?.instead?.has(piece.id)) return HIDDEN
  if (piece.sheer) return GHOST
  if (view.sheerWraps && isWrap(piece.system)) return GHOST
  if (view.seeThrough && WRAPPING.has(piece.system)) return GHOST
  if (focus?.bare) return GHOST
  if (focus?.cleared) {
    const keep = piece.system === 'h' || (piece.system === focus.system && focus.system !== 'm')
    if (!keep) return GHOST
  }
  return SOLID
}

/** While a muscle's insertions show: the bones, and the muscle as a ghost. */
export const stateWithInsertions = (piece: Piece, focus: Focus): PieceState =>
  focus.ids.has(piece.id) ? GHOST : piece.system === 'h' ? SOLID : HIDDEN

/** Every system at once, with nothing missing inside them. The ones that are locked stay as they are. */
export const withEverySystem = (v: AtlasView, keys: SystemKey[], on: boolean): AtlasView => ({
  ...v,
  isolated: null,
  systems: { ...v.systems, ...Object.fromEntries(keys.map((key) => [key, on])) },
  ...(on && { depth: 1, hidden: [], ghosted: [], sheerWraps: true }),
})

/** Isolation would swallow the change, so choosing systems, regions or depth ends it. */
export const withSystem = (v: AtlasView, key: SystemKey, on: boolean): AtlasView => ({
  ...v,
  isolated: null,
  // Asked for by its name, it comes whole.
  sheerWraps: v.sheerWraps && !(on && isWrap(key)),
  systems: { ...v.systems, [key]: on },
})

export const isOnlySystem = (v: AtlasView, key: SystemKey) =>
  SYSTEMS.every((s) => v.systems[s.key] === (s.key === key))

/** Show one system alone, or go back to the usual set when it already is. */
export function withOnlySystem(v: AtlasView, key: SystemKey): AtlasView {
  const systems = isOnlySystem(v, key)
    ? initialView(v.sex).systems
    : (Object.fromEntries(SYSTEMS.map((s) => [s.key, s.key === key])) as Record<SystemKey, boolean>)
  return { ...v, isolated: null, sheerWraps: false, systems }
}

export const withDepth = (v: AtlasView, depth: number): AtlasView => ({
  ...v,
  isolated: null,
  depth: Math.min(3, Math.max(1, Math.round(depth))),
})

export const withRegion = (v: AtlasView, region: RegionKey | null): AtlasView => ({
  ...v,
  isolated: null,
  region,
})

export const withHidden = (v: AtlasView, ids: number[]): AtlasView => ({
  ...v,
  isolated: null,
  hidden: [...new Set([...v.hidden, ...ids])],
  ghosted: v.ghosted.filter((id) => !ids.includes(id)),
})

export const withGhost = (v: AtlasView, ids: number[]): AtlasView => ({
  ...v,
  isolated: null,
  ghosted: [...new Set([...v.ghosted, ...ids])],
  hidden: v.hidden.filter((id) => !ids.includes(id)),
})

/** What the reader did to a structure: nothing, made it transparent or took it away. */
export type Look = 'solid' | 'veiled' | 'hidden'
export const lookOf = (v: AtlasView, ids: number[]): Look =>
  !ids.length
    ? 'solid'
    : ids.every((id) => v.hidden.includes(id))
      ? 'hidden'
      : ids.every((id) => v.ghosted.includes(id))
        ? 'veiled'
        : 'solid'

/** Bring back pieces that were hidden or made transparent. */
export const withRestored = (v: AtlasView, ids: number[]): AtlasView => ({
  ...v,
  hidden: v.hidden.filter((id) => !ids.includes(id)),
  ghosted: v.ghosted.filter((id) => !ids.includes(id)),
})

export const withIsolated = (v: AtlasView, ids: number[] | null): AtlasView => ({
  ...v,
  isolated: ids,
})

export const withSeeThrough = (v: AtlasView, on: boolean): AtlasView => ({
  ...v,
  isolated: null,
  seeThrough: on,
})

/** Isolated or picked pieces may not exist in the other body. */
export const withSex = (v: AtlasView, sex: Sex): AtlasView => ({ ...v, isolated: null, sex })

export const withPalette = (v: AtlasView, palette: Palette): AtlasView => ({ ...v, palette })

/** Undo whatever keeps these pieces from showing. The same view when nothing does. */
export function revealing(v: AtlasView, pieces: Piece[]): AtlasView {
  let next = v
  const ids = pieces.map((p) => p.id)
  if (!pieces.length) return v
  const sex = pieces.find((p) => p.sex)?.sex
  if (sex && sex !== next.sex) next = withSex(next, sex)
  if (next.isolated && !ids.every((id) => next.isolated?.includes(id)))
    next = withIsolated(next, null)
  // What is inside others doesn't need its system on.
  const own = pieces.filter((p) => !p.extra)
  for (const { system } of own) {
    if (!next.systems[system]) next = withSystem(next, system, true)
  }
  const { region } = next
  if (region && own.some((p) => !showsIn(p, region))) next = withRegion(next, null)
  if (ids.some((id) => next.hidden.includes(id) || next.ghosted.includes(id))) {
    next = withRestored(next, ids)
  }
  if (own.some((p) => p.system === 'm' && (p.depth || 3) < next.depth)) {
    next = withDepth(next, 1)
  }
  return next
}

/** Undo stack. Bounded, because a study session can go on for hours. */
export class History<T> {
  private past: T[] = []
  constructor(private readonly limit = 40) {}

  get size() {
    return this.past.length
  }

  push(value: T) {
    this.past.push(value)
    if (this.past.length > this.limit) this.past.shift()
  }

  undo(): T | undefined {
    return this.past.pop()
  }
}
