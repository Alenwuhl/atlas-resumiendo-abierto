import type { Cut, Tool } from '~/composables/useAtlas'
import { type Side, SYSTEM_KEYS, type SystemKey } from './types'
import type { AtlasView } from './view'

/**
 * What they were looking at when the atlas had to load again, because there is a new version of
 * it. Everything goes by name: in the new one the pieces may have other numbers.
 */
export interface Comeback {
  /** When they left, and the files that weren't there. */
  at: number
  missing: string[]
  view: Omit<AtlasView, 'hidden' | 'ghosted' | 'isolated' | 'aside'>
  hidden: string[]
  ghosted: string[]
  /** What was isolated, by the key of its neighbours, and how it was looked at. */
  aside: Pick<AtlasView['aside'], 'key' | 'around' | 'depth' | 'seeThrough' | 'palette'> | null
  /** The card that was open, or on its way. */
  card: { key: string; side: Side | null; part: string | null } | null
  double: boolean
  tool: Tool | null
  cut: Cut
  spread: number
  pose: { target: number[]; offset: number[]; height: number; width: number; far: number } | null
}

const KEY = 'resumiendo.atlas.vuelta'
/** Later than this, it is another visit. */
const VISIT = 5 * 60_000
/** Right after loading it again, what is missing is missing: once more wouldn't bring it. */
const JUST_NOW = 60_000

type Store = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function keepComeback(state: Comeback, store: Store) {
  try {
    store().setItem(KEY, JSON.stringify(state))
  } catch {}
}

/** Only once: the next time they load the page they start as usual. */
export function takeComeback(store: Store, now = Date.now()): Comeback | null {
  try {
    const text = store().getItem(KEY)
    store().removeItem(KEY)
    const state = text ? (JSON.parse(text) as Comeback) : null
    return state && now - state.at < VISIT ? state : null
  } catch {
    return null
  }
}

/** Whether loading the page again may bring this file, or was already tried for nothing. */
export const mayBring = (last: Comeback | null, file: string, now = Date.now()) =>
  !last || (!last.missing.includes(file) && now - last.at > JUST_NOW)

/** `o-pancreas.`, `g-biceps-braquial.r.long-head`, or an organ, which has no side. */
export function readKey(key: string): NonNullable<Comeback['card']> {
  const [unit = '', side = null, part = null] = key.split('.')
  return { key: unit, side: side as Side | null, part }
}

/** The systems that are on, without any that this version doesn't have. */
export const systemsIn = (systems: Record<string, boolean>, usual: Record<SystemKey, boolean>) =>
  Object.fromEntries(SYSTEM_KEYS.map((key) => [key, systems[key] ?? usual[key]])) as Record<
    SystemKey,
    boolean
  >
