import { SYSTEMS } from './catalog'
import { type Neighbours, NOBODY_AROUND } from './neighbours'
import type { Palette } from './tools'
import type { Piece, RegionKey, Sex, SystemKey } from './types'

/** What they set around and over what is isolated. The rest of the view waits for them to come out. */
export interface Aside {
  name: string
  /** What its neighbours are found by. See `subjectKey`. */
  key: string
  /** What to frame, when it isn't all of it. */
  near: number[]
  /** Systems shown around it, for context. */
  around: SystemKey[]
  depth: number
  seeThrough: boolean
  palette: Palette
}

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
  /** How it is looked at. It means nothing while nothing is isolated. */
  aside: Aside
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
  /** It is a part of these: the others stay as a veil, to know where it is. */
  within?: ReadonlySet<number>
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

const aside = (name = '', near: number[] = [], key = ''): Aside => ({
  name,
  key,
  near,
  around: [],
  depth: 1,
  seeThrough: false,
  palette: 'natural',
})

export function initialView(sex: Sex = 'm'): AtlasView {
  return {
    systems: Object.fromEntries(SYSTEMS.map((s) => [s.key, s.on])) as Record<SystemKey, boolean>,
    depth: 1,
    region: null,
    hidden: [],
    ghosted: [],
    isolated: null,
    aside: aside(),
    seeThrough: false,
    sheerWraps: false,
    palette: 'natural',
    sex,
  }
}

/** Its own region, or one that shows it for context. */
export const showsIn = (piece: Piece, region: RegionKey) =>
  piece.region === region || piece.context === region

/** What goes around it can't hide it: vessels and nerves show as they are, the rest lets it be seen. */
const THIN: ReadonlySet<SystemKey> = new Set(['a', 'v', 'n', 'l'])

function asideState(
  piece: Piece,
  view: AtlasView,
  focus: Focus | null,
  around: Neighbours,
): PieceState {
  const chosen = focus?.ids.has(piece.id) ?? false
  if (view.isolated?.includes(piece.id)) {
    if (view.ghosted.includes(piece.id)) return VEIL
    if (focus?.within) return chosen ? SOLID : VEIL
    return view.aside.seeThrough ? VEIL : SOLID
  }
  if (chosen) return view.ghosted.includes(piece.id) ? VEIL : SOLID
  if (!view.aside.around.includes(piece.system) || !around.has(piece.id)) return HIDDEN
  if (piece.system === 'm' && (piece.depth || 3) < view.aside.depth) return HIDDEN
  if (view.ghosted.includes(piece.id)) return VEIL
  if (THIN.has(piece.system)) return SOLID
  return piece.system === 'h' || piece.system === 'c' ? VEIL : GHOST
}

/** How one piece is drawn. `around` is what goes with what is isolated: nothing else shows with it. */
export function pieceState(
  piece: Piece,
  view: AtlasView,
  focus: Focus | null = null,
  around: Neighbours = NOBODY_AROUND,
): PieceState {
  if (piece.sex && piece.sex !== view.sex) return HIDDEN
  if (view.hidden.includes(piece.id)) return HIDDEN
  if (view.isolated) return asideState(piece, view, focus, around)
  if (focus?.within?.has(piece.id) && !focus.ids.has(piece.id)) return VEIL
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
export const withEverySystem = (v: AtlasView, keys: SystemKey[], on: boolean): AtlasView =>
  v.isolated
    ? withAside(v, { around: on ? keys : [], depth: 1 })
    : {
        ...v,
        systems: { ...v.systems, ...Object.fromEntries(keys.map((key) => [key, on])) },
        ...(on && { depth: 1, hidden: [], ghosted: [], sheerWraps: true }),
      }

const withAside = (v: AtlasView, next: Partial<Aside>): AtlasView => ({
  ...v,
  aside: { ...v.aside, ...next },
})

/** The systems on show: with something isolated, those around it. */
export const showsSystem = (v: AtlasView, key: SystemKey) =>
  v.isolated ? v.aside.around.includes(key) : v.systems[key]

/** With something isolated, a system is added around it or taken away. */
export const withSystem = (v: AtlasView, key: SystemKey, on: boolean): AtlasView =>
  v.isolated
    ? withAside(v, {
        around: [...v.aside.around.filter((k) => k !== key), ...(on ? [key] : [])],
      })
    : {
        ...v,
        // Asked for by its name, it comes whole.
        sheerWraps: v.sheerWraps && !(on && isWrap(key)),
        systems: { ...v.systems, [key]: on },
      }

export const isOnlySystem = (v: AtlasView, key: SystemKey) =>
  SYSTEMS.every((s) => showsSystem(v, s.key) === (s.key === key))

/** Show one system alone, or go back to the usual set when it already is. */
export function withOnlySystem(v: AtlasView, key: SystemKey): AtlasView {
  if (v.isolated) return withAside(v, { around: isOnlySystem(v, key) ? [] : [key] })
  const systems = isOnlySystem(v, key)
    ? initialView(v.sex).systems
    : (Object.fromEntries(SYSTEMS.map((s) => [s.key, s.key === key])) as Record<SystemKey, boolean>)
  return { ...v, sheerWraps: false, systems }
}

export const depthOf = (v: AtlasView) => (v.isolated ? v.aside.depth : v.depth)
export function withDepth(v: AtlasView, to: number): AtlasView {
  const depth = Math.min(3, Math.max(1, Math.round(to)))
  return v.isolated ? withAside(v, { depth }) : { ...v, depth }
}

export const withRegion = (v: AtlasView, region: RegionKey | null): AtlasView => ({
  ...v,
  isolated: null,
  region,
})

export const withHidden = (v: AtlasView, ids: number[]): AtlasView => ({
  ...v,
  hidden: [...new Set([...v.hidden, ...ids])],
  ghosted: v.ghosted.filter((id) => !ids.includes(id)),
})

export const withGhost = (v: AtlasView, ids: number[]): AtlasView => ({
  ...v,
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

/**
 * Leave these alone on the sheet, or bring the whole body back with null. Whatever was hidden
 * or made transparent among them comes back too, on the way in and on the way out.
 */
export function withIsolated(
  v: AtlasView,
  ids: number[] | null,
  { name = '', near = ids ?? [], key = '' }: Partial<Pick<Aside, 'name' | 'near' | 'key'>> = {},
): AtlasView {
  const clean = withRestored(v, ids ?? v.isolated ?? [])
  return { ...clean, isolated: ids, aside: aside(name, near, key) }
}

/** As it was when it was isolated. It stays that way: coming out is asked for by its name. */
export const withCleanAside = (v: AtlasView): AtlasView =>
  v.isolated ? withIsolated(v, v.isolated, v.aside) : v

export const seesThrough = (v: AtlasView) => (v.isolated ? v.aside.seeThrough : v.seeThrough)
export const withSeeThrough = (v: AtlasView, on: boolean): AtlasView =>
  v.isolated ? withAside(v, { seeThrough: on }) : { ...v, seeThrough: on }

/** Isolated or picked pieces may not exist in the other body. */
export const withSex = (v: AtlasView, sex: Sex): AtlasView => ({ ...v, isolated: null, sex })

export const paletteOf = (v: AtlasView) => (v.isolated ? v.aside.palette : v.palette)
export const withPalette = (v: AtlasView, palette: Palette): AtlasView =>
  v.isolated ? withAside(v, { palette }) : { ...v, palette }

/** Undo whatever keeps these pieces from showing. The same view when nothing does. */
export function revealing(v: AtlasView, pieces: Piece[]): AtlasView {
  let next = v
  const ids = pieces.map((p) => p.id)
  if (!pieces.length) return v
  const sex = pieces.find((p) => p.sex)?.sex
  if (sex && sex !== next.sex) next = withSex(next, sex)
  if (next.isolated && !ids.every((id) => next.isolated?.includes(id)))
    next = withIsolated(next, null)
  if (next.isolated) return withRestored(next, ids)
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

  /** Forget the last ones, down to this many. */
  cut(size: number) {
    this.past.length = Math.min(this.past.length, size)
  }

  push(value: T) {
    this.past.push(value)
    if (this.past.length > this.limit) this.past.shift()
  }

  undo(): T | undefined {
    return this.past.pop()
  }
}
