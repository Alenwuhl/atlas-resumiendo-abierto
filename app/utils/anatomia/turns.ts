import { jointTurn } from './organs'
import type { Unit } from './study'
import { UNIT_TURNS, WHOLE_TURNS } from './turns.generated'
import type { Side } from './types'

/** From where things are looked at, in degrees from the front. The table names them by place. */
export const TURN_STEPS = [0, 40, 90, 140, 180, 220, 270, 320] as const

/** Where a unit is in the table: at the first of its pieces, and never by one of the left. */
export const placeOf = ({ pieces }: Pick<Unit, 'pieces'>): number =>
  Math.min(...pieces.filter((p) => p.side !== 'l').map((p) => p.id))

/**
 * From where each thing is looked at when it opens. It is measured beforehand, on the whole body
 * as it is on entering: worked out on the spot, it would change with what is there already, what
 * is hidden and what is still downloading. The left is the mirror of the right.
 */
export function openingTurn(unit: Pick<Unit, 'key' | 'pieces'>, side: Side): number | undefined {
  const joint = jointTurn(unit.key)
  if (joint !== undefined) return joint
  const step = WHOLE_TURNS[unit.key] ?? UNIT_TURNS[placeOf(unit)]
  const turn = TURN_STEPS[Number(step ?? Number.NaN)]
  return turn && side === 'l' ? 360 - turn : turn
}
