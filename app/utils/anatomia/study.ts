import type { InsertionEntry, ModelManifest, Piece, RegionKey, Sex, Side, SystemKey } from './types'

/** A place in the Latarjet. Each card carries its own: the volumes are of different editions. */
export interface Cite {
  volume: 1 | 2
  edition: number
  page: number
}

export interface MuscleCard {
  origin: string
  insertion: string
  innervation: string
  action: string
  /** Main nerve, short, to group the muscles it supplies. */
  nerve: string
  cite: Cite
  /** When the action comes from another volume than the rest. */
  actionCite?: Cite
}

/** What the book says of a structure that isn't a muscle: only what it does say. */
export interface CardRow {
  title: string
  text: string
}

export type Direction = 'medial' | 'lateral' | 'anterior' | 'posterior' | 'superior' | 'inferior'

export type Relations = Array<[is: Direction, to: string]>

/** Everything that comes from the book. Units not here have no card yet. */
export interface StudyData {
  version: 4
  /** Muscles as the book counts them, each made of one or more entries of the model. */
  groups: Array<{
    key: string
    name: string
    aka: string
    entries: string[]
    /** Null when that part of the atlas is closed for whoever asks. */
    card: MuscleCard | null
  }>
  /** Pages of other structures, by unit key. */
  pages: Record<string, Cite>
  /** What the book says of them, by unit key. */
  rows: Record<string, CardRow[]>
  /** Former or other names, by unit key. */
  aka: Record<string, string>
  /** The name the model came with, where the book uses another. By system and entry. */
  former: Record<string, string>
  /** Muscles attached to each bone, by unit key. */
  attached: Record<string, string[]>
  /** Main function of each muscle entry, according to the model. */
  functions: Record<string, string>
  /** Where each unit lies next to others, measured on the model. The clearest first. */
  relations: Record<string, Relations>
  /** The same on the female body, only where it differs. */
  femaleRelations: Record<string, Relations>
  /** 1 for the largest third of each system, 2 for the next. The rest are fine detail. */
  tiers: Record<string, 1 | 2>
}

/** One portion of a unit, on every side it has. */
export interface Part {
  entry: string
  name: string
  pieces: Piece[]
}

/** What a student counts as one structure: a muscle with its heads, on both sides. */
export interface Unit {
  key: string
  system: SystemKey
  region: RegionKey
  /** Every region it is part of or shows in. */
  regions: RegionKey[]
  name: string
  aka: string
  /** Names it had here before. To find it and to take them as right, not to show them. */
  former: string[]
  latin: string
  depth: number
  parts: Part[]
  pieces: Piece[]
  card: MuscleCard | null
  cite: Cite | null
  rows: CardRow[]
  attached: string[]
  /** Pieces of the insertion mesh. */
  insertions: number[]
  sex: Sex | null
  /** 1 to 3, from what everyone learns first to fine detail. */
  tier: 1 | 2 | 3
  relations: Record<Sex, Relations>
}

/** The female skin repeats the regions of the male one, with keys of its own. */
const FEMALE_SKIN = 'p-mujer-'

/** The same region on the skin of the other body, for a link made on this one. */
export const skinTwin = (key: string, sex: Sex): string =>
  !key.startsWith('p-')
    ? key
    : sex === 'f'
      ? key.replace(/^p-(?!mujer-)/, FEMALE_SKIN)
      : key.replace(FEMALE_SKIN, 'p-')

export const inSex = (unit: Unit, sex: Sex) => unit.sex === null || unit.sex === sex

export interface Units {
  byKey: Map<string, Unit>
  ofPiece: (id: number) => Unit | undefined
}

export function buildUnits(pieces: Piece[], study: StudyData): Units {
  const groupOf = new Map(study.groups.flatMap((g) => g.entries.map((id) => [id, g] as const)))
  const byKey = new Map<string, Unit>()
  const byPiece = new Map<number, Unit>()
  for (const piece of pieces) {
    if (!piece) continue
    const group = piece.system === 'm' ? groupOf.get(piece.entry) : undefined
    const key = group?.key ?? `${piece.system}-${piece.entry}`
    let unit = byKey.get(key)
    if (!unit) {
      unit = {
        key,
        system: piece.system,
        region: piece.region,
        regions: [],
        name: group?.name ?? piece.name,
        aka: group?.aka ?? study.aka[key] ?? '',
        former: [],
        // The Latin of one head isn't the Latin of the whole muscle.
        latin: group && group.entries.length > 1 ? '' : piece.latin,
        depth: piece.depth,
        parts: [],
        pieces: [],
        card: group?.card ?? null,
        cite: group?.card?.cite ?? study.pages[key] ?? null,
        rows: study.rows[key] ?? [],
        attached: study.attached[key] ?? [],
        insertions: [],
        sex: piece.sex ?? null,
        tier: study.tiers[key] ?? 3,
        relations: {
          m: study.relations[key] ?? [],
          f: study.femaleRelations[key] ?? study.relations[key] ?? [],
        },
      }
      byKey.set(key, unit)
    }
    if (piece.depth && (!unit.depth || piece.depth < unit.depth)) unit.depth = piece.depth
    for (const region of [piece.region, piece.context])
      if (region && !unit.regions.includes(region)) unit.regions.push(region)
    unit.pieces.push(piece)
    let part = unit.parts.find((p) => p.entry === piece.entry)
    if (!part) {
      part = { entry: piece.entry, name: piece.name, pieces: [] }
      unit.parts.push(part)
      const former = study.former[`${piece.system}-${piece.entry}`]
      if (former) unit.former.push(former)
    }
    part.pieces.push(piece)
    byPiece.set(piece.id, unit)
  }
  return { byKey, ofPiece: (id) => byPiece.get(id) }
}


/** Insertion pieces, indexed by id, and noted on the muscle they belong to. */
export interface InsertionPiece {
  id: number
  unit: string
  side: Side
  kind: InsertionEntry['kind']
}
export function buildInsertions(manifest: ModelManifest, units: Units): InsertionPiece[] {
  const { base, entries } = manifest.insertions
  const out: InsertionPiece[] = []
  entries.forEach((e, i) => {
    const unit = units.byKey.get(e.unit)
    for (const side of ['r', 'l'] as const) {
      const id = base + i + (side === 'l' ? entries.length : 0)
      out[id] = { id, unit: e.unit, side, kind: e.kind }
      unit?.insertions.push(id)
    }
  })
  return out
}

/** Pieces of a unit on one side. Midline pieces belong to both. */
export const piecesOn = (from: { pieces: Piece[] }, side: Side) =>
  from.pieces.filter((p) => side === '' || p.side === side || p.side === '')

export const formatCite = ({ volume, edition, page }: Cite) =>
  `Latarjet y Ruiz Liard, tomo ${volume}, ${edition}.ª ed., p.\u00a0${page}`

/** Other muscles supplied by the same nerve. */
export function sameNerve(units: Units, unit: Unit): Unit[] {
  const nerve = unit.card?.nerve
  if (!nerve) return []
  return [...units.byKey.values()].filter((u) => u !== unit && u.card?.nerve === nerve)
}

/* ---------- search ---------- */

/** Lower case and without accents, so "biceps" finds "Bíceps". */
export const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export interface SearchEntry {
  unit: Unit
  name: string
  text: string
}

/** Every name a student may know it by: current, former, Latin, and those of its portions. */
export function searchIndex(units: Units): SearchEntry[] {
  return [...units.byKey.values()].map((unit) => ({
    unit,
    name: plain(unit.name),
    text: plain(
      [
        unit.name,
        unit.aka,
        ...unit.former,
        unit.latin,
        ...unit.parts.flatMap((p) => [p.name, ...p.pieces.slice(0, 1).map((x) => x.latin)]),
      ].join(' '),
    ),
  }))
}

export function search(index: SearchEntry[], query: string, sex: Sex = 'm', limit = 9): Unit[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const first = words[0]
  if (!first) return []
  const score = ({ unit, name, text }: SearchEntry) =>
    (name.startsWith(words.join(' '))
      ? 0
      : name.startsWith(first)
        ? 1
        : ` ${name}`.includes(` ${first}`)
          ? 2
          : ` ${text}`.includes(` ${first}`)
            ? 3
            : 5) +
    (unit.cite ? 0 : 0.6) +
    (unit.system === 'm' || unit.system === 'h' ? 0 : 0.3) +
    name.length / 200
  return index
    .filter((e) => inSex(e.unit, sex) && words.every((w) => e.text.includes(w)))
    .map((e) => ({ unit: e.unit, score: score(e) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((e) => e.unit)
}

/* ---------- address of a structure ---------- */

export const toHash = (unit: Unit, side: Side) => `#${unit.key}${side ? `.${side}` : ''}`

export function fromHash(hash: string): { key: string; side: Side | null } | null {
  const match = hash.match(/^#([a-z]-[a-z0-9-]+?)(?:\.([rl]))?$/)
  if (!match?.[1]) return null
  return { key: match[1], side: (match[2] as Side | undefined) ?? null }
}
