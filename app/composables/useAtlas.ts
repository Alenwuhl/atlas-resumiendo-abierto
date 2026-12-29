import { computed, onBeforeUnmount, reactive, ref, shallowRef } from 'vue'
import { decodeSystem, download, inflate, type SystemGeometry } from '~/utils/anatomia/binary'
import {
  BACKGROUND_SYSTEMS,
  BODY,
  buildPieces,
  FIRST_SYSTEMS,
  REGIONS,
  regionInfo,
  systemInfo,
} from '~/utils/anatomia/catalog'
import type { AnatomyEngine, Anchor, Insets, Showing, Spot } from '~/utils/anatomia/engine'
import { MODEL_MANIFEST_URL, ORGANS_URL, STUDY_URL } from '~/utils/anatomia/model.generated'
import { currentKey } from '~/utils/anatomia/moved'
import {
  asUnit,
  closeUp,
  jointTurn,
  type Organs,
  type OrgansData,
  type Point,
  placePoint,
  portionOf,
  readOrgans,
  SAME_AS,
  type Whole,
} from '~/utils/anatomia/organs'
import {
  type Found,
  type SearchIndex,
  search,
  searchIndex,
  type Target,
} from '~/utils/anatomia/search'
import type { Shape, ShapeGrid } from '~/utils/anatomia/shape'
import { Shaper } from '~/utils/anatomia/shaper'
import {
  glows,
  idsOn,
  isCandidate,
  MARK_COLORS,
  type Mark,
  plainer,
  type Scene,
  type SceneFlight,
  sceneState,
  shades,
  subjects,
} from '~/utils/anatomia/stage'
import {
  buildInsertions,
  buildUnits,
  type InsertionPiece,
  inSex,
  isExtra,
  piecesOn,
  type StudyData,
  sameNerve,
  skinTwin,
  type Unit,
  type Units,
} from '~/utils/anatomia/study'
import {
  type CutAxis,
  cutPlane,
  cutTurn,
  nerveColors,
  type Palette,
  paletteColor,
  spreadOffset,
} from '~/utils/anatomia/tools'
import {
  type Bounds,
  type Frame,
  type ModelEntry,
  type ModelManifest,
  type ModelSystem,
  type Piece,
  type RegionKey,
  type Sex,
  type Side,
  SYSTEM_KEYS,
  type SystemKey,
} from '~/utils/anatomia/types'
import {
  type AtlasView,
  type Focus,
  GHOST,
  HIDDEN,
  History,
  initialView,
  type Look,
  lookOf,
  pieceState,
  revealing,
  SOLID,
  showsIn,
  stateWithInsertions,
  VEIL,
  withDepth,
  withEverySystem,
  withGhost,
  withHidden,
  withIsolated,
  withOnlySystem,
  withPalette,
  withRegion,
  withRestored,
  withSeeThrough,
  withSex,
  withSystem,
} from '~/utils/anatomia/view'

export type AtlasStatus = 'loading' | 'ready' | 'error' | 'unsupported'
/** A structure on one side of the body, whole or one of its portions. */
export interface Selection {
  unit: Unit
  side: Side
  /** Entry of the chosen portion, or null for the whole. */
  part: string | null
  ids: number[]
  /** The structures of an organ or a set. `unit` is then all of them as one. */
  whole?: { organ: boolean; units: Unit[] }
  /** A named spot of `unit`. */
  point?: Point
}
export interface Cut {
  axis: CutAxis
  advance: number
  /** The other half is the one that stays. */
  flipped: boolean
}
/** Tools that change how the body is drawn while they are open. One at a time. */
export type Tool = 'cut' | 'spread' | 'colors'
export type Facing = 'double' | 'anterior' | 'posterior' | 'lateral'

const TURNS = { anterior: 0, posterior: 180, lateral: 90 } as const
/** Below this share of itself showing, a piece counts as covered by others. */
const COVERED = 0.4
/** What a question needs to be fair: this many pixels of what it asks about, and this share of it. */
const CLEAR = { px: 600, share: 0.5 }
/**
 * The layers of the model touch in places, and what is under comes out in spots.
 * The skin wins over all of it, in metres.
 */
const SKIN_LIFT = 0.012
/** With the fasciae on, what they wrap gives way. The veins and nerves over them don't. */
const WRAPPED_LIFT = -0.002
const WRAPPED: SystemKey[] = ['m', 'h', 'c']

function supported(): boolean {
  if (typeof DecompressionStream === 'undefined') return false
  const context = document.createElement('canvas').getContext('webgl2')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return context !== null
}

async function json<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`anatomy model: ${response.status} for ${url}`)
  return (await response.json()) as T
}

/**
 * The atlas: loads the model, keeps what the reader chose to see and drives the
 * engine. `three` is only imported from `start`, so no other page pays for it.
 */
export function useAtlas({
  closed = () => false,
  noHead = () => false,
  fileUrl = (address) => address,
  noDouble = () => false,
}: {
  closed?: (unit: Unit) => boolean
  noHead?: () => boolean
  /** Where to get a file from: what is free has another address. */
  fileUrl?: (address: string) => string
  /** The double view isn't open for them. */
  noDouble?: () => boolean
} = {}) {
  const toast = useToast()
  const session = useSession()

  const status = ref<AtlasStatus>('loading')
  const progress = ref(0)
  const view = shallowRef<AtlasView>(initialView())
  const selected = shallowRef<Selection | null>(null)
  const hovered = shallowRef<Selection | null>(null)
  /** The insertions of the selected muscle are on show, or on their way. */
  const insertions = ref<'off' | 'loading' | 'on'>('off')
  const tool = ref<Tool | null>(null)
  const cut = ref<Cut>({ axis: 'frontal', advance: 50, flipped: false })
  const spread = ref(60)
  const changingSex = ref(false)
  const nerves = shallowRef(new Map<string, string>())
  const double = ref(!noDouble())
  /** Degrees from the anterior view, updated as the model turns. */
  const turn = ref(0)
  /** Height the camera looks at, in metres from the soles. */
  const lookHeight = ref(0)
  const undoSteps = ref(0)
  const loaded = reactive(new Set<SystemKey>())
  const loading = reactive(new Set<SystemKey>())
  const systemThumbs = reactive<Partial<Record<SystemKey, string>>>({})
  const regionThumbs = reactive<Partial<Record<RegionKey, string>>>({})

  let engine: AnatomyEngine | null = null
  let manifest: ModelManifest | null = null
  let pieces: Piece[] = []
  let units: Units | null = null
  let study: StudyData | null = null
  let organs: Organs | null = null
  let index: SearchIndex | null = null
  let insertionPieces: InsertionPiece[] = []
  let insertionsRequest: Promise<void> | null = null
  let femaleRequest: Promise<void> | null = null
  let skinRequest: Promise<void> | null = null
  let extraRequest: Promise<void> | null = null
  let shaperRequest: Promise<Shaper> | null = null
  let grid: ShapeGrid | null = null
  /** The proportions the shared systems have in the engine now. */
  let body: Sex = 'm'
  /** Those systems, as they were downloaded. */
  const shared = new Map<string, { system: ModelSystem; geometry: SystemGeometry }>()
  let requests = new Map<SystemKey, Promise<void>>()
  let abort = new AbortController()
  const history = new History<AtlasView>()
  let insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  /** The selected piece is covered, so the rest turns see-through. */
  let cleared = false
  /** That wasn't enough, or it is inside others: everything else does. */
  let bare = false
  /** The reader moved the camera since the last framing: don't take it away on resize. */
  let moved = false
  /** Closing the card goes back to the double view it came from. */
  let returnToDouble = false

  const facing = computed<Facing | null>(() => {
    if (double.value) return 'double'
    const near = (degrees: number) => Math.abs(((turn.value - degrees + 540) % 360) - 180) < 12
    if (near(0)) return 'anterior'
    if (near(180)) return 'posterior'
    return near(90) || near(-90) ? 'lateral' : null
  })

  /* ---------- practising ---------- */

  /** What a question shows. While there is one, it decides everything that is drawn. */
  const scene = shallowRef<Scene | null>(null)
  let before: { view: AtlasView; double: boolean } | null = null
  let onSceneTap: (sel: Selection) => void = () => {}
  let sceneFlight: () => boolean = () => true

  function paintScene(s: Scene) {
    const over = new Set(hovered.value?.ids)
    const shade = shades(s)
    const style = getComputedStyle(document.documentElement)
    const color = (mark: Mark | undefined) => {
      const token = mark && MARK_COLORS[mark]
      return token ? style.getPropertyValue(token).trim() : null
    }
    engine?.paint(
      (id) => {
        const piece = pieces[id]
        if (!piece) {
          const patch = insertionPieces[id]
          const shown =
            s.show === 'insertions' &&
            patch?.unit === s.unit.key &&
            (!s.side || patch.side === s.side)
          return { state: shown ? SOLID : HIDDEN, highlight: 0 }
        }
        const mark = s.marks.get(id)
        return {
          state: sceneState(piece, s),
          highlight: mark
            ? glows(mark)
              ? 1
              : 0.3
            : over.has(id)
              ? 0.5
              : isCandidate(piece, s)
                ? 0.3
                : 0,
          color: color(mark),
          shade: mark ? 1 : shade.get(id),
        }
      },
      {
        focus: s.show === 'context' || s.show === 'faint',
        occlusion: 0.55,
        behind: s.show === 'faint' || s.cleared || (s.show === 'insertions' && !s.bones),
        swell: 1.2,
      },
    )
  }

  /** Leave the atlas as it was, to come back to it afterwards. */
  function enterStage(tapped: (sel: Selection) => void) {
    if (!before) {
      setTool(null)
      deselect()
      before = { view: view.value, double: double.value }
    }
    returnToDouble = false
    onSceneTap = tapped
  }
  function leaveStage() {
    scene.value = null
    hovered.value = null
    if (!before) return
    view.value = before.view
    setDouble(before.double)
    before = null
    repaint()
    frame()
  }

  const sexOf = (list: Unit[]) => list.find((u) => u.sex)?.sex ?? undefined

  /** Everything the scene needs, downloaded. False when it couldn't be. */
  async function readyFor(list: Unit[], withInsertions: boolean): Promise<boolean> {
    const { signal } = abort
    for (const system of new Set(list.map((u) => u.system)))
      if (!(await ensure(system, sexOf(list)))) return false
    if (list.some((u) => u.sex === 'f' && u.system !== 'p') && !(await ensureFemale())) {
      return false
    }
    if (withInsertions) {
      try {
        await Promise.all([loadInsertions(), ensure('h')])
      } catch {
        return false
      }
    }
    return !signal.aborted
  }

  /** Show it, and tell whether what it asks about can be seen well enough. */
  function setScene(next: Scene, fly: SceneFlight = 'stay'): boolean {
    if (!before) return true
    scene.value = next
    hovered.value = null
    if (double.value) setDouble(false)
    repaint()
    if (fly === 'stay') return true
    moved = false
    sceneFlight = () => {
      const s = scene.value
      if (!s || !engine) return true
      const sideOf = s.bothSides ? '' : s.side
      if (fly === 'near') {
        // Close, not on top: with the target dead centre there would be nothing left to find.
        engine.flyToPieces(
          [s.unit, ...nearest(s.unit, s.side, s.others, 2)].flatMap((u) => idsOn(u, s.side)),
        )
        return true
      }
      for (let now: Scene | null = s; now; now = plainer(now)) {
        if (now !== s) {
          scene.value = now
          repaint()
        }
        const asked = now.show === 'insertions' ? marksOf(now) : subjects(now)
        const all = [now.unit, ...now.others].flatMap((u) => idsOn(u, sideOf))
        const showing = engine.present(fly === 'all' ? all : asked.flat(), asked)
        if (isClear(showing)) return true
        // Small marks get no bigger without the bone they are on.
        if (now.show === 'insertions' && showing.share >= CLEAR.share) return false
      }
      return false
    }
    return sceneFlight()
  }
  /** Where it starts and where it ends, apart: seeing one of the two is not enough. */
  const marksOf = (s: Scene) =>
    (['origin', 'insertion'] as const)
      .map((kind) =>
        s.unit.insertions.filter((id) => {
          const patch = insertionPieces[id]
          return patch?.kind === kind && (!s.side || patch.side === s.side)
        }),
      )
      .filter((ids) => ids.length > 0)
  const isClear = ({ px, share }: Showing) => px >= CLEAR.px && share >= CLEAR.share
  const extentOf = (ids: number[]) => engine?.extentOf(ids) ?? 0

  /** The closest to a structure, by the middle of each. */
  function nearest(unit: Unit, side: Side, list: Unit[], count: number): Unit[] {
    const from = engine?.centerOf(idsOn(unit, side))
    if (!from) return list.slice(0, count)
    const away = (u: Unit) => {
      const at = engine?.centerOf(idsOn(u, side))
      return at ? Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]) : 99
    }
    return list
      .map((u) => ({ u, d: away(u) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map((x) => x.u)
  }

  /* ---------- painting ---------- */

  /** The jejunum and the ileum are also stored as one: that one makes way for either. */
  const insteadOf = (sel: Selection) =>
    new Set(
      sel.ids.flatMap((id) => {
        const whole = SAME_AS[units?.ofPiece(id)?.key ?? '']
        return units?.find(whole ?? '')?.pieces.map((p) => p.id) ?? []
      }),
    )

  const focusOf = (sel: Selection | null): Focus | null =>
    sel && {
      ids: new Set(sel.ids),
      system: sel.whole ? null : sel.unit.system,
      cleared,
      bare,
      instead: insteadOf(sel),
    }

  function repaint() {
    if (!engine) return
    const { systems, seeThrough, sheerWraps } = view.value
    const wrapped = !scene.value && systems.f && !seeThrough && !sheerWraps
    for (const key of WRAPPED) {
      const file = manifest?.systems[key].file
      if (file) engine.setLift(file, wrapped ? WRAPPED_LIFT : 0)
    }
    if (scene.value) return paintScene(scene.value)
    const v = view.value
    const sel = selected.value
    const focus = focusOf(sel)
    const over = new Set(hovered.value?.ids)
    const attached = insertions.value === 'on' && sel ? sel : null
    const strength = sel ? highlightOf(sel) : 0
    engine.paint(
      (id) => {
        const piece = pieces[id]
        if (!piece) {
          const patch = insertionPieces[id]
          const shown =
            attached &&
            patch?.unit === attached.unit.key &&
            (!attached.side || patch.side === attached.side)
          return { state: shown ? SOLID : HIDDEN, highlight: 0 }
        }
        const unit = units?.ofPiece(id)
        return {
          state:
            attached && focus ? stateWithInsertions(piece, focus) : pieceState(piece, v, focus),
          highlight: focus?.ids.has(id) ? strength : over.has(id) ? 0.5 : 0,
          color:
            unit && study ? paletteColor(v.palette, unit, piece.entry, study, nerves.value) : null,
        }
      },
      {
        focus: sel !== null && !v.isolated && !attached && lookOf(v, sel.ids) === 'solid',
        // The baked shadows assume the whole body around each piece.
        occlusion:
          cleared || bare ? 0.25 : v.isolated || v.region || v.seeThrough || attached ? 0.55 : 1,
        behind: bare,
      },
    )
  }
  /** Several at once keep some of their own colour, to tell them apart. So does what has a spot. */
  const highlightOf = ({ point, whole }: Selection) =>
    point || whole?.units.every(isExtra) ? 0.3 : whole ? 0.6 : 1

  function show(next: AtlasView) {
    const before = view.value
    view.value = next
    const several = selected.value?.whole && organs?.wholes.get(selected.value.unit.key)
    // The other body has its own pieces of it, or none.
    if (several && before.sex !== next.sex) selected.value = wholeSelection(several)
    const sel = selected.value
    const focus = focusOf(sel)
    if (focus && !pieces.some((p) => p && focus.ids.has(p.id) && within(p, next, focus))) deselect()
    repaint()
  }
  /** It would show, had they not taken that one away: its card stays, to bring it back. */
  const within = (piece: Piece, v: AtlasView, focus: Focus) =>
    pieceState(piece, v.hidden.length ? { ...v, hidden: [] } : v, focus) !== HIDDEN

  function change(next: AtlasView) {
    history.push(view.value)
    undoSteps.value = history.size
    show(next)
  }

  /** Pictures for the panels, taken from the model itself. */
  function takeThumbnails(systems: SystemKey[], regions: RegionKey[]) {
    if (!engine) return
    const paintOnly = (test: (piece: Piece) => boolean) =>
      engine?.paint((id) => {
        const piece = pieces[id]
        return { state: piece && !piece.extra && test(piece) ? SOLID : HIDDEN, highlight: 0 }
      })
    const { sex } = view.value
    const frames = framesOf(sex)
    // Always the same layers, whatever else has been loaded by then.
    const outline = (p: Piece) =>
      FIRST_SYSTEMS.includes(p.system) || (p.sex === 'f' && p.system !== 'p')
    const ownBody = (p: Piece) => !p.sex || p.sex === sex
    for (const key of systems) {
      const {
        center,
        height,
        turn: degrees,
      } = {
        ...systemInfo[key].thumb,
        ...(sex === 'f' && manifest?.femaleShape.thumbs[key]),
      }
      // Framed on the head: with it closed there is nothing to photograph.
      if (noHead() && center[1] >= 1.55) continue
      paintOnly((p) => p.system === key && ownBody(p))
      systemThumbs[key] = engine.thumbnail(center, height, degrees, 96)
    }
    for (const key of regions) {
      const r = { ...regionInfo[key], ...frames?.[key] }
      paintOnly(
        (p) => outline(p) && showsIn(p, key) && ownBody(p) && !(key === 's' && p.side === 'l'),
      )
      regionThumbs[key] = engine.thumbnail(r.center, r.height, key === 'c' ? 28 : r.turn, 150)
    }
    repaint()
  }

  /** The framings of the female body. The male ones are those of the catalogue. */
  const framesOf = (sex: Sex): Record<'body' | RegionKey, Frame> | null =>
    sex === 'f' ? (manifest?.femaleShape.frames ?? null) : null

  /* ---------- loading ---------- */

  /** What gives the shared systems the proportions of the female body. */
  function loadShaper(): Promise<Shaper> {
    const { signal } = abort
    shaperRequest ??= (async () => {
      const file = manifest?.femaleShape
      if (!file) throw new Error('anatomy model: no manifest')
      const { from, step, size, scale } = file
      const bytes = await inflate(await download(fileUrl(file.file), signal))
      grid = { from, step, size, scale, offsets: new Int16Array(bytes.buffer) }
      return new Shaper(grid)
    })().catch((error) => {
      shaperRequest = null
      throw error
    })
    return shaperRequest
  }

  /** A system both bodies have, drawn from the start with the proportions on show. */
  async function addShared(
    system: ModelSystem,
    geometry: SystemGeometry,
    options: Parameters<AnatomyEngine['addSystem']>[2],
    signal: AbortSignal,
  ) {
    let shape: Shape | null = null
    // They may change bodies meanwhile, and there must be no gap between asking and drawing.
    while (body === 'f' && !shape) {
      shape = await (await loadShaper()).run(geometry, system.entries)
    }
    if (signal.aborted || !engine) return
    engine.addSystem(system, geometry, options)
    if (body === 'f') engine.reshape(system.file, shape)
    shared.set(system.file, { system, geometry })
  }

  /**
   * Take what both bodies share to the proportions of one. Going back drops the
   * other shape instead of keeping two of everything in memory.
   */
  async function reshapeTo(sex: Sex) {
    const { signal } = abort
    const shapes = new Map<string, Shape>()
    if (sex === 'f' && body !== 'f') {
      const shaper = await loadShaper()
      for (;;) {
        const missing = [...shared].filter(([file]) => !shapes.has(file))
        if (!missing.length) break
        await Promise.all(
          missing.map(async ([file, { system, geometry }]) => {
            shapes.set(file, await shaper.run(geometry, system.entries))
          }),
        )
        if (signal.aborted) return
      }
    }
    if (signal.aborted || body === sex) return
    body = sex
    for (const file of shared.keys()) engine?.reshape(file, shapes.get(file) ?? null)
  }

  function load(key: SystemKey, onBytes?: (count: number) => void): Promise<void> {
    const running = requests.get(key)
    if (running) return running
    const { signal } = abort
    const request = (async () => {
      const system = manifest?.systems[key]
      if (!system) throw new Error('anatomy model: no manifest')
      loading.add(key)
      const geometry = decodeSystem(
        await inflate(await download(fileUrl(system.file), signal, onBytes)),
      )
      if (signal.aborted || !engine) return
      const options = {
        dry: key === 'h',
        spread: (entry: ModelEntry, bounds: Bounds) => spreadOffset(key, entry.depth, bounds),
        lift: key === 'p' ? SKIN_LIFT : 0,
      }
      // Each body has its own skin: that one never changes shape.
      if (key === 'p') engine.addSystem(system, geometry, options)
      else await addShared(system, geometry, options, signal)
      if (signal.aborted) return
      loaded.add(key)
      repaint()
    })()
      .catch((error) => {
        requests.delete(key)
        throw error
      })
      .finally(() => loading.delete(key))
    requests.set(key, request)
    return request
  }

  /** The skin is another file in each body: never the one that isn't on show. */
  const ensure = (key: SystemKey, sex: Sex = view.value.sex): Promise<boolean> =>
    key === 'p' && sex === 'f' ? ensureFemaleSkin() : ensureSystem(key)

  /** Load a system that isn't essential. A failure is said out loud and can be retried. */
  async function ensureSystem(key: SystemKey): Promise<boolean> {
    if (loaded.has(key)) return true
    const { signal } = abort
    try {
      await load(key)
      if (signal.aborted) return false
      // The skin has a picture for each body, and they may have changed meanwhile.
      if (key === 'p' ? view.value.sex === 'm' : !systemThumbs[key]) takeThumbnails([key], [])
      return true
    } catch {
      if (!signal.aborted) {
        toast.error(`No pudimos cargar: ${systemInfo[key].name}`, {
          action: { label: 'Reintentar', onClick: () => void ensureSystem(key) },
        })
      }
      return false
    }
  }

  /** The female organs are their own file, fetched the first time they are asked for. */
  async function ensureFemale(): Promise<boolean> {
    const { signal } = abort
    femaleRequest ??= (async () => {
      const file = manifest?.female
      if (!file) throw new Error('anatomy model: no manifest')
      const geometry = decodeSystem(await inflate(await download(fileUrl(file.file), signal)))
      if (signal.aborted) return
      engine?.addSystem(file, geometry, {
        spread: (entry, bounds) => {
          const system = file.entries.find((e) => e === entry)?.system ?? 'o'
          return spreadOffset(system, entry.depth, bounds)
        },
      })
      repaint()
    })()
    try {
      await femaleRequest
      return !signal.aborted
    } catch {
      if (!signal.aborted) {
        femaleRequest = null
        toast.error('No pudimos cargar el modelo de mujer', {
          action: { label: 'Reintentar', onClick: () => void setSex('f') },
        })
      }
      return false
    }
  }

  /** What lies inside others, fetched the first time one of them is opened. */
  async function ensureExtra(): Promise<boolean> {
    const { signal } = abort
    extraRequest ??= (async () => {
      const file = manifest?.extra
      if (!file) throw new Error('anatomy model: no manifest')
      const geometry = decodeSystem(await inflate(await download(fileUrl(file.file), signal)))
      const spread = (entry: ModelEntry, bounds: Bounds) =>
        spreadOffset(file.entries.find((e) => e === entry)?.system ?? 'o', entry.depth, bounds)
      await addShared(file, geometry, { spread }, signal)
      repaint()
    })()
    try {
      await extraRequest
      return !signal.aborted
    } catch {
      if (!signal.aborted) {
        extraRequest = null
        toast.error('No pudimos cargar esa estructura. Revisá tu conexión y probá otra vez.')
      }
      return false
    }
  }

  async function ensureFemaleSkin(): Promise<boolean> {
    const { signal } = abort
    skinRequest ??= (async () => {
      const file = manifest?.femaleSkin
      if (!file) throw new Error('anatomy model: no manifest')
      loading.add('p')
      const geometry = decodeSystem(await inflate(await download(fileUrl(file.file), signal)))
      if (signal.aborted) return
      engine?.addSystem(file, geometry, {
        spread: (entry, bounds) => spreadOffset('p', entry.depth, bounds),
        lift: SKIN_LIFT,
      })
      repaint()
      if (view.value.sex === 'f') takeThumbnails(['p'], [])
    })().finally(() => loading.delete('p'))
    try {
      await skinRequest
      return !signal.aborted
    } catch {
      if (!signal.aborted) {
        skinRequest = null
        toast.error('No pudimos cargar la piel de mujer', {
          action: { label: 'Reintentar', onClick: () => void ensureFemaleSkin() },
        })
      }
      return false
    }
  }

  /** The pictures of the panels, of the body on show. */
  function refreshThumbnails() {
    delete systemThumbs.p
    const { sex } = view.value
    const skin = sex === 'f' ? skinRequest !== null : loaded.has('p')
    takeThumbnails(
      SYSTEM_KEYS.filter((key) => (key === 'p' ? skin : loaded.has(key))),
      REGIONS.map((r) => r.key),
    )
  }

  /** Everything one body needs before it can show. A failure is said out loud. */
  async function prepare(sex: Sex): Promise<boolean> {
    const { signal } = abort
    changingSex.value = true
    try {
      // With the skin on, wait for its own: the other one must never show meanwhile.
      const parts = await Promise.all([
        sex === 'm' || ensureFemale(),
        !view.value.systems.p || ensure('p', sex),
      ])
      if (!parts.every(Boolean)) return false
      await reshapeTo(sex)
      return !signal.aborted
    } catch {
      if (!signal.aborted) {
        toast.error('No pudimos cargar el cuerpo de mujer', {
          action: { label: 'Reintentar', onClick: () => void setSex(sex) },
        })
      }
      return false
    } finally {
      changingSex.value = false
    }
  }

  /** Same layers, side and structure, in the other body. */
  async function setSex(sex: Sex): Promise<boolean> {
    if (sex === view.value.sex) return true
    if (!(await prepare(sex))) return false
    // They may have turned the skin on meanwhile, and that brought the other body's.
    if (view.value.systems.p && !(await ensure('p', sex))) return false
    const { isolated } = view.value
    const stays = isolated?.every((id) => !pieces[id]?.sex) ? isolated : null
    const skin = selected.value?.unit.system === 'p' ? selected.value : null
    change({ ...withSex(view.value, sex), isolated: stays })
    const twin = skin && units?.byKey.get(skinTwin(skin.unit.key, sex))
    if (twin) select(selection(twin, skin.side))
    refreshThumbnails()
    refreshFrame()
    return true
  }

  /** The body changed under the camera: fit the same thing again, from the same angle. */
  function refreshFrame() {
    if (scene.value) return
    if (selected.value) {
      if (selected.value.point) flyToSelected()
      else engine?.flyToPieces(focusIds(), turn.value)
      return
    }
    frame({ degrees: double.value || tool.value === 'cut' ? undefined : turn.value })
  }

  async function start(canvas: HTMLCanvasElement) {
    stop()
    abort = new AbortController()
    const { signal } = abort
    status.value = 'loading'
    progress.value = 0
    if (!supported()) {
      status.value = 'unsupported'
      return
    }
    try {
      const [{ AnatomyEngine }, data, cards, names] = await Promise.all([
        import('~/utils/anatomia/engine'),
        json<ModelManifest>(fileUrl(MODEL_MANIFEST_URL), signal),
        json<StudyData>(fileUrl(STUDY_URL), signal),
        json<OrgansData>(fileUrl(ORGANS_URL), signal),
      ])
      if (signal.aborted) return
      manifest = data
      study = cards
      pieces = buildPieces(data)
      units = buildUnits(pieces, cards)
      insertionPieces = buildInsertions(data, units)
      organs = readOrgans(names, units)
      index = searchIndex(units, organs, names)
      nerves.value = nerveColors(cards)
      engine = new AnatomyEngine(canvas)
      engine.onContextLost = () => {
        stop()
        status.value = 'error'
      }
      engine.onGrab = () => {
        moved = true
      }
      engine.onDraw = drawn
      engine.setInsets(insets)
      engine.setDouble(double.value)

      const total = FIRST_SYSTEMS.reduce((sum, key) => sum + data.systems[key].bytes, 0)
      let received = 0
      await Promise.all(
        FIRST_SYSTEMS.map((key) =>
          load(key, (count) => {
            received += count
            progress.value = Math.min(1, received / total)
          }),
        ),
      )
      if (signal.aborted) return
      takeThumbnails(
        FIRST_SYSTEMS,
        REGIONS.map((r) => r.key),
      )
      frame({ instant: true })
      status.value = 'ready'
    } catch {
      if (signal.aborted) return
      stop()
      status.value = 'error'
      // Signed in somewhere else meanwhile? Then the page has something better to say.
      void session.refresh()
      return
    }
    for (const key of BACKGROUND_SYSTEMS) {
      if (signal.aborted) return
      await ensure(key)
    }
  }

  function stop() {
    abort.abort()
    engine?.dispose()
    engine = null
    requests = new Map()
    loaded.clear()
    loading.clear()
    selected.value = null
    hovered.value = null
    insertions.value = 'off'
    insertionsRequest = null
    femaleRequest = null
    skinRequest = null
    extraRequest = null
    void shaperRequest?.then((shaper) => shaper.dispose()).catch(() => {})
    shaperRequest = null
    shared.clear()
    body = 'm'
    scene.value = null
    before = null
    tool.value = null
    cleared = false
    bare = false
  }

  let onDrawn: () => void = () => {}
  function drawn() {
    if (!engine) return
    turn.value = Math.round(engine.turn())
    lookHeight.value = Math.round(engine.viewpoint().target[1] * 100) / 100
    onDrawn()
  }

  /* ---------- camera ---------- */

  function setDouble(on: boolean) {
    double.value = on && !noDouble()
    engine?.setDouble(double.value)
  }

  const cutView = () => cutTurn(cut.value.axis, cut.value.flipped)

  /** Fit the region on screen, or the whole body. A cut chooses its own angle. */
  function frame({ degrees, instant = false }: { degrees?: number; instant?: boolean } = {}) {
    moved = false
    const plane = tool.value === 'cut' && degrees === undefined ? cutView() : null
    // Spread apart, the body takes more room. Seen from above, it looks shorter.
    const apart = tool.value === 'spread' ? 1 + (spread.value / 100) * 0.3 : 1
    const scale = plane?.rise ? 0.72 : apart
    const key = view.value.region
    const base = key ? regionInfo[key] : BODY
    const r = { ...base, ...framesOf(view.value.sex)?.[key ?? 'body'] }
    engine?.flyToBox(
      r.center,
      r.height * scale,
      r.height * r.aspect * (tool.value === 'spread' ? apart * 1.25 : 1),
      degrees ?? plane?.turn ?? r.turn,
      instant,
      plane?.rise,
    )
  }

  function lookFrom(from: Facing) {
    returnToDouble = false
    setDouble(from === 'double')
    if (from === 'double') {
      frame()
    } else if (selected.value) {
      engine?.flyToPieces(focusIds(), TURNS[from])
    } else {
      frame({ degrees: TURNS[from] })
    }
  }

  function setInsets(next: Insets) {
    insets = next
    engine?.setInsets(next)
  }

  /** A panel opened or closed: the body takes the room it left, keeping angle and nearness. */
  function makeRoom(next: Insets) {
    insets = next
    if (status.value === 'ready') engine?.reframe(next)
    else engine?.setInsets(next)
  }

  /** The window changed size: fit again, unless the reader had chosen a spot. */
  function refit({ instant = true } = {}) {
    if (scene.value) {
      if (!moved) sceneFlight()
      return
    }
    if (status.value === 'ready' && !selected.value && !moved) {
      frame({ degrees: double.value || tool.value === 'cut' ? undefined : turn.value, instant })
    }
  }

  /* ---------- structures ---------- */

  const selectionOf = (piece: Piece): Selection | null => {
    const unit = units?.ofPiece(piece.id)
    return unit ? selection(unit, piece.side) : null
  }

  function selection(unit: Unit, side: Side, part: string | null = null): Selection {
    const from = unit.parts.find((p) => p.entry === part) ?? unit
    return { unit, side, part, ids: piecesOn(from, side).map((p) => p.id) }
  }

  /** All of an organ, on both sides: what is of this body and open for them. */
  function wholeSelection(whole: Whole): Selection | null {
    const { sex } = view.value
    const own = whole.units.filter((u) => inSex(u, sex) && !closed(u))
    const parts = own.map((u) => portionOf(whole, u))
    const unit = asUnit(whole, parts, sex)
    return (
      unit && {
        unit,
        side: '',
        part: null,
        ids: unit.pieces.map((p) => p.id),
        whole: { organ: whole.organ, units: parts },
      }
    )
  }

  /** Where the chosen spot is on the body on show. */
  function spotOf(sel: Selection | null): Spot | null {
    const piece = sel?.point && sel.unit.pieces.find((p) => p.id === sel.ids[0])
    if (!sel?.point || !piece) return null
    const place = placePoint(sel.point, piece.side, body === 'f' && !piece.sex ? grid : null)
    return place && { id: piece.id, ...place }
  }

  /** What to look at: the insertions while they show, or the structure. */
  function focusIds(): number[] {
    const sel = selected.value
    if (!sel) return []
    if (insertions.value !== 'on') return sel.whole ? closeUp(sel.unit) : sel.ids
    return sel.unit.insertions.filter((id) => !sel.side || insertionPieces[id]?.side === sel.side)
  }

  function hover(x: number, y: number): boolean {
    const id = engine?.pick(x, y) ?? null
    const piece = id === null ? undefined : pieces[id]
    const next = piece ? selectionOf(piece) : null
    const same = next?.unit === hovered.value?.unit && next?.side === hovered.value?.side
    if (!same) {
      hovered.value = next
      repaint()
    }
    return next !== null
  }
  function unhover() {
    if (!hovered.value) return
    hovered.value = null
    repaint()
  }

  /** A tap goes through what is transparent, unless there is nothing behind. */
  function pickSheer(x: number, y: number): number | null {
    const veils = new Set(
      pieces
        .filter((p) => {
          const state = p && pieceState(p, view.value)
          return state === VEIL || (p?.sheer && state === GHOST)
        })
        .map((p) => p.id),
    )
    if (!engine || !veils.size) return null
    engine.paint((id) => ({ state: veils.has(id) ? SOLID : HIDDEN, highlight: 0 }))
    const id = engine.pick(x, y)
    repaint()
    return id
  }

  /** A tap or click on the model. On empty space it closes the card. */
  function tap(x: number, y: number, travel: boolean) {
    if (scene.value) return tapScene(engine?.pick(x, y) ?? null)
    const id = engine?.pick(x, y) ?? pickSheer(x, y)
    if (id === null) return close()
    const piece = pieces[id]
    const next = piece && selectionOf(piece)
    if (next) select(next, { travel })
  }

  function tapScene(id: number | null) {
    const piece = id === null ? undefined : pieces[id]
    const next = piece && selectionOf(piece)
    if (next) onSceneTap(next)
  }

  function select(next: Selection, { travel = false } = {}) {
    cleared = false
    bare = next.ids.every((id) => pieces[id]?.extra)
    insertions.value = 'off'
    selected.value = next
    hovered.value = null
    repaint()
    if (!travel && !double.value) return
    if (double.value) {
      returnToDouble = true
      setDouble(false)
    }
    flyToSelected()
  }

  /** Go and see it, and make way if others are covering it. */
  function flyToSelected() {
    const turn = selected.value?.whole && jointTurn(selected.value.unit.key)
    const inside =
      turn !== undefined || (selected.value?.ids.every((id) => pieces[id]?.extra) ?? false)
    if (cleared || bare !== inside) {
      cleared = false
      bare = inside
      repaint()
    }
    if (turn !== undefined && insertions.value !== 'on') {
      engine?.flyToPieces(focusIds(), turn)
      return
    }
    const spot = spotOf(selected.value)
    const seen = () =>
      spot
        ? (engine?.flyToSpot(spot) ?? true)
        : (engine?.flyToPieces(focusIds(), undefined, undefined, bare) ?? 1) >= COVERED
    if (seen() || insertions.value === 'on' || bare) return
    // The bones stay when the rest makes way, unless they still cover it. A whole organ or a
    // spot needs them gone from the start.
    if (!spot && !selected.value?.whole) {
      cleared = true
      repaint()
      if (seen()) return
      cleared = false
    }
    bare = true
    repaint()
    seen()
  }

  function selectCenter() {
    const now = scene.value
    if (now) {
      // The question frames several at once, and the middle can fall between them.
      const candidate = (id: number) => {
        const piece = pieces[id]
        return piece !== undefined && isCandidate(piece, now)
      }
      return tapScene(engine?.pickNearCenter(candidate) ?? null)
    }
    const id = engine?.pickCenter() ?? null
    const piece = id === null ? undefined : pieces[id]
    const next = piece && selectionOf(piece)
    if (next) select(next)
  }

  /** Open a structure by its key, from search, a link or another card. */
  async function open(asked: string, side: Side | null = null): Promise<boolean> {
    const key = currentKey(asked)
    const whole = organs?.wholes.get(key)
    if (whole) return openWhole(whole)
    const point = organs?.points.get(key)
    const unit = point?.unit ?? units?.byKey.get(skinTwin(key, view.value.sex)) ?? units?.find(key)
    if (!unit || (point && !point.at) || !(await bring([unit], unit.sex))) return false
    const has = (s: Side) => unit.pieces.some((p) => p.side === s)
    // The two kidneys aren't alike: a spot of the right one is only there.
    const only = point && point.side !== 'pair' ? point.side : null
    const usual = has('r') ? 'r' : has('l') ? 'l' : ''
    const on: Side = only ?? (side && has(side) ? side : usual)
    goTo({ ...selection(unit, on), ...(point && { point }) })
    return true
  }

  async function openWhole(whole: Whole): Promise<boolean> {
    const sex = whole.sex ?? view.value.sex
    if (
      !(await bring(
        whole.units.filter((u) => inSex(u, sex) && !closed(u)),
        whole.sex,
      ))
    )
      return false
    const next = wholeSelection(whole)
    if (next) goTo(next)
    return next !== null
  }

  /** Download what these need. Something of the other body brings all of that body with it. */
  async function bring(list: Unit[], sex: Sex | null): Promise<boolean> {
    const systems = new Set(list.filter((u) => !isExtra(u)).map((u) => u.system))
    const ready = await Promise.all([
      ...[...systems].map((key) => ensure(key, sex ?? undefined)),
      ...(list.some(isExtra) ? [ensureExtra()] : []),
    ])
    return ready.every(Boolean) && (!sex || (await setSex(sex)))
  }

  /** Undo whatever keeps it from showing, and go there. */
  function goTo(next: Selection) {
    const revealed = revealing(
      view.value,
      next.unit.pieces.filter((p) => next.ids.includes(p.id)),
    )
    if (revealed !== view.value) {
      deselect()
      change(revealed)
    }
    select(next, { travel: true })
  }

  function choosePart(part: string | null) {
    const sel = selected.value
    if (!sel) return
    const next = selection(sel.unit, sel.side, part)
    selected.value = next
    if (view.value.isolated) change(withIsolated(view.value, next.ids))
    else repaint()
  }

  function deselect() {
    selected.value = null
    insertions.value = 'off'
    cleared = false
    bare = false
  }

  /** Close the card: isolation ends with it, and the double view comes back. */
  function close() {
    if (!selected.value) return
    deselect()
    if (view.value.isolated) change(withIsolated(view.value, null))
    else repaint()
    if (returnToDouble) {
      returnToDouble = false
      setDouble(tool.value !== 'cut')
      frame()
    }
  }

  function toggleIsolated() {
    const sel = selected.value
    if (!sel) return
    insertions.value = 'off'
    // Alone and hidden at once would leave an empty sheet.
    const shown = view.value.isolated ? view.value : withRestored(view.value, sel.ids)
    change(withIsolated(shown, view.value.isolated ? null : sel.ids))
  }

  const look = computed<Look>(() => lookOf(view.value, selected.value?.ids ?? []))
  function ghostSelected() {
    const sel = selected.value
    if (!sel) return
    if (look.value === 'veiled') return showSelected()
    // What was transparent to let it be seen comes back: now it is this one that lets through.
    cleared = false
    bare = false
    change(withGhost(view.value, sel.ids))
  }
  function hideSelected() {
    const sel = selected.value
    if (!sel) return
    if (look.value === 'hidden') return showSelected()
    cleared = false
    bare = false
    change(withHidden(view.value, sel.ids))
  }
  /** As it was before hiding it or making it transparent. */
  function showSelected() {
    if (selected.value) change(withRestored(view.value, selected.value.ids))
  }

  /* ---------- insertions ---------- */

  /** Only fetched the first time someone asks for them. */
  function loadInsertions(): Promise<void> {
    const { signal } = abort
    insertionsRequest ??= (async () => {
      const file = manifest?.insertions
      if (!file) throw new Error('anatomy model: no manifest')
      const geometry = decodeSystem(await inflate(await download(fileUrl(file.file), signal)))
      await addShared(file, geometry, {}, signal)
    })().catch((error) => {
      insertionsRequest = null
      throw error
    })
    return insertionsRequest
  }

  async function toggleInsertions() {
    const sel = selected.value
    if (!sel) return
    if (insertions.value !== 'off') {
      insertions.value = 'off'
      repaint()
      flyToSelected()
      return
    }
    insertions.value = 'loading'
    const { signal } = abort
    try {
      await Promise.all([loadInsertions(), ensure('h')])
    } catch {
      if (signal.aborted) return
      if (insertions.value === 'loading') insertions.value = 'off'
      toast.error('No pudimos cargar las inserciones', {
        action: { label: 'Reintentar', onClick: () => void toggleInsertions() },
      })
      return
    }
    // They may have moved on to something else while it loaded.
    if (signal.aborted || insertions.value !== 'loading' || selected.value?.unit !== sel.unit)
      return
    // The patches sit on bones in their place, so the pieces come back together.
    if (tool.value === 'spread') setTool(null)
    if (view.value.isolated) change(withIsolated(view.value, null))
    insertions.value = 'on'
    if (double.value) {
      returnToDouble = true
      setDouble(false)
    }
    cleared = false
    repaint()
    engine?.flyToPieces(focusIds())
  }

  /* ---------- tools ---------- */

  function setTool(next: Tool | null) {
    const before = tool.value
    if (next === before) return
    tool.value = next
    applyCut()
    engine?.setSpread(next === 'spread' ? spread.value / 100 : 0, { glide: true })
    if (next === 'spread' && insertions.value !== 'off') void toggleInsertions()
    if (selected.value) {
      if (next === 'cut') flyToCut()
      return
    }
    if (next === 'cut') {
      setDouble(false)
      frame()
    } else if (before === 'cut' || before === 'spread' || next === 'spread') {
      if (before === 'cut') setDouble(view.value.region === null)
      frame()
    }
  }

  function applyCut() {
    engine?.setCut(
      tool.value === 'cut' ? cutPlane(cut.value.axis, cut.value.advance, cut.value.flipped) : null,
    )
  }
  /** Look at the section, near the chosen structure when there is one. */
  function flyToCut() {
    if (!selected.value) return frame()
    if (double.value) {
      returnToDouble = true
      setDouble(false)
    }
    const { turn: degrees, rise } = cutView()
    engine?.flyToPieces(focusIds(), degrees, rise)
  }
  function setCut(next: Partial<Cut>) {
    const turned =
      (next.axis !== undefined && next.axis !== cut.value.axis) ||
      (next.flipped !== undefined && next.flipped !== cut.value.flipped)
    cut.value = { ...cut.value, ...next }
    applyCut()
    if (turned) flyToCut()
  }
  function setSpread(amount: number) {
    spread.value = amount
    if (tool.value !== 'spread') return
    engine?.setSpread(amount / 100)
    refit({ instant: false })
  }
  const toggleSeeThrough = () => change(withSeeThrough(view.value, !view.value.seeThrough))
  const setPalette = (palette: Palette) => {
    if (palette !== view.value.palette) change(withPalette(view.value, palette))
  }

  /* ---------- what shows ---------- */

  async function setSystem(key: SystemKey, on: boolean) {
    if (on && !(await ensure(key))) return
    // They may have switched bodies while the skin loaded.
    if (on && key === 'p' && !(await ensure('p'))) return
    change(withSystem(view.value, key, on))
  }

  /** All of them in one step, so one undo takes it back. What fails to load stays off. */
  async function setEverySystem(keys: SystemKey[], on: boolean) {
    const ready = on ? await Promise.all(keys.map((key) => ensure(key))) : keys.map(() => true)
    const able = keys.filter((_, i) => ready[i])
    if (able.length) change(withEverySystem(view.value, able, on))
  }
  /** Bring back what they took away of one system. */
  function completeSystem(key: SystemKey) {
    const v = key === 'm' ? withDepth(view.value, 1) : withSystem(view.value, key, true)
    change(withRestored(v, changedIn(key)))
  }
  /** Hidden or made transparent, of one system. */
  const changedIn = (key: SystemKey) =>
    [...view.value.hidden, ...view.value.ghosted].filter(
      (id) => pieces[id]?.system === key && !pieces[id]?.extra,
    )
  /** How many structures they took away of each system. */
  const altered = computed(() => {
    const count: Partial<Record<SystemKey, number>> = {}
    for (const key of SYSTEM_KEYS) {
      const names = new Set(changedIn(key).map((id) => units?.ofPiece(id)?.key))
      if (names.size) count[key] = names.size
    }
    return count
  })

  async function onlySystem(key: SystemKey) {
    if (!(await ensure(key))) return
    change(withOnlySystem(view.value, key))
  }

  const setDepth = (depth: number) => {
    if (depth !== view.value.depth) change(withDepth(view.value, depth))
  }

  function setRegion(region: RegionKey | null) {
    deselect()
    returnToDouble = false
    change(withRegion(view.value, region))
    setDouble(region === null && tool.value !== 'cut')
    frame()
  }

  async function undo() {
    if (changingSex.value) return
    const previous = history.undo()
    undoSteps.value = history.size
    if (!previous) return
    const regionChanged = previous.region !== view.value.region
    const sexChanged = previous.sex !== view.value.sex
    if (sexChanged && !(await prepare(previous.sex))) return
    show(previous)
    if (sexChanged) refreshThumbnails()
    if (previous.systems.p) void ensure('p')
    if (regionChanged) {
      setDouble(previous.region === null && tool.value !== 'cut')
      frame()
    } else if (sexChanged) refreshFrame()
  }

  function reset() {
    deselect()
    returnToDouble = false
    setTool(null)
    change(initialView(view.value.sex))
    setDouble(true)
    frame()
  }

  onBeforeUnmount(stop)

  return {
    status,
    progress,
    view,
    selected,
    hovered,
    double,
    turn,
    lookHeight,
    facing,
    canUndo: computed(() => undoSteps.value > 0),
    loaded,
    loading,
    systemThumbs,
    regionThumbs,
    start,
    stop,
    setInsets,
    refit,
    makeRoom,
    insertions,
    tool,
    cut,
    spread,
    nerves,
    changingSex,
    setSex,
    find: (query: string): Found =>
      index ? search(index, query, view.value.sex) : { hits: [], missing: null },
    unit: (key: string) => units?.find(key),
    /** What a key of a link or of the search stands for. */
    target: (key: string): Target | undefined => {
      const whole = organs?.wholes.get(key)
      if (whole) return { key, name: whole.name, whole, sex: whole.sex }
      const point = organs?.points.get(key)
      if (point) return { key, name: point.name, point, sex: point.unit.sex }
      const unit = units?.find(key)
      return unit && { key, name: unit.name, unit, sex: unit.sex }
    },
    /** The named spots of a structure. */
    pointsOf: (unit: Unit) => (organs?.pointsOf(unit.key) ?? []).filter((p) => p.at !== null),
    /** Where the chosen spot is on the screen. Null when what is chosen isn't one. */
    spot: (): Anchor | null => {
      const spot = spotOf(selected.value)
      return spot && (engine?.spot(spot) ?? null)
    },
    /** Everything there is to study: what is closed never comes up in a practice. */
    allUnits: () => [...(units?.byKey.values() ?? [])].filter((u) => !closed(u)),
    scene,
    enterStage,
    leaveStage,
    readyFor,
    setScene,
    nearest,
    extentOf,
    sameNerve: (unit: Unit) => (units ? sameNerve(units, unit) : []),
    /** Pieces to frame for what is selected now. */
    focusIds,
    hover,
    unhover,
    tap,
    open,
    choosePart,
    toggleInsertions,
    setTool,
    setCut,
    setSpread,
    toggleSeeThrough,
    setPalette,
    select,
    flyToSelected,
    selectCenter,
    close,
    toggleIsolated,
    look: lookFrom,
    looks: look,
    ghostSelected,
    hideSelected,
    showSelected,
    setSystem,
    onlySystem,
    setEverySystem,
    completeSystem,
    altered,
    setDepth,
    setRegion,
    undo,
    reset,
    /** The engine, for what follows the pointer or the frame. Null until it starts. */
    engine: () => engine,
    onFrame: (run: () => void) => {
      onDrawn = run
    },
  }
}

export type Atlas = ReturnType<typeof useAtlas>
