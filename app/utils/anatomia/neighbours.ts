import type { Piece, Side, SystemKey } from './types'

/**
 * What goes with each thing that can be isolated: the vessels that reach it, the nerves, what it
 * rests on. It is measured on the model when it is built (scripts/anatomia/neighbours.ts), with
 * what the cards of the book say, and downloaded when something is isolated.
 */
export interface NeighboursData {
  around: Record<string, number[]>
  /** What the card names of a system there is nothing of, because the model doesn't have it. */
  absent: Record<string, Partial<Record<SystemKey, string>>>
}

/** Pieces around something, and how far from it each one shows, in metres. 0 when it is all of it. */
export type Neighbours = ReadonlyMap<number, number>
export const NOBODY_AROUND: Neighbours = new Map()

/** The most a piece can show, in metres. */
export const MOST = 0.1
const STEP = 0.005
const ROOM = 32

/** Each piece is one number: how far its id is from the one before, and up to where it shows. */
export const packNeighbours = (list: Array<{ id: number; within: number | null }>): number[] => {
  let last = 0
  return [...list]
    .sort((a, b) => a.id - b.id)
    .map(({ id, within }) => {
      const packed = (id - last) * ROOM + (within === null ? 0 : Math.ceil(within / STEP - 1e-6))
      last = id
      return packed
    })
}

export function neighboursIn(data: NeighboursData, key: string): Neighbours {
  let id = 0
  return new Map(
    (data.around[key] ?? []).map((packed) => {
      id += Math.floor(packed / ROOM)
      return [id, (packed % ROOM) * STEP] as const
    }),
  )
}

/** "La arteria vesical inferior y el plexo celíaco no están en el modelo", as it is said. */
export function absentText(names: string[]): string {
  const [first = '', ...rest] = names
  const all = [first, ...rest.map((name) => name.charAt(0).toLowerCase() + name.slice(1))]
  const several = all.length > 1 || /^(Las|Los) /.test(first)
  const last = all.pop() ?? ''
  const joined = all.length ? `${all.join(', ')} ${/^h?i/i.test(last) ? 'e' : 'y'} ${last}` : last
  return `${joined} no ${several ? 'están' : 'está'} en el modelo`
}

/** What something isolated is found by: a structure on one side, a portion of it, or a whole. */
export const subjectKey = (unit: string, side: Side, part: string | null) =>
  part ? `${unit}.${side}.${part}` : `${unit}.${side}`

/**
 * What to measure from. A joint is its capsule and its ligaments: the bones are whole, and what
 * runs along the other end of them has nothing to do with it.
 */
export function coreOf(key: string, own: Piece[]): number[] {
  const joint = key.startsWith('k-articulacion') ? own.filter((p) => p.system === 'c') : []
  return (joint.length ? joint : own).map((p) => p.id)
}
