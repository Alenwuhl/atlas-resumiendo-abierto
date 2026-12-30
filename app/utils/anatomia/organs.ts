import { displacement, type ShapeGrid } from './shape'
import type { Unit, Units } from './study'
import type { ModelEntry, Sex, Side, Vec3 } from './types'

/** `organos.json`, written by scripts/anatomia. All of it is to find and to look at only. */
export interface OrgansData {
  version: 1
  /** Several structures under the name everybody looks for: the heart, the lungs, the spine. */
  wholes: Array<{
    key: string
    name: string
    words: string
    units: string[]
    /** The entries it takes of a structure that isn't all in it, by unit key. */
    only?: Record<string, string[]>
    /** One organ, and not a set of them. */
    organ?: true
  }>
  /** Named spots of a structure, like the greater trochanter. */
  points: Array<{
    key: string
    name: string
    latin: string
    words: string
    unit: string
    /** The piece it is on: one of a pair stands for both. */
    side: ModelEntry['side']
    /** Metres, on the side that is stored. Null when its structure is closed for them. */
    at: Vec3 | null
    /** Which way it faces. */
    normal: Vec3
  }>
  /** Other words for a structure, by unit key. They never count as an answer. */
  words: Record<string, string>
  /** An older word, and the ones the atlas uses. */
  same: Record<string, string[]>
  /** What somebody may look for and the model doesn't have. */
  missing: string[]
}

export interface Whole {
  key: string
  name: string
  words: string
  organ: boolean
  units: Unit[]
  only?: Record<string, string[]>
  /** Set when all of it is of one body. */
  sex: Sex | null
}
export interface Point {
  key: string
  name: string
  latin: string
  words: string
  unit: Unit
  side: ModelEntry['side']
  at: Vec3 | null
  normal: Vec3
}
/** The order the parts are listed in. */
export const byName = <T extends { name: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))

export interface Organs {
  wholes: Map<string, Whole>
  points: Map<string, Point>
  pointsOf: (unitKey: string) => Point[]
}

/** Parts that are cut out of a structure that is also there whole. */
export const SAME_AS: Record<string, string> = {
  'o-x-jejunum-proper': 'o-jejunum',
  'o-x-ileum': 'o-jejunum',
}

export function readOrgans(data: OrgansData, units: Units): Organs {
  const wholes = new Map<string, Whole>()
  for (const { units: keys, organ, ...rest } of data.wholes) {
    const own = keys.map(units.find).filter((u): u is Unit => u !== undefined)
    const [first] = own
    if (!first) continue
    const sex = own.every((u) => u.sex === first.sex) ? first.sex : null
    wholes.set(rest.key, { ...rest, organ: organ === true, units: own, sex })
  }
  const points = new Map<string, Point>()
  const byUnit = new Map<string, Point[]>()
  for (const { unit: key, ...rest } of data.points) {
    const unit = units.find(key)
    if (!unit) continue
    const point = { ...rest, unit }
    points.set(point.key, point)
    byUnit.set(key, [...(byUnit.get(key) ?? []), point])
  }
  return { wholes, points, pointsOf: (key) => byUnit.get(key) ?? [] }
}

/** What a whole takes of one of its structures, like a single head of the biceps femoris. */
export function portionOf({ only }: Pick<Whole, 'only'>, unit: Unit): Unit {
  const entries = only?.[unit.key]
  if (!entries) return unit
  const parts = unit.parts.filter((p) => entries.includes(p.entry))
  return {
    ...unit,
    // Its key still opens all of it: the card of the book is about the structure.
    name: parts.length === 1 ? (parts[0]?.name ?? unit.name) : unit.name,
    parts,
    pieces: unit.pieces.filter((p) => entries.includes(p.entry)),
  }
}

/**
 * A whole as if it were one structure, so that everything that works on one works on it.
 * It is made for the occasion: it never joins the ones there are to study.
 */
export function asUnit({ key, name }: Whole, units: Unit[], sex: Sex): Unit | null {
  const pieces = units.flatMap((u) => u.pieces).filter((p) => !p.sex || p.sex === sex)
  const first = units.find((u) => u.pieces.some((p) => pieces.includes(p)))
  if (!first) return null
  return {
    ...first,
    key,
    name,
    aka: '',
    former: [],
    latin: '',
    regions: [...new Set(units.flatMap((u) => u.regions))],
    parts: [],
    pieces,
    card: null,
    cite: null,
    rows: [],
    attached: [],
    insertions: [],
    relations: { m: [], f: [] },
  }
}

/** From where each joint is looked at, in degrees: from the front unless it says otherwise. */
const JOINT_TURN: Record<string, number> = {
  'k-articulacion-del-tobillo': 320,
  'k-articulacion-temporomandibular': 270,
  'k-articulacion-sacroiliaca': 180,
}
export const jointTurn = (key: string): number | undefined =>
  key.startsWith('k-articulacion-') ? (JOINT_TURN[key] ?? 0) : undefined

/**
 * The pieces to look at when it opens. A joint takes in long bones, and it isn't about them:
 * it is what holds them together, up close and on one side.
 */
export function closeUp({ key, pieces }: Pick<Unit, 'key' | 'pieces'>): number[] {
  const joint = pieces.filter((p) => p.system === 'c' && p.side !== 'l')
  const near = joint.length && jointTurn(key) !== undefined ? joint : pieces
  return near.map((p) => p.id)
}

/** Where a spot is on the side on show. */
export function placePoint(
  { at, normal, side }: Pick<Point, 'at' | 'normal' | 'side'>,
  shown: Side,
  /** The proportions of the female body, when that is the one on show. */
  grid: ShapeGrid | null,
): { at: Vec3; normal: Vec3 } | null {
  if (!at) return null
  const placed: Vec3 = [...at]
  if (grid) {
    displacement(grid)(...at, side === '' ? 0 : side === 'l' ? -1 : 1, placed)
  }
  // Of a pair only the right one is stored, and the left one is its mirror image.
  if (side !== 'pair' || shown !== 'l') return { at: placed, normal }
  return { at: [-placed[0], placed[1], placed[2]], normal: [-normal[0], normal[1], normal[2]] }
}
