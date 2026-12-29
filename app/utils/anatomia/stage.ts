import { piecesOn, type Unit } from './study'
import type { Piece, Sex, Side } from './types'
import { GHOST, HIDDEN, initialView, type PieceState, pieceState, SOLID, showsIn } from './view'

/** Why a structure stands out in a question. */
export type Mark = 'asked' | 'other' | 'chosen' | 'right' | 'wrong' | OptionMark
/** One for each option on the model, in the order they are read. */
export const OPTION_MARKS = ['first', 'second', 'third', 'fourth'] as const
type OptionMark = (typeof OPTION_MARKS)[number]
/** Design tokens. */
export const MARK_COLORS: Record<Mark, string> = {
  asked: '--ambar',
  chosen: '--ambar',
  other: '--marca-otro',
  right: '--ok',
  wrong: '--rojo',
  first: '--ambar',
  second: '--marca-otro',
  third: '--rojo',
  fourth: '--tinta',
}

/**
 * - `context`: the asked structure among everything of its region.
 * - `faint`: the bones of its region as a shadow behind it, to know where it is. The others
 *   it is compared with stay out: they would answer the question.
 * - `alone`: by itself, when even the bones would answer the question.
 * - `among`: a few candidates in sight, the rest as a shadow.
 * - `insertions`: the marks on the bones.
 */
export interface Scene {
  show: 'context' | 'faint' | 'alone' | 'among' | 'insertions'
  unit: Unit
  side: Side
  sex: Sex
  others: Unit[]
  bothSides: boolean
  /** One of the candidates has to be found: `others` go from the nearest to the farthest. */
  finding: boolean
  /** Solid bones behind the candidates. */
  bones: boolean
  /** What covers it turned transparent. */
  cleared: boolean
  marks: ReadonlyMap<number, Mark>
}

/** These two wear the atlas's own highlight, over amber: on pale tissue alone it hardly shows. */
export const glows = (mark: Mark) => mark === 'asked' || mark === 'chosen'

/** Where the camera goes: every candidate, near the target, or to what is marked. */
export type SceneFlight = 'stay' | 'all' | 'near' | 'marked'

export const idsOn = (unit: Unit, side: Side) => piecesOn(unit, side).map((p) => p.id)

export function sceneState(piece: Piece, s: Scene): PieceState {
  if (piece.extra || (piece.sex && piece.sex !== s.sex)) return HIDDEN
  if (s.show === 'insertions') {
    // The muscle only comes in once it isn't a secret any more.
    if (s.marks.has(piece.id)) return GHOST
    return piece.system === 'h' ? (s.bones ? SOLID : GHOST) : HIDDEN
  }
  if (s.marks.has(piece.id)) return SOLID
  if (s.show === 'context') {
    const start = initialView(s.sex)
    const { system, region } = s.unit
    // Not limited to the region when the two compared live in different ones.
    const wide = s.others.some((u) => u.region !== region)
    const systems = { ...start.systems, [system]: true }
    const ids = new Set(s.marks.keys())
    const state = pieceState(
      piece,
      { ...start, systems, region: wide ? null : region },
      { ids, system, cleared: s.cleared },
    )
    // Layer over layer of shadow would wash out what is marked: keep only the other muscles.
    return s.cleared && state === GHOST && (system !== 'm' || piece.system !== 'm') ? HIDDEN : state
  }
  if (s.show === 'faint') {
    const compared = s.others.some((u) => u.pieces.includes(piece))
    return piece.system === 'h' && !compared && showsIn(piece, s.unit.region) ? GHOST : HIDDEN
  }
  const on = s.bothSides || !s.side || !piece.side || piece.side === s.side
  if (!on) return HIDDEN
  const listed = s.unit.pieces.includes(piece) || s.others.some((u) => u.pieces.includes(piece))
  if (listed && (s.show === 'among' || s.unit.pieces.includes(piece))) return SOLID
  if (s.show === 'alone' || piece.region !== s.unit.region) return HIDDEN
  if (piece.system === 'h') return s.bones ? SOLID : GHOST
  return piece.system === s.unit.system && piece.system !== 'p' ? GHOST : HIDDEN
}

/** One to choose from: it keeps its colour, with a darker edge. */
export const isCandidate = (piece: Piece, s: Scene) =>
  s.show === 'among' && [s.unit, ...s.others].some((u) => u.pieces.includes(piece))

/**
 * How dark each one to choose from is drawn when it is about finding one: tissue of the same
 * colour melts into one shape otherwise. It goes by their place in the model, so it says
 * nothing about which is the one.
 */
export function shades(s: Scene): Map<number, number> {
  if (!s.finding || s.show !== 'among') return new Map()
  const first = (u: Unit) => Math.min(...u.pieces.map((p) => p.id))
  return new Map(
    [s.unit, ...s.others]
      .sort((a, b) => first(a) - first(b))
      .flatMap((u, i) => u.pieces.map((p) => [p.id, [1, 0.5, 0.25][i % 3] ?? 1] as const)),
  )
}

/**
 * The same question drawn plainer each time, for when something covers what it is about:
 * first what is over it turns transparent, then only the bones stay, as a shadow. With
 * candidates or marks on the bones, the bones step back and, when it is about finding one,
 * the farthest leave.
 */
export function plainer(s: Scene): Scene | null {
  if (s.show === 'context') return s.cleared ? { ...s, show: 'faint' } : { ...s, cleared: true }
  if (s.show !== 'among' && s.show !== 'insertions') return null
  if (s.bones) return { ...s, bones: false }
  if (!s.finding || s.others.length <= 2) return null
  return { ...s, others: s.others.slice(0, Math.max(2, Math.floor(s.others.length / 2))) }
}

/** What has to be seen in a question, each on its own. */
export function subjects(s: Scene): number[][] {
  if (s.marks.size)
    return [...Map.groupBy(s.marks, ([, m]) => m).values()].map((g) => g.map(([id]) => id))
  const own = idsOn(s.unit, s.side)
  return s.show === 'among' && !s.finding ? [own, ...s.others.map((u) => idsOn(u, s.side))] : [own]
}
