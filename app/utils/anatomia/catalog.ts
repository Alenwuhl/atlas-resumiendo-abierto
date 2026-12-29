import type {
  ModelManifest,
  ModelSystem,
  Piece,
  RegionKey,
  Sex,
  Side,
  SystemKey,
  Vec3,
} from './types'
import { SYSTEM_KEYS } from './types'

export interface SystemInfo {
  key: SystemKey
  name: string
  /** What one structure of this system is called on its card. */
  one: string
  /** Dot colour. It is the tissue's colour in the model, not a brand colour. */
  color: string
  /** Shown when the atlas opens. */
  on: boolean
  /** Framing of the system's thumbnail. */
  thumb: { center: Vec3; height: number; turn: number }
}

export const SYSTEMS: SystemInfo[] = [
  {
    key: 'm',
    name: 'Músculos',
    one: 'Músculo',
    color: '#a8352f',
    on: true,
    thumb: { center: [0, 1.3, 0], height: 0.5, turn: 0 },
  },
  {
    key: 'h',
    name: 'Huesos',
    one: 'Hueso',
    color: '#e6d6b4',
    on: true,
    thumb: { center: [0, 1.6, 0], height: 0.3, turn: 25 },
  },
  {
    key: 'c',
    name: 'Articulaciones',
    one: 'Articulación',
    color: '#a9c3c9',
    on: true,
    thumb: { center: [-0.09, 0.47, 0], height: 0.2, turn: 0 },
  },
  {
    key: 'a',
    name: 'Arterias',
    one: 'Arteria',
    color: '#d12a24',
    on: true,
    thumb: { center: [0, 1.25, 0], height: 0.55, turn: 0 },
  },
  {
    key: 'v',
    name: 'Venas',
    one: 'Vena',
    color: '#3560ad',
    on: true,
    thumb: { center: [0, 1.25, 0], height: 0.55, turn: 0 },
  },
  {
    key: 'n',
    name: 'Nervios',
    one: 'Nervio',
    color: '#efc02e',
    on: true,
    thumb: { center: [-0.02, 1.3, 0], height: 0.6, turn: 180 },
  },
  {
    key: 'o',
    name: 'Órganos',
    one: 'Órgano',
    color: '#c97b6c',
    on: true,
    thumb: { center: [0, 1.2, 0], height: 0.52, turn: 0 },
  },
  {
    key: 'e',
    name: 'Encéfalo y sentidos',
    one: 'Encéfalo y sentidos',
    color: '#e0a9a0',
    on: true,
    thumb: { center: [0, 1.64, 0], height: 0.24, turn: 60 },
  },
  {
    key: 'l',
    name: 'Linfáticos',
    one: 'Linfático',
    color: '#5f9e57',
    on: false,
    thumb: { center: [0, 1.42, 0], height: 0.36, turn: 0 },
  },
  {
    key: 'f',
    name: 'Fascias y bolsas',
    one: 'Fascia o bolsa',
    color: '#d9c9b2',
    on: false,
    thumb: { center: [0, 1.2, 0], height: 0.6, turn: 0 },
  },
  {
    key: 'p',
    name: 'Piel',
    one: 'Región de la piel',
    color: '#dcab8c',
    on: false,
    thumb: { center: [0, 1.55, 0], height: 0.45, turn: 25 },
  },
]

export const systemInfo = Object.fromEntries(SYSTEMS.map((s) => [s.key, s])) as Record<
  SystemKey,
  SystemInfo
>

/** The body appears once these are in. Bones and muscles already read as a body. */
export const FIRST_SYSTEMS: SystemKey[] = ['h', 'c', 'm']
/** Fetched right after, without blocking. The systems that start off wait until asked for. */
export const BACKGROUND_SYSTEMS: SystemKey[] = ['a', 'v', 'n', 'e', 'o']

export interface RegionInfo {
  key: RegionKey
  name: string
  center: Vec3
  height: number
  /** Width needed to frame it, as a share of the height. */
  aspect: number
  /** Degrees from the anterior view that show it best. */
  turn: number
}

/** How to frame the whole body. */
export const BODY = {
  center: [0, 0.868, 0] as Vec3,
  height: 1.8,
  aspect: 0.39,
  turn: 0,
}

export const REGIONS: RegionInfo[] = [
  {
    key: 'c',
    name: 'Cabeza y cuello',
    center: [0, 1.57, 0.02],
    height: 0.42,
    aspect: 0.82,
    turn: 0,
  },
  { key: 't', name: 'Tórax', center: [0, 1.27, 0], height: 0.46, aspect: 0.62, turn: 0 },
  { key: 'a', name: 'Abdomen y pelvis', center: [0, 1.02, 0], height: 0.6, aspect: 0.55, turn: 0 },
  {
    key: 'e',
    name: 'Columna y dorso',
    center: [0, 1.22, 0],
    height: 0.72,
    aspect: 0.62,
    turn: 180,
  },
  {
    key: 's',
    name: 'Miembro superior',
    center: [-0.26, 1.1, 0],
    height: 0.84,
    aspect: 0.62,
    turn: 0,
  },
  {
    key: 'i',
    name: 'Miembro inferior',
    center: [0, 0.51, 0],
    height: 1.1,
    aspect: 0.62,
    turn: 0,
  },
]

export const regionInfo = Object.fromEntries(REGIONS.map((r) => [r.key, r])) as Record<
  RegionKey,
  RegionInfo
>

export const SEXES: Array<{ key: Sex; name: string }> = [
  { key: 'm', name: 'Hombre' },
  { key: 'f', name: 'Mujer' },
]

export const DEPTH_LABELS = ['Todos', 'Sin superficiales', 'Solo profundos'] as const

export const SIDE_LABELS: Record<Side, string> = {
  r: 'Lado derecho',
  l: 'Lado izquierdo',
  '': 'Línea media',
}

/** Every piece of the body, indexed by id. Known from the manifest, before any mesh loads. */
export function buildPieces(manifest: ModelManifest): Piece[] {
  const pieces: Piece[] = []
  const add = (
    { base, entries }: Pick<ModelSystem, 'base' | 'entries'>,
    systemOf: (index: number) => SystemKey,
    extra = false,
  ) => {
    entries.forEach((e, i) => {
      const system = systemOf(i)
      const piece = (id: number, side: Side): Piece => ({
        id,
        system,
        region: e.region,
        side,
        depth: e.depth,
        name: e.name,
        latin: e.latin,
        entry: e.id,
        ...(e.context && { context: e.context }),
        ...(e.sex && { sex: e.sex }),
        ...(e.sheer && { sheer: true }),
        ...(extra && { extra: true as const }),
      })
      const pair = e.side === 'pair'
      pieces[base + i] = piece(base + i, e.side === 'pair' ? 'r' : e.side)
      if (pair) pieces[base + entries.length + i] = piece(base + entries.length + i, 'l')
    })
  }
  for (const system of SYSTEM_KEYS) add(manifest.systems[system], () => system)
  const { female, femaleSkin, extra } = manifest
  add(female, (i) => female.entries[i]?.system ?? 'o')
  add(femaleSkin, () => 'p')
  add(extra, (i) => extra.entries[i]?.system ?? 'o', true)
  return pieces
}
