import { computed, onBeforeUnmount, reactive, ref, shallowRef } from 'vue'
import {
  anyOf,
  download,
  inflate,
  MissingFile,
  refused,
  type SystemGeometry,
} from '~/utils/anatomia/binary'
import {
  BACKGROUND_SYSTEMS,
  BODY,
  buildPieces,
  FIRST_SYSTEMS,
  REGIONS,
  regionInfo,
  systemInfo,
} from '~/utils/anatomia/catalog'
import { type Comeback, mayBring, readKey, systemsIn } from '~/utils/anatomia/comeback'
import { Decoder } from '~/utils/anatomia/decoder'
import type { AnatomyEngine, Anchor, Insets, Pose, Showing, Spot } from '~/utils/anatomia/engine'
import { MODEL_MANIFEST_URL, ORGANS_URL, STUDY_URL } from '~/utils/anatomia/model.generated'
import { currentKey } from '~/utils/anatomia/moved'
import {
  coreOf,
  type Neighbours,
  type NeighboursData,
  NOBODY_AROUND,
  neighboursIn,
  subjectKey,
} from '~/utils/anatomia/neighbours'
import { FEMALE_NEIGHBOURS_URL, NEIGHBOURS_URL } from '~/utils/anatomia/neighbours.generated'
import {
  asUnit,
  byName,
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
  distinctColors,
  nerveColors,
  type Palette,
  paletteColor,
  partsOffset,
  spreadOffset,
} from '~/utils/anatomia/tools'
import { openingTurn } from '~/utils/anatomia/turns'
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
  depthOf,
  type Focus,
  GHOST,
  HIDDEN,
  History,
  initialView,
  type Look,
  lookOf,
  paletteOf,
  pieceState,
  revealing,
  SOLID,
  seesThrough,
  showsIn,
  stateWithInsertions,
  VEIL,
  withCleanAside,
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
/** What they asked for and isn't here yet. */
export interface Pending {
  name: string
  key: string
  side: Side | null
  failed: boolean
  /** The files it is waiting for. */
  files: ModelSystem[]
  retry: () => void
}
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
/** A place they went on from, to come back to it just as it was. */
export interface Step {
  selection: Selection
  /** What they went on to is part of this one. If not, it is only related to it. */
  part: boolean
  view: AtlasView
  double: boolean
  returnToDouble: boolean
  tool: Tool | null
  cut: Cut
  spread: number
  cleared: boolean
  bare: boolean
  undoSteps: number
  pose: Pose | null
}
/** How they got to a structure: by itself, or from the card of another one. */
type Way = 'alone' | 'part' | 'related' | 'beside'
/** What the chosen thing is called: the spot, the portion or the structure. */
export const chosenTitle = ({ point, part, unit }: Selection) =>
  point?.name ?? unit.parts.find((p) => p.entry === part)?.name ?? unit.name

export type Facing = 'double' | 'anterior' | 'posterior' | 'lateral'

const TURNS = { anterior: 0, posterior: 180, lateral: 90 } as const
/** Mark of what the chosen part belongs to: enough for its veil to stand out from the body. */
const REST = 0.35
/** Below this share of itself showing, a piece counts as covered by others. */
const COVERED = 0.4
/** What a question needs to be fair: this many pixels of what it asks about, and this share of it. */
const CLEAR = { px: 600, share: 0.5 }
/** The first thing to be seen of the body. */
const BONES: SystemKey = 'h'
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
  if (!response.ok) throw refused(response.status, url)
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
  /** There are names to search, and something of the body to see. */
  const searchable = ref(false)
  const started = ref(false)
  /** Bytes in of each file, by its address. */
  const received = reactive(new Map<string, number>())
  const share = (files: ModelSystem[]) => {
    const total = files.reduce((sum, f) => sum + f.bytes, 0)
    const got = files.reduce((sum, f) => sum + Math.min(f.bytes, received.get(f.file) ?? 0), 0)
    return total ? got / total : 0
  }
  const firstFiles = shallowRef<ModelSystem[]>([])
  const progress = computed(() => share(firstFiles.value))
  const pending = shallowRef<Pending | null>(null)
  const pendingProgress = computed(() => share(pending.value?.files ?? []))
  /** The page is older than the model, and loading it again would bring the new one. */
  const outdated = ref(false)
  const missingFiles = new Set<string>()
  /** Of a page that has just been loaded again for that. */
  let last: Comeback | null = null
  /** A file that isn't there any more is not a connection that failed. */
  async function noting<T>(file: Promise<T>): Promise<T> {
    try {
      return await file
    } catch (error) {
      if (error instanceof MissingFile && !abort.signal.aborted && mayBring(last, error.address)) {
        missingFiles.add(error.address)
        outdated.value = true
      }
      throw error
    }
  }
  /** Say that something failed, and how to try again: of a new version there is another notice. */
  function complain(text: string, retry: () => unknown) {
    if (outdated.value) return
    toast.error(text, { action: { label: 'Reintentar', onClick: () => void retry() } })
  }
  const view = shallowRef<AtlasView>(initialView())
  const selected = shallowRef<Selection | null>(null)
  const hovered = shallowRef<Selection | null>(null)
  /** From the first one to the one before this. */
  const trail = shallowRef<Step[]>([])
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
  const decoder = new Decoder()
  let grid: ShapeGrid | null = null
  /** The proportions the shared systems have in the engine now. */
  let body: Sex = 'm'
  /** Those systems, as they were downloaded. */
  const shared = new Map<string, { system: ModelSystem; geometry: SystemGeometry }>()
  let requests = new Map<SystemKey, Promise<void>>()
  let abort = new AbortController()
  const history = new History<AtlasView>()
  /** What goes with what is isolated: null while it isn't known. */
  const nearby = shallowRef<Neighbours | null>(null)
  const nearbyFailed = ref(false)
  let neighbourRequests: Partial<Record<Sex, Promise<NeighboursData>>> = {}
  /** Colours of the parts of what is isolated, by piece. */
  let partColors = new Map<number, string>()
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
    engine?.setTrimmed(false)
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
    forget()
    if (!before) {
      setTool(null)
      deselect()
      trail.value = []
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
      ...(isPart() && { within: new Set(trail.value.at(-1)?.selection.ids) }),
    }
  /** The chosen one is a part of the one they came from, and not a spot on it. */
  const isPart = () => selected.value?.point === undefined && trail.value.at(-1)?.part === true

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
    const isolated = attached ? null : v.isolated
    const own = new Set(isolated)
    const palette = paletteOf(v)
    const inside = focus?.within !== undefined && !attached
    const around = nearby.value ?? NOBODY_AROUND
    engine.setTrimmed(isolated !== null)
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
            attached && focus
              ? stateWithInsertions(piece, focus)
              : pieceState(piece, v, focus, around),
          highlight: highlightIn(id),
          color:
            isolated && !own.has(id)
              ? null
              : palette === 'parts'
                ? (partColors.get(id) ?? null)
                : unit && study
                  ? paletteColor(palette, unit, piece.entry, study, nerves.value)
                  : null,
        }
      },
      {
        focus: isolated
          ? v.aside.around.length > 0
          : sel !== null && !attached && lookOf(v, sel.ids) === 'solid',
        // The baked shadows assume the whole body around each piece.
        occlusion:
          (cleared || bare) && !isolated
            ? 0.25
            : v.isolated || v.region || v.seeThrough || attached
              ? 0.55
              : 1,
        behind: isolated ? inside || v.aside.around.length > 0 : bare || inside,
      },
    )

    /** Alone on the sheet there is nothing to tell it from: it keeps its colours. */
    function highlightIn(id: number) {
      const chosen = focus?.ids.has(id) ?? false
      if (isolated && own.has(id)) {
        if (over.has(id)) return 0.5
        return chosen && inside && palette === 'natural' ? strength : 0.3
      }
      // The rest of what it is part of, over a body that is all transparent.
      if (!chosen && inside && focus?.within?.has(id)) return REST
      return chosen ? strength : over.has(id) ? 0.5 : 0
    }
  }
  /** Several at once keep some of their own colour, to tell them apart. So does what has a spot. */
  const highlightOf = ({ point, whole }: Selection) =>
    point || whole?.units.every(isExtra) ? 0.3 : whole ? 0.6 : 1

  function show(next: AtlasView) {
    const before = view.value
    view.value = next
    const several = selected.value?.whole && organs?.wholes.get(selected.value.unit.key)
    if (before.isolated !== next.isolated || before.sex !== next.sex) setAside()
    // The other body has its own pieces of it, or none.
    if (several && before.sex !== next.sex) selected.value = wholeSelection(several)
    const sel = selected.value
    const focus = focusOf(sel)
    if (focus && !pieces.some((p) => p && focus.ids.has(p.id) && within(p, next, focus))) {
      deselect()
      trail.value = []
    }
    repaint()
  }
  /** It would show, had they not taken that one away: its card stays, to bring it back. */
  const within = (piece: Piece, v: AtlasView, focus: Focus) =>
    pieceState(
      piece,
      v.hidden.length ? { ...v, hidden: [] } : v,
      focus,
      nearby.value ?? undefined,
    ) !== HIDDEN

  /* ---------- what is isolated ---------- */

  /** What can be told apart in it: its structures or, when it is only one, its portions. */
  const asideParts = computed(() => {
    const { isolated } = view.value
    if (!isolated) return []
    const list = new Map<string, { name: string; ids: number[]; system: SystemKey }>()
    const own = isolated.flatMap((id) => pieces[id] ?? [])
    const several = new Set(own.map((p) => units?.ofPiece(p.id)?.key)).size > 1
    for (const piece of own) {
      const unit = units?.ofPiece(piece.id)
      if (!unit) continue
      const key = several ? unit.key : piece.entry
      const part = list.get(key) ?? {
        name: several ? unit.name : piece.name,
        ids: [],
        system: unit.system,
      }
      part.ids.push(piece.id)
      list.set(key, part)
    }
    return byName([...list.values()])
  })
  const partLegend = computed(() => {
    const colors = distinctColors(asideParts.value.map((_, i) => String(i)))
    return asideParts.value.map(({ name, ids }, i) => ({
      name,
      ids,
      color: colors.get(String(i)) ?? '',
    }))
  })
  /** Why a tool has nothing to do with what is isolated. */
  const idle = computed<Partial<Record<Tool, string>>>(() => {
    const { isolated, aside } = view.value
    if (!isolated || asideParts.value.length > 1) return {}
    const why = `${aside.name} es una sola pieza en el modelo`
    return {
      spread: `${why}: no hay partes para separar.`,
      ...(asideParts.value[0]?.system !== 'm' && {
        colors: `${why}: no hay partes para distinguir.`,
      }),
    }
  })

  /** The tools work on what is isolated, from its own middle and as far as it goes. */
  function setAside() {
    const { isolated, aside } = view.value
    partColors = new Map(partLegend.value.flatMap((p) => p.ids.map((id) => [id, p.color] as const)))
    if (tool.value && idle.value[tool.value]) setTool(null)
    applyCut()
    void findNeighbours()
    if (!engine) return
    if (!isolated) return engine.arrange(null)
    const own = new Set(isolated)
    // Of a joint only one side is framed, and each comes apart on its own.
    const oneSided = aside.near.length < isolated.length
    const all = engine.boxAround(aside.near)
    const mirror = (b: Bounds): Bounds => ({
      min: [-b.max[0], b.min[1], b.min[2]],
      max: [-b.min[0], b.max[1], b.max[2]],
    })
    engine.arrange((id) => {
      const box = own.has(id) && engine?.boundsOf(id)
      if (!box || !all) return [0, 0, 0]
      return partsOffset(box, oneSided && pieces[id]?.side === 'l' ? mirror(all) : all)
    })
  }

  /** Measured on each body, and downloaded the first time something is isolated in it. */
  function loadNeighbours(sex: Sex): Promise<NeighboursData> {
    const address = sex === 'f' ? FEMALE_NEIGHBOURS_URL : NEIGHBOURS_URL
    const request =
      neighbourRequests[sex] ??
      noting(json<NeighboursData>(fileUrl(address), abort.signal)).catch((error) => {
        delete neighbourRequests[sex]
        throw error
      })
    neighbourRequests[sex] = request
    return request
  }

  /** What goes with what is isolated now. False when it couldn't be known. */
  async function findNeighbours(): Promise<boolean> {
    const { signal } = abort
    const { isolated, sex, aside } = view.value
    const now = () => view.value.isolated === isolated && view.value.sex === sex
    nearby.value = null
    absent.value = {}
    nearbyFailed.value = false
    if (!isolated) {
      engine?.trim([], NOBODY_AROUND)
      return true
    }
    try {
      const data = await loadNeighbours(sex)
      if (signal.aborted || !now()) return false
      const own = new Set(isolated)
      const open = [...neighboursIn(data, aside.key)].filter(([id]) => {
        const unit = units?.ofPiece(id)
        return unit && !own.has(id) && !closed(unit)
      })
      nearby.value = new Map(open)
      // It is said by its card, so whoever can't read the card doesn't get it from here either.
      const read = isolated.some((id) => {
        const unit = units?.ofPiece(id)
        return unit && (unit.card || unit.rows.length)
      })
      // Of its own systems there may be nothing else around, and what there is shows already.
      const shown = isolated.flatMap((id) => pieces[id]?.system ?? [])
      absent.value = {
        ...Object.fromEntries(shown.map((key) => [key, `Lo de ${aside.name} ya está a la vista`])),
        ...(read && data.absent[aside.key]),
      }
      const from = coreOf(
        aside.key,
        isolated.flatMap((id) => pieces[id] ?? []),
      )
      engine?.trim(from, nearby.value)
      repaint()
      return true
    } catch {
      if (!signal.aborted && now()) nearbyFailed.value = true
      return false
    }
  }
  /** How many structures of each system go with it. Null when nothing is, or isn't known yet. */
  const nearbyCount = computed(() => {
    if (!view.value.isolated || !nearby.value) return null
    const found = new Map<SystemKey, Set<string>>()
    for (const id of nearby.value.keys()) {
      const piece = pieces[id]
      const unit = units?.ofPiece(id)
      if (piece && unit)
        found.set(piece.system, (found.get(piece.system) ?? new Set()).add(unit.key))
    }
    return Object.fromEntries(SYSTEM_KEYS.map((key) => [key, found.get(key)?.size ?? 0])) as Record<
      SystemKey,
      number
    >
  })
  /** Why there is nothing of a system: what its card names isn't in the model. */
  const absent = shallowRef<Partial<Record<SystemKey, string>>>({})
  /** A system can be added when something of it goes with what is isolated. */
  const hasNearby = (key: SystemKey) => !view.value.isolated || Boolean(nearbyCount.value?.[key])

  /** What they are looking at isn't it, but something that goes with it. */
  const isAround = () => {
    const { isolated } = view.value
    return isolated !== null && !selected.value?.ids.some((id) => isolated.includes(id))
  }
  /** What to frame of it: the part they are looking at, or all of it. */
  const asideIds = () => (selected.value && !isAround() ? focusIds() : view.value.aside.near)
  function flyToAside(degrees: number | undefined = heading()) {
    const { turn: at, rise } = tool.value === 'cut' ? cutView() : { turn: degrees, rise: undefined }
    engine?.flyToPieces(asideIds(), at, rise)
  }

  /** Out of the isolation, with the same card open. */
  function wholeBody() {
    if (!view.value.isolated) return
    if (tool.value === 'spread' || tool.value === 'colors') setTool(null)
    change(withIsolated(view.value, null))
    if (selected.value) flyToSelected()
    else frame()
  }

  function change(next: AtlasView) {
    history.push(view.value)
    undoSteps.value = history.size
    show(next)
  }

  /** Pictures for the panels, taken from the model itself. */
  function takeThumbnails(systems: SystemKey[], regions: RegionKey[]) {
    if (!engine) return
    engine.setTrimmed(false)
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

  /** How many of the files they asked for are on their way. */
  let asked = 0
  let allIn: () => void = () => {}
  let bonesIn: () => void = () => {}
  /** What is coming by itself, to stop it if they ask for something else. */
  let aside: { file: string; bytes: number; stop: AbortController } | null = null

  /**
   * Fetch a file of the model. What they ask for goes first: what was coming by itself steps
   * aside, unless most of it is here, and starts again afterwards.
   */
  async function fetchModel(file: ModelSystem, byItself?: AbortController) {
    if (byItself) aside = { file: file.file, bytes: file.bytes, stop: byItself }
    else {
      asked++
      if (aside && aside.file !== file.file && (received.get(aside.file) ?? 0) < aside.bytes / 2)
        aside.stop.abort()
    }
    const signal = byItself ? anyOf(abort.signal, byItself.signal) : abort.signal
    received.set(file.file, 0)
    try {
      const bytes = await noting(
        download(
          fileUrl(file.file),
          signal,
          (count) => received.set(file.file, (received.get(file.file) ?? 0) + count),
          byItself ? 'low' : 'high',
        ),
      )
      if (file === manifest?.systems[BONES]) bonesIn()
      return await decoder.run(bytes)
    } finally {
      if (byItself) aside = null
      else if (--asked === 0) allIn()
    }
  }

  /** What gives the shared systems the proportions of the female body. */
  function loadShaper(): Promise<Shaper> {
    const { signal } = abort
    shaperRequest ??= (async () => {
      const file = manifest?.femaleShape
      if (!file) throw new Error('anatomy model: no manifest')
      const { from, step, size, scale } = file
      const bytes = await inflate(await noting(download(fileUrl(file.file), signal)))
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

  function load(key: SystemKey, byItself?: AbortController): Promise<void> {
    const running = requests.get(key)
    if (running) {
      // They want what was coming by itself: now nothing stops it.
      if (!byItself && aside?.file === manifest?.systems[key].file) aside = null
      return running
    }
    const { signal } = abort
    const request = (async () => {
      const system = manifest?.systems[key]
      if (!system) throw new Error('anatomy model: no manifest')
      loading.add(key)
      const geometry = await fetchModel(system, byItself)
      // The bones go first: what is around them, floating alone, looks broken.
      if (key !== BONES && FIRST_SYSTEMS.includes(key)) await requests.get(BONES)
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
      started.value = true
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
      if (!signal.aborted && !told(manifest?.systems[key])) {
        complain(`No pudimos cargar: ${systemInfo[key].name}`, () => ensureSystem(key))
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
      const geometry = await fetchModel(file)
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
        if (!told(manifest?.female)) {
          complain('No pudimos cargar el modelo de mujer', () => setSex('f'))
        }
      }
      return false
    }
  }

  /** The card of what they asked for says that it failed: not twice. */
  const told = (file: ModelSystem | undefined) =>
    pending.value?.files.some((f) => f.file === file?.file) ?? false

  /** What lies inside others, fetched the first time one of them is opened. */
  async function ensureExtra(): Promise<boolean> {
    const { signal } = abort
    extraRequest ??= (async () => {
      const file = manifest?.extra
      if (!file) throw new Error('anatomy model: no manifest')
      const geometry = await fetchModel(file)
      const spread = (entry: ModelEntry, bounds: Bounds) =>
        spreadOffset(file.entries.find((e) => e === entry)?.system ?? 'o', entry.depth, bounds)
      await addShared(file, geometry, { spread }, signal)
      repaint()
    })()
    try {
      await extraRequest
      return !signal.aborted
    } catch {
      if (!signal.aborted) extraRequest = null
      return false
    }
  }

  async function ensureFemaleSkin(): Promise<boolean> {
    const { signal } = abort
    skinRequest ??= (async () => {
      const file = manifest?.femaleSkin
      if (!file) throw new Error('anatomy model: no manifest')
      loading.add('p')
      const geometry = await fetchModel(file)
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
        if (!told(manifest?.femaleSkin)) {
          complain('No pudimos cargar la piel de mujer', () => ensureFemaleSkin())
        }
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
  async function prepare(sex: Sex, still = () => true): Promise<boolean> {
    const { signal } = abort
    changingSex.value = true
    try {
      // With the skin on, wait for its own: the other one must never show meanwhile.
      const parts = await Promise.all([
        sex === 'm' || ensureFemale(),
        !view.value.systems.p || ensure('p', sex),
        sex === 'm' || loadShaper().then(() => true),
      ])
      if (!parts.every(Boolean) || !still()) return false
      await reshapeTo(sex)
      return !signal.aborted
    } catch {
      if (!signal.aborted && still() && !pending.value) {
        complain('No pudimos cargar el cuerpo de mujer', () => setSex(sex))
      }
      return false
    } finally {
      changingSex.value = false
    }
  }

  /** Same layers, side and structure, in the other body. */
  async function setSex(sex: Sex, still?: () => boolean): Promise<boolean> {
    if (sex === view.value.sex) return true
    if (!(await prepare(sex, still))) return false
    // They may have turned the skin on meanwhile, and that brought the other body's.
    if (view.value.systems.p && !(await ensure('p', sex))) return false
    const { isolated } = view.value
    const stays = isolated?.every((id) => !pieces[id]?.sex) ? isolated : null
    const skin = selected.value?.unit.system === 'p' ? selected.value : null
    const { aside } = view.value
    change({ ...withSex(view.value, sex), isolated: stays, aside })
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
      else engine?.flyToPieces(focusIds(), heading())
      return
    }
    frame({ degrees: double.value || tool.value === 'cut' ? undefined : heading() })
  }

  async function start(canvas: HTMLCanvasElement) {
    stop()
    outdated.value = false
    missingFiles.clear()
    abort = new AbortController()
    const { signal } = abort
    status.value = 'loading'
    if (!supported()) {
      status.value = 'unsupported'
      return
    }
    try {
      decoder.prepare()
      const [{ AnatomyEngine }, data, cards, names] = await Promise.all([
        import('~/utils/anatomia/engine'),
        noting(json<ModelManifest>(fileUrl(MODEL_MANIFEST_URL), signal)),
        noting(json<StudyData>(fileUrl(STUDY_URL), signal)),
        noting(json<OrgansData>(fileUrl(ORGANS_URL), signal)),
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

      frame({ instant: true })
      firstFiles.value = FIRST_SYSTEMS.map((key) => data.systems[key])
      searchable.value = true
      // The bones have the connection to themselves, so there is something to see sooner.
      const bones = new Promise<void>((done) => {
        bonesIn = done
      })
      await Promise.all([
        load(BONES),
        bones.then(() => Promise.all(FIRST_SYSTEMS.map((key) => load(key)))),
      ])
      if (signal.aborted) return
      takeThumbnails(
        FIRST_SYSTEMS,
        REGIONS.map((r) => r.key),
      )
      if (!moved && !selected.value) frame({ instant: true })
      status.value = 'ready'
    } catch {
      if (signal.aborted) return
      stop()
      status.value = 'error'
      // Signed in somewhere else meanwhile? Then the page has something better to say.
      void session.refresh()
      return
    }
    await loadRest()
  }

  /** The rest comes by itself, one at a time, while they look at what is there. */
  async function loadRest() {
    if (resting) return
    resting = true
    try {
      await loadEach()
    } finally {
      resting = false
    }
  }
  let resting = false
  async function loadEach() {
    const { signal } = abort
    for (const key of BACKGROUND_SYSTEMS) {
      while (!loaded.has(key)) {
        if (asked) {
          await new Promise<void>((done) => {
            allIn = done
          })
        }
        if (signal.aborted) return
        const stop = new AbortController()
        try {
          await load(key, stop)
          if (signal.aborted) return
          if (!systemThumbs[key]) takeThumbnails([key], [])
        } catch {
          if (signal.aborted) return
          if (stop.signal.aborted) continue
          // The connection is gone: one notice, not one for each thing that is left.
          if (!pending.value) {
            complain('No pudimos terminar de cargar el atlas', () => loadRest())
          }
          return
        }
      }
    }
    decoder.rest()
  }

  function stop() {
    abort.abort()
    allIn()
    received.clear()
    firstFiles.value = []
    searchable.value = false
    started.value = false
    pending.value = null
    decoder.dispose()
    engine?.dispose()
    engine = null
    requests = new Map()
    loaded.clear()
    loading.clear()
    selected.value = null
    trail.value = []
    hovered.value = null
    insertions.value = 'off'
    insertionsRequest = null
    femaleRequest = null
    skinRequest = null
    extraRequest = null
    void shaperRequest?.then((shaper) => shaper.dispose()).catch(() => {})
    shaperRequest = null
    neighbourRequests = {}
    nearby.value = null
    nearbyFailed.value = false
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

  /** From where they look, or will when the camera gets there: asked halfway, it isn't lost. */
  const heading = () => engine?.heading() ?? 0

  const cutView = () => cutTurn(cut.value.axis, cut.value.flipped)

  /** Fit the region on screen, or the whole body. A cut chooses its own angle. */
  function frame({ degrees, instant = false }: { degrees?: number; instant?: boolean } = {}) {
    moved = false
    if (view.value.isolated && !scene.value) return flyToAside(degrees)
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
      frame({ degrees: view.value.isolated ? 0 : undefined })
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
      frame({ degrees: double.value || tool.value === 'cut' ? undefined : heading(), instant })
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
    const focus = focusOf(selected.value)
    const veils = new Set(
      pieces
        .filter((p) => {
          const state = p && pieceState(p, view.value, focus, nearby.value ?? undefined)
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

  /**
   * A tap or click on the model. On empty space it closes the card, unless something is
   * isolated: then nearly all of it is empty, and they would lose it by accident.
   */
  function tap(x: number, y: number, travel: boolean) {
    if (scene.value) return tapScene(engine?.pick(x, y) ?? null)
    const id = engine?.pick(x, y) ?? pickSheer(x, y)
    if (id === null) return view.value.isolated ? undefined : close()
    forget()
    touch(pieces[id], travel)
  }

  /** Something on the model, which may be a part of what they are looking at. */
  function touch(piece: Piece | undefined, travel = false) {
    const next = piece && selectionOf(piece)
    if (!piece || !next) return
    const now = selected.value
    const parent = trail.value.at(-1)
    const has = (sel: Selection | undefined) =>
      sel?.whole?.units.some((u) => u.key === next.unit.key) ?? false
    if (now?.part && now.unit === next.unit) {
      return select(selection(next.unit, next.side, piece.entry), { travel, way: 'beside' })
    }
    if (now && has(now)) return select(next, { travel, way: 'part' })
    // Something that goes with what is isolated: from one to another, the way back is to that.
    const { isolated } = view.value
    if (now && isolated) {
      if (isAround()) return select(next, { travel, way: 'beside' })
      if (!next.ids.some((id) => isolated.includes(id)))
        return select(next, { travel, way: 'related' })
    }
    select(next, { travel, way: parent?.part && has(parent.selection) ? 'beside' : 'alone' })
  }

  function tapScene(id: number | null) {
    const piece = id === null ? undefined : pieces[id]
    const next = piece && selectionOf(piece)
    if (next) onSceneTap(next)
  }

  function stepFrom(sel: Selection, part: boolean): Step {
    return {
      selection: sel,
      part,
      view: view.value,
      double: double.value,
      returnToDouble,
      tool: tool.value,
      cut: cut.value,
      spread: spread.value,
      cleared,
      bare,
      undoSteps: history.size,
      pose: engine?.pose() ?? null,
    }
  }

  /** Back to where they went on from, with everything as it was there. */
  async function goBack(level = trail.value.length - 1) {
    const step = trail.value[level]
    if (!step) return
    forget()
    trail.value = trail.value.slice(0, level)
    history.cut(step.undoSteps)
    undoSteps.value = history.size
    insertions.value = 'off'
    hovered.value = null
    if (step.view.sex !== view.value.sex) {
      const { point, unit, side } = step.selection
      await open(point?.key ?? unit.key, side, 'beside')
      return
    }
    selected.value = step.selection
    tool.value = step.tool
    cut.value = step.cut
    spread.value = step.spread
    show(step.view)
    setAside()
    engine?.setSpread(step.tool === 'spread' ? step.spread / 100 : 0, { glide: true })
    cleared = step.cleared
    bare = step.bare
    returnToDouble = step.returnToDouble
    setDouble(step.double)
    repaint()
    if (step.pose) engine?.goBack(step.pose)
  }

  /** Taking a part to be a part keeps its way back. Anything else starts again. */
  function follow(way: Way, from: Step | null) {
    if (way === 'beside') return
    trail.value = from && way !== 'alone' ? [...trail.value, from] : []
  }

  function select(
    next: Selection,
    {
      travel = false,
      way = 'alone',
      from = null,
    }: { travel?: boolean; way?: Way; from?: Step | null } = {},
  ) {
    follow(way, from ?? (selected.value && stepFrom(selected.value, way === 'part')))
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
    // A vessel can go from the head to the foot: what is isolated stays in the picture.
    if (isAround()) return flyToAside()
    const turn = selected.value?.whole && jointTurn(selected.value.unit.key)
    const inside =
      turn !== undefined ||
      isPart() ||
      (selected.value?.ids.every((id) => pieces[id]?.extra) ?? false)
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
    // Always from the same side, on any screen and whatever else is on show.
    const opening = selected.value && openingTurn(selected.value.unit, selected.value.side)
    const seen = () =>
      spot
        ? (engine?.flyToSpot(spot) ?? true)
        : (engine?.flyToPieces(
            focusIds(),
            opening ?? undefined,
            opening === null ? undefined : 0.12,
            {
              ownSide: bare,
              measured: true,
            },
          ) ?? 1) >= COVERED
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
    if (id === null) return
    forget()
    touch(pieces[id])
  }

  /** Open a structure by its key, from search, a link or another card: `way` says which. */
  async function open(
    asked: string,
    side: Side | null = null,
    way: Way = 'alone',
  ): Promise<boolean> {
    const key = currentKey(asked)
    const whole = organs?.wholes.get(key)
    const from = selected.value && stepFrom(selected.value, way === 'part')
    const again = () => void open(asked, side, way)
    if (whole) return openWhole(whole, way, from, again)
    const point = organs?.points.get(key)
    const unit = point?.unit ?? units?.byKey.get(skinTwin(key, view.value.sex)) ?? units?.find(key)
    if (!unit || (point && !point.at)) return false
    if (!(await bring({ key, side, name: point?.name ?? unit.name }, [unit], unit.sex, again)))
      return false
    const has = (s: Side) => unit.pieces.some((p) => p.side === s)
    // The two kidneys aren't alike: a spot of the right one is only there.
    const only = point && point.side !== 'pair' ? point.side : null
    const usual = has('r') ? 'r' : has('l') ? 'l' : ''
    const on: Side = only ?? (side && has(side) ? side : usual)
    goTo({ ...selection(unit, on), ...(point && { point }) }, way, from)
    return true
  }

  async function openWhole(
    whole: Whole,
    way: Way,
    from: Step | null,
    again: () => void,
  ): Promise<boolean> {
    const sex = whole.sex ?? view.value.sex
    const list = whole.units.filter((u) => inSex(u, sex) && !closed(u))
    if (!(await bring({ key: whole.key, side: null, name: whole.name }, list, whole.sex, again)))
      return false
    const next = wholeSelection(whole)
    if (next) goTo(next, way, from)
    return next !== null
  }

  /** Changes each time they choose something: only the last one opens. */
  let choice = 0
  /** They went on to something else, or don't want to wait for it any more. */
  function forget() {
    choice++
    pending.value = null
  }

  /**
   * Download what these need, and say so meanwhile. Something of the other body brings all of
   * that body with it. False if it failed, or if they chose something else before it was here.
   */
  async function bring(
    what: Pick<Pending, 'key' | 'side' | 'name'>,
    list: Unit[],
    sex: Sex | null,
    retry: () => void,
  ): Promise<boolean> {
    forget()
    const mine = choice
    const still = () => mine === choice
    const systems = new Set(list.filter((u) => !isExtra(u)).map((u) => u.system))
    const inside = list.some(isExtra)
    const files = missing(systems, inside, sex ?? view.value.sex)
    if (files.length) pending.value = { ...what, failed: false, files, retry }
    const ready = await Promise.all([
      ...[...systems].map((key) => ensure(key, sex ?? undefined)),
      ...(inside ? [ensureExtra()] : []),
    ])
    if (!still()) return false
    const here = ready.every(Boolean) && (!sex || (await setSex(sex, still)))
    if (!still()) return false
    if (here) {
      pending.value = null
      // The connection is back: what it had cut goes on too.
      if (status.value === 'ready') void loadRest()
    } else if (pending.value) pending.value = { ...pending.value, failed: true }
    return here
  }

  /** The files that aren't here yet. */
  function missing(systems: Set<SystemKey>, inside: boolean, sex: Sex): ModelSystem[] {
    if (!manifest) return []
    const { extra, female, femaleSkin, systems: all } = manifest
    const own = sex === 'f'
    const files = [...systems]
      .filter((key) => !(own && key === 'p') && !loaded.has(key))
      .map((key) => all[key])
    if (inside) files.push(extra)
    if (own && sex !== view.value.sex) files.push(female)
    if (own && (systems.has('p') || view.value.systems.p)) files.push(femaleSkin)
    return files.filter((f) => !engine?.holds(f.file))
  }

  /** Undo whatever keeps it from showing, and go there. */
  function goTo(next: Selection, way: Way, from: Step | null) {
    const now = view.value
    const { isolated, aside } = now
    // A part can be more than what the whole takes of it, and it is still a part.
    const wider = isolated && (way === 'part' || way === 'beside') && isPartOf(isolated, from)
    const open = wider ? { ...now, isolated: [...new Set([...isolated, ...next.ids])], aside } : now
    const known = open.isolated?.length === isolated?.length ? now : open
    const revealed = revealing(
      known,
      next.unit.pieces.filter((p) => next.ids.includes(p.id)),
    )
    if (revealed !== now) {
      deselect()
      change(revealed)
    }
    select(next, { travel: true, way, from })
  }
  /** The card they are on is of what is isolated. */
  const isPartOf = (isolated: number[], from: Step | null) =>
    from?.selection.ids.some((id) => isolated.includes(id)) ?? false

  /** One of the portions of a structure, or all of it again. */
  function choosePart(part: string | null) {
    const sel = selected.value
    if (!sel || part === sel.part) return
    forget()
    const next = selection(sel.unit, sel.side, part)
    select(next, { travel: true, way: part === null ? 'alone' : sel.part ? 'beside' : 'part' })
  }

  function deselect() {
    selected.value = null
    insertions.value = 'off'
    cleared = false
    bare = false
  }

  /** Close the card: isolation ends with it, and the double view comes back. */
  function close() {
    forget()
    if (!selected.value) return
    deselect()
    trail.value = []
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
    if (!alone.value) {
      const name = sel.point ? sel.unit.name : chosenTitle(sel)
      const { unit, side, part, whole } = sel
      const key = whole ? unit.key : subjectKey(unit.key, side, part)
      change(withIsolated(view.value, sel.ids, { name, key, near: focusIds() }))
      if (!sel.point) flyToAside()
      return
    }
    // A part of something that was isolated goes back in with the rest of it.
    const around = trail.value
      .map((s) => s.view)
      .findLast((v) => v.isolated && v.isolated.length > sel.ids.length)
    if (!around) return wholeBody()
    change({ ...view.value, isolated: around.isolated, aside: around.aside })
    flyToSelected()
  }
  /** What is isolated is just what the card is about. */
  const alone = computed(() => {
    const { isolated } = view.value
    const ids = selected.value?.ids ?? []
    return isolated?.length === ids.length && ids.every((id) => isolated.includes(id))
  })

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
      const geometry = await fetchModel(file)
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
      complain('No pudimos cargar las inserciones', () => toggleInsertions())
      return
    }
    // They may have moved on to something else while it loaded.
    if (signal.aborted || insertions.value !== 'loading' || selected.value?.unit !== sel.unit)
      return
    // The patches sit on bones in their place, so the pieces come back together.
    if (tool.value === 'spread') setTool(null)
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
    if (next === before || (next && idle.value[next])) return
    tool.value = next
    applyCut()
    engine?.setSpread(next === 'spread' ? spread.value / 100 : 0, { glide: true })
    if (next === 'spread' && insertions.value !== 'off') void toggleInsertions()
    // There is nothing to choose with only one: straight to telling its parts apart.
    if (next === 'colors' && view.value.isolated && paletteOf(view.value) === 'natural')
      if (asideParts.value.length > 1) setPalette('parts')
    if (view.value.isolated && (next === 'cut' || next === 'spread' || before === 'spread')) {
      if (next === 'cut') flyToCut()
      else flyToAside()
      return
    }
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

  const cutBox = () =>
    view.value.isolated ? (engine?.boxAround(view.value.aside.near) ?? null) : null
  function applyCut() {
    engine?.setCut(
      tool.value === 'cut'
        ? cutPlane(cut.value.axis, cut.value.advance, cut.value.flipped, cutBox())
        : null,
    )
  }
  /** Look at the section, near the chosen structure when there is one. */
  function flyToCut() {
    if (!selected.value && !view.value.isolated) return frame()
    if (double.value) {
      returnToDouble = true
      setDouble(false)
    }
    const { turn: degrees, rise } = cutView()
    engine?.flyToPieces(asideIds(), degrees, rise)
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
    if (view.value.isolated) flyToAside()
    else refit({ instant: false })
  }
  const toggleSeeThrough = () => change(withSeeThrough(view.value, !seesThrough(view.value)))
  const setPalette = (palette: Palette) => {
    if (palette !== paletteOf(view.value)) change(withPalette(view.value, palette))
  }

  /* ---------- what shows ---------- */

  async function setSystem(key: SystemKey, on: boolean) {
    if (on && !(await ensure(key))) return
    // They may have switched bodies while the skin loaded.
    if (on && key === 'p' && !(await ensure('p'))) return
    if (on && !hasNearby(key)) return
    change(withSystem(view.value, key, on))
  }

  /** All of them in one step, so one undo takes it back. What fails to load stays off. */
  async function setEverySystem(all: SystemKey[], on: boolean) {
    const keys = all.filter((key) => !on || hasNearby(key))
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
    if (!(await ensure(key)) || !hasNearby(key)) return
    change(withOnlySystem(view.value, key))
  }

  const setDepth = (depth: number) => {
    if (depth !== depthOf(view.value)) change(withDepth(view.value, depth))
  }

  function setRegion(region: RegionKey | null) {
    forget()
    deselect()
    trail.value = []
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
    const asideChanged = previous.isolated !== view.value.isolated
    if (sexChanged && !(await prepare(previous.sex))) return
    show(previous)
    if (sexChanged) refreshThumbnails()
    if (previous.systems.p) void ensure('p')
    if (regionChanged) {
      setDouble(previous.region === null && tool.value !== 'cut')
      frame()
    } else if (sexChanged) refreshFrame()
    else if (asideChanged && selected.value) flyToSelected()
    else if (asideChanged) frame()
  }

  /** All as it was at first. What is isolated stays so: it goes back to how it was isolated. */
  function reset() {
    forget()
    if (view.value.isolated) {
      setTool(null)
      change(withCleanAside(view.value))
      flyToSelected()
      return
    }
    deselect()
    trail.value = []
    returnToDouble = false
    setTool(null)
    change(initialView(view.value.sex))
    setDouble(true)
    frame()
  }

  /* ---------- a new version of the atlas ---------- */

  const nameOf = (id: number) => {
    const piece = pieces[id]
    return piece ? [`${piece.system}-${piece.entry}.${piece.side}`] : []
  }
  /** What there is to come back to, by name. */
  function comeback(): Comeback {
    const { hidden, ghosted, isolated, aside, ...rest } = view.value
    const sel = selected.value
    const wait = pending.value
    const pose = engine?.pose()
    return {
      at: Date.now(),
      missing: [...missingFiles],
      view: rest,
      hidden: hidden.flatMap(nameOf),
      ghosted: ghosted.flatMap(nameOf),
      aside: isolated && {
        key: aside.key,
        around: aside.around,
        depth: aside.depth,
        seeThrough: aside.seeThrough,
        palette: aside.palette,
      },
      card: wait
        ? { key: wait.key, side: wait.side, part: null }
        : sel && { key: sel.point?.key ?? sel.unit.key, side: sel.side, part: sel.part },
      double: double.value,
      tool: tool.value,
      cut: cut.value,
      spread: spread.value,
      pose: pose
        ? {
            target: pose.target.toArray(),
            offset: pose.offset.toArray(),
            ...pose.framed,
            far: pose.far,
          }
        : null,
    }
  }
  /** The page was loaded again: this is what was tried. */
  const tried = (state: Comeback) => {
    last = state
  }

  /** Everything as it was. What this version doesn't have any more is left out. */
  async function comeBack(state: Comeback) {
    const { signal } = abort
    const { card, aside, view: was } = state
    if (was.sex !== view.value.sex) await setSex(was.sex)
    if (was.systems.p) await ensure('p')
    if (signal.aborted) return
    const [gone, faint] = [new Set(state.hidden), new Set(state.ghosted)]
    const named = (names: Set<string>) =>
      pieces.flatMap((p) => (p && nameOf(p.id).some((name) => names.has(name)) ? [p.id] : []))
    const { sex } = view.value
    show({
      ...initialView(sex),
      ...was,
      sex,
      systems: systemsIn(was.systems, initialView(sex).systems),
      hidden: named(gone),
      ghosted: named(faint),
    })
    const from = aside && readKey(aside.key)
    if (from && aside && (await open(from.key, from.side))) {
      if (from.part) choosePart(from.part)
      toggleIsolated()
      await findNeighbours()
      const able = await Promise.all(aside.around.map((key) => ensure(key)))
      if (signal.aborted) return
      show({
        ...view.value,
        aside: { ...view.value.aside, ...aside, around: aside.around.filter((_, i) => able[i]) },
      })
    }
    if (card && !(from && from.key === card.key && from.part === card.part)) {
      const inside = trailHas(card.key)
      if (
        (await open(card.key, card.side, inside ? 'part' : from ? 'related' : 'alone')) &&
        card.part
      )
        choosePart(card.part)
    }
    if (signal.aborted) return
    cut.value = state.cut
    spread.value = state.spread
    if (state.tool) setTool(state.tool)
    if (!selected.value) setDouble(state.double)
    const { pose } = state
    if (pose && engine) {
      const now = engine.pose()
      now.target.fromArray(pose.target)
      now.offset.fromArray(pose.offset)
      engine.goBack({ ...now, framed: { height: pose.height, width: pose.width }, far: pose.far })
    }
    history.cut(0)
    undoSteps.value = 0
  }
  /** A structure or a spot of what the open card is about. */
  function trailHas(key: string) {
    const sel = selected.value
    if (!sel) return false
    const point = organs?.points.get(key)
    return (
      sel.whole?.units.some((u) => u.key === (point?.unit.key ?? key)) || point?.unit === sel.unit
    )
  }

  onBeforeUnmount(stop)

  return {
    status,
    progress,
    searchable,
    started,
    pending,
    pendingProgress,
    outdated,
    comeback,
    comeBack,
    tried,
    forget,
    view,
    selected,
    hovered,
    double,
    turn,
    lookHeight,
    facing,
    trail,
    goBack,
    alone,
    wholeBody,
    idle,
    nearbyCount,
    nearbyFailed,
    absent,
    findNeighbours,
    partLegend,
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
    systemOf: (id: number) => pieces[id]?.system,
    /** What a key of a link or of the search stands for. */
    target: (key: string): Target | undefined => {
      const whole = organs?.wholes.get(key)
      if (whole) return { key, name: whole.name, whole, sex: whole.sex }
      const point = organs?.points.get(key)
      if (point) return { key, name: point.name, point, sex: point.unit.sex }
      const unit = units?.find(key)
      return unit && { key, name: unit.name, unit, sex: unit.sex }
    },
    /** The ones next to what is chosen, in the same order the card before lists them. */
    beside: computed(() => {
      const parent = trail.value.at(-1)
      const now = selected.value
      if (!parent?.part || !now) return []
      const { unit, whole } = parent.selection
      if (now.point) return (organs?.pointsOf(unit.key) ?? []).filter((p) => p.at !== null)
      if (now.part) return unit.parts.map(({ entry, name }) => ({ key: entry, name }))
      return byName(whole?.units ?? [])
    }),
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
