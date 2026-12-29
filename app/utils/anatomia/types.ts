/** Body systems, one binary file each. The letter is the key used by the source model. */
export const SYSTEM_KEYS = ['m', 'h', 'c', 'a', 'v', 'n', 'o', 'e', 'l', 'f', 'p'] as const
export type SystemKey = (typeof SYSTEM_KEYS)[number]

export const REGION_KEYS = ['c', 't', 'a', 'e', 's', 'i'] as const
export type RegionKey = (typeof REGION_KEYS)[number]

/** '' is a midline structure. The rest belong to the body's own right or left. */
export type Side = 'r' | 'l' | ''

export type Sex = 'm' | 'f'

/** One structure as the manifest describes it. A `pair` is stored once and mirrored. */
export interface ModelEntry {
  id: string
  name: string
  latin: string
  region: RegionKey
  side: Side | 'pair'
  /** 1 superficial, 2 intermediate, 3 deep. 0 when the source doesn't say. */
  depth: number
  color: string
  /** Colour of the tendon end of a muscle, or the cartilage of a bone. */
  tint: string
  /** Direction of the muscle fibres, or null. */
  fibre: [number, number, number] | null
  vertices: [start: number, count: number]
  indices: [start: number, count: number]
  /** Other regions where it shows, so they don't look broken. It isn't counted there. */
  context?: RegionKey
  /** Only in one of the two bodies. Absent in what they share. */
  sex?: Sex
  /** A thin sheet in front of others: drawn transparent. */
  sheer?: boolean
}

export interface ModelSystem {
  file: string
  bytes: number
  vertices: number
  indices: number
  /** First piece id. Mirrored pieces follow at `base + entries.length`. */
  base: number
  entries: ModelEntry[]
}

/** Where a muscle attaches to a bone, drawn as a patch over it. */
export interface InsertionEntry extends ModelEntry {
  /** Key of the muscle it belongs to. */
  unit: string
  kind: 'origin' | 'insertion'
}

/** The female organs come in one file, whatever their system. So does what is inside others. */
export interface FemaleEntry extends ModelEntry {
  system: SystemKey
}

/** Where the camera stands to show something. */
export interface Frame {
  center: Vec3
  height: number
  /** Width needed, as a share of the height. */
  aspect: number
}

/** Takes the shared systems to the proportions of the female body. See `shape.ts`. */
export interface FemaleShape {
  file: string
  bytes: number
  from: Vec3
  step: number
  size: Vec3
  scale: number
  /** The usual framings, moved with the body. */
  frames: Record<'body' | RegionKey, Frame>
  thumbs: Record<SystemKey, Pick<Frame, 'center' | 'height'>>
}

export interface ModelManifest {
  version: 6
  systems: Record<SystemKey, ModelSystem>
  insertions: Omit<ModelSystem, 'entries'> & { entries: InsertionEntry[] }
  female: Omit<ModelSystem, 'entries'> & { entries: FemaleEntry[] }
  /** Takes the place of the whole skin system. */
  femaleSkin: Omit<ModelSystem, 'entries'> & { entries: FemaleEntry[] }
  femaleShape: FemaleShape
  /** What lies inside other pieces: downloaded and shown only when somebody asks for it. */
  extra: Omit<ModelSystem, 'entries'> & { entries: FemaleEntry[] }
}

/** A structure on one side of the body: the thing a person taps. */
export interface Piece {
  id: number
  system: SystemKey
  region: RegionKey
  side: Side
  depth: number
  name: string
  latin: string
  /** Id of the entry it comes from. A pair, or a right and left stored apart, share it. */
  entry: string
  context?: RegionKey
  sex?: Sex
  sheer?: boolean
  /** Inside others: hidden until it is chosen, and never part of a practice. */
  extra?: true
}

export type Vec3 = [number, number, number]
export interface Bounds {
  min: Vec3
  max: Vec3
}
