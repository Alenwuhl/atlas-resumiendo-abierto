/** The site can close parts of the atlas. Here everything is open, so nothing has a lock. */
export interface Lock {
  text: string
  note?: string
  offers: Array<{ itemId: string; name: string }>
}

export const FEATURE_KEYS = [
  'cards',
  'insertions',
  'female',
  'search',
  'cut',
  'spread',
  'sheer',
  'colors',
  'double',
  'saved',
] as const
export type FeatureKey = (typeof FEATURE_KEYS)[number]
export const FEATURES = {} as Record<FeatureKey, { name: string }>

const open = (..._: unknown[]): Lock | null => null
export const featureLock = open
export const regionLock = open
export const systemLock = open
export const structureLock = open
