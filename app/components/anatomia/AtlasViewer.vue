<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MomentoPegado from '~/components/MomentoPegado.vue'
import { chosenTitle, type Tool, useAtlas } from '~/composables/useAtlas'
import { useAtlasRoom } from '~/composables/useAtlasRoom'
import { useNotebook } from '~/composables/useNotebook'
import { REGIONS, regionInfo, SYSTEMS, systemInfo } from '~/utils/anatomia/catalog'
import { type Comeback, keepComeback, takeComeback } from '~/utils/anatomia/comeback'
import type { Anchor, Insets } from '~/utils/anatomia/engine'
import {
  FEATURE_KEYS,
  FEATURES,
  type FeatureKey,
  featureLock,
  type Lock,
  regionLock,
  structureLock,
  systemLock,
} from '~/utils/anatomia/parts'
import { isUpright, PARTS, type Part } from '~/utils/anatomia/room'
import type { Target } from '~/utils/anatomia/search'
import { readSex, rememberSex, withSexParam } from '~/utils/anatomia/sex'
import { fromHash, inSex, toHash, type Unit } from '~/utils/anatomia/study'
import type { RegionKey, Sex, Side, SystemKey } from '~/utils/anatomia/types'
import { paletteOf, seesThrough } from '~/utils/anatomia/view'
import LockIcon from './LockIcon.vue'
import LockNotice from './LockNotice.vue'
import MomentNotice from './MomentNotice.vue'
import MoveControls from './MoveControls.vue'
import OutdatedNotice from './OutdatedNotice.vue'
import PendingCard from './PendingCard.vue'
import RegionsPanel from './RegionsPanel.vue'
import SearchBox from './SearchBox.vue'
import SexSwitch from './SexSwitch.vue'
import StructureCard from './StructureCard.vue'
import SystemsPanel from './SystemsPanel.vue'
import ToolPanel from './ToolPanel.vue'
import ViewTools from './ViewTools.vue'

type Sheet = 'systems' | 'regions' | 'tools'
/** What the right panel is for while there is no structure chosen. */
type Tab = 'regions'

const parts = useAtlasParts()
const lockOf = (unit: Unit): Lock | null => parts.value && structureLock(parts.value, unit)
/** Several at once are closed when all of them are: with some open, those show. */
function targetLock({ unit, whole, point, sex }: Target): Lock | null {
  if (!whole) return lockOf((unit ?? point?.unit) as Unit)
  const found = whole.units.filter((u) => inSex(u, sex ?? view.value.sex)).map(lockOf)
  return found.every(Boolean) ? (found[0] ?? null) : null
}
/** Tools and extras that aren't open. */
const locks = computed(() => {
  const found: Partial<Record<FeatureKey, Lock>> = {}
  for (const key of FEATURE_KEYS) {
    const lock = parts.value && featureLock(parts.value, key)
    if (lock) found[key] = lock
  }
  return found
})
const atlas = useAtlas({
  closed: (unit) => lockOf(unit) !== null,
  noHead: () => parts.value !== null && regionLock(parts.value, 'c') !== null,
  fileUrl: (address) => atlasFileUrl(parts.value, address),
  noDouble: () => !!locks.value.double,
})
const { notebook, setNote, toggleSaved } = useNotebook()
const { confirm } = useConfirm()
const toast = useToast()
const {
  status,
  progress,
  searchable,
  started,
  pending,
  pendingProgress,
  outdated,
  view,
  selected,
  trail,
  hovered,
  double,
  turn,
  facing,
  lookHeight,
  insertions,
  tool,
  cut,
  spread,
  nerves,
} = atlas

const root = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const left = ref<HTMLElement>()
const right = ref<HTMLElement>()
const bottom = ref<HTMLElement>()
const tag = ref<HTMLElement>()

/** On phones the panels are sheets, one at a time. On desktop they are always there. */
const sheet = ref<Sheet | null>(null)
const compact = ref(false)
let compactQuery: MediaQueryList | undefined

const tab = ref<Tab>('regions')
const practising = computed(() => false)

/* ---------- putting things away to see the body bigger ---------- */

const {
  isClosed,
  setClosed,
  area,
  size: barSize,
  place: barPlace,
  at: barAt,
  news: barNews,
  dragging,
  grip,
} = useAtlasRoom(() => void settle())
/** The question is put away for a moment, not for good: the next one has to be read. */
const questionAway = ref(false)
const isAway = (part: Part) =>
  part === 'panel' && practising.value ? questionAway.value : isClosed(part)
/** The sheet that is up. */
const raised = computed(() => (practising.value && questionAway.value ? null : sheet.value))
/** What there is to put away now: on a phone the panels are sheets already. */
const present = computed<readonly Part[]>(() =>
  practising.value ? ['panel', 'move'] : compact.value ? ['search', 'move', 'dock'] : PARTS,
)
const allAway = computed(() => present.value.every(isAway))

async function putAway(parts: readonly Part[], away: boolean) {
  if (practising.value && parts.includes('panel')) {
    questionAway.value = away
    parts = parts.filter((p) => p !== 'panel')
  }
  setClosed(parts, away)
  if (away && compact.value && parts.includes('panel')) sheet.value = null
  await settle()
}
/** What was pressed is gone, so the focus goes to what took its place. */
async function toggle(part: Part) {
  await putAway([part], !isAway(part))
  root.value?.querySelector<HTMLElement>(`[data-part="${part}"]`)?.focus({ preventScroll: true })
}
async function toggleAll() {
  // On a phone the cards stop coming up by themselves too.
  await putAway(practising.value ? present.value : PARTS, !allAway.value)
  const lost = document.activeElement === document.body
  if (lost) root.value?.querySelector<HTMLElement>('.credit__all')?.focus({ preventScroll: true })
}
/** Down with the sheet. What it was about stays chosen. */
function lower() {
  if (practising.value || selected.value) void putAway(['panel'], true)
  else sheet.value = null
}
/** On a phone, with the cards put away: just its name, and the way to its card. */
const named = computed(
  () => compact.value && !practising.value && !raised.value && selected.value !== null,
)
async function showCard() {
  setClosed(['panel'], false)
  sheet.value = 'regions'
}
const chosenName = computed(() => (selected.value ? chosenTitle(selected.value) : ''))
const upName = computed(() => {
  const step = trail.value.at(-1)
  return step ? chosenTitle(step.selection) : ''
})
const panelName = computed(() => {
  if (practising.value) return 'Ver la pregunta'
  if (selected.value) return chosenName.value
  return 'Regiones'
})

const BAR: Array<{ key: Sheet; tab?: Tab; label: string }> = [
  { key: 'systems', label: 'Sistemas' },
  { key: 'regions', tab: 'regions', label: 'Regiones' },
  { key: 'tools', label: 'Vistas' },
]
const isOpen = (b: (typeof BAR)[number]) =>
  sheet.value === b.key &&
  !(b.tab && (selected.value || (b.tab === 'regions') !== (tab.value === 'regions')))

async function toggleSheet(b: (typeof BAR)[number]) {
  const open = isOpen(b)
  if (b.tab && selected.value) closeCard()
  if (b.tab) tab.value = b.tab
  // Closing the card closes its sheet a moment later.
  await nextTick()
  sheet.value = open ? null : b.key
}

/* ---------- what isn't open yet ---------- */

const closed = ref<{ name: string; lock: Lock } | null>(null)
/** By key, only those that are closed. */
function locksOf<K extends string>(list: Array<{ key: K }>, find: (key: K) => Lock | null) {
  const locks: Partial<Record<K, Lock>> = {}
  for (const { key } of list) {
    const lock = find(key)
    if (lock) locks[key] = lock
  }
  return locks
}
const regionLocks = computed(() =>
  locksOf(REGIONS, (key) => parts.value && regionLock(parts.value, key)),
)
const systemLocks = computed(() =>
  locksOf(SYSTEMS, (key) => parts.value && systemLock(parts.value, key, view.value.region)),
)
/** The practice asks about the whole body, whatever region is on show. */
const allSystemLocks = computed(() =>
  locksOf(SYSTEMS, (key) => parts.value && systemLock(parts.value, key, null)),
)

function tell(name: string, lock: Lock | null | undefined) {
  if (!lock) return
  closed.value = { name, lock }
  // On a phone the open sheet would cover it.
  if (compact.value) sheet.value = null
}
const tellRegion = (key: RegionKey) => tell(regionInfo[key].name, regionLocks.value[key])
const tellFeature = (key: FeatureKey) => tell(FEATURES[key].name, locks.value[key])
const tellSystem = (key: SystemKey) => tell(systemInfo[key].name, systemLocks.value[key])

/** Everything that opens a structure by its name comes through here. */
async function openKey(
  key: string,
  side: Side | null = null,
  way?: Parameters<typeof atlas.open>[2],
): Promise<boolean> {
  const target = atlas.target(key)
  const lock = target && targetLock(target)
  if (target && lock) {
    tell(target.name, lock)
    return false
  }
  return atlas.open(key, side, way)
}
watch([selected, () => view.value.region, tab], () => {
  closed.value = null
})

/* ---------- a word at the right moment ---------- */

const { greeting, dismiss } = useGreeting()
/** Something is over the lower part of the screen, where a phone has its buttons. */
const covered = computed(
  () =>
    !practising.value && (closed.value !== null || (greeting.value !== null && !selected.value)),
)

watch(tab, () => {
  if (right.value) right.value.scrollTop = 0
})
/* ---------- room for the body between the panels ---------- */

const paneLabels = ref<Array<{ x: number; text: string }>>([])

/** Height of what sits at the bottom, for what floats above it. */
const dockHeight = ref(0)
/** How much of each side the panels take, from the edge of the screen. */
const sides = ref({ left: 0, right: 0 })
/** Where the names of the double view go. */
const labelsAt = ref(70)
/** Where what is isolated says so, and how much it takes. */
const asideAt = ref(70)
const ASIDE = 52
/** With little room between two panels, the movement buttons are a row under the body. */
const moveRow = ref(false)
/** What the model was last told, to not move it for nothing. */
let given = ''
let insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/** On a phone, with a sheet up, there is no room for the search too: the model needs it. */
const tight = computed(
  () => compact.value && raised.value !== null && view.value.isolated !== null && !practising.value,
)

function measure() {
  const box = root.value
  if (!box) return
  const searching = !practising.value && !isClosed('search') && !tight.value
  const names = double.value ? 32 : 0
  const aside = view.value.isolated && !practising.value ? ASIDE : 0
  if (compact.value) {
    const open = raised.value === 'systems' ? left : raised.value === 'regions' ? right : bottom
    const bar = !practising.value && isClosed('dock') ? 44 : 100
    const covered =
      raised.value && open.value ? open.value.offsetHeight + 8 : bar + (named.value ? 58 : 0)
    // The button that brings the search back is a corner, but the names go under it.
    const clear = practising.value || tight.value ? 16 : searching || names || aside ? 72 : 16
    asideAt.value = clear - 4
    labelsAt.value = 66 + aside
    const top = clear + aside
    const side = isAway('move') ? 2 : 8
    insets = {
      top: top + names,
      right: side,
      left: side,
      bottom: Math.min(box.offsetHeight * 0.62, covered),
    }
    return
  }
  // Nothing hidden has a width.
  const taken = (panel: HTMLElement | undefined) =>
    panel?.offsetWidth ? panel.offsetWidth + 14 : 0
  const [l, r] = [taken(left.value), taken(right.value)]
  sides.value = { left: l, right: r }
  area.value = {
    // Clear of the flaps the panels are put away with.
    left: l ? l + 28 : 14,
    top: searching ? 72 : 64,
    right: box.offsetWidth - (r ? r + 28 : 14),
    bottom: box.offsetHeight - 36,
  }
  const [w, h] = [bottom.value?.offsetWidth ?? 0, bottom.value?.offsetHeight ?? 0]
  barSize.value = { w, h }
  const edge = practising.value || isClosed('dock') ? null : barPlace.value.edge
  // In the corner they would be over the feet.
  const narrow = box.offsetWidth <= 1240 || (edge !== 'bottom' && box.offsetWidth - l - r < 800)
  moveRow.value = narrow && l > 0 && r > 0
  const move = moveRow.value && !isClosed('move') ? 48 : 0
  dockHeight.value = edge === 'bottom' ? h + 36 : 40
  const clear = edge === 'top' ? area.value.top + h + 10 : searching ? 72 : 16
  asideAt.value = clear - 2
  const top = clear + aside
  labelsAt.value = top - 2
  insets = {
    top: top + names,
    left: (l ? l + 12 : 16) + (edge === 'left' ? w + 24 : 0),
    right: (r ? r + 12 : 16) + (edge === 'right' ? w + 24 : 0),
    bottom: practising.value ? 76 : dockHeight.value + move + (edge === 'bottom' || move ? 14 : 0),
  }
}
function layout() {
  measure()
  given = JSON.stringify(insets)
  atlas.setInsets(insets)
}
/** Something was put away, came back or moved: the body follows, without losing the view. */
async function settle() {
  await nextTick()
  measure()
  if (JSON.stringify(insets) === given) return
  given = JSON.stringify(insets)
  atlas.makeRoom(insets)
}

let observer: ResizeObserver | undefined
let panelObserver: ResizeObserver | undefined
let questionObserver: ResizeObserver | undefined
function resized() {
  layout()
  atlas.refit()
}
/** The tools wrapped, or one of them opened its settings. */
function dockResized() {
  if (compact.value ? raised.value !== 'tools' : practising.value) return
  // While it is being dragged only the bar moves.
  if (dragging.value) measure()
  else void settle()
}

/* ---------- overlays that follow the model ---------- */

const pointer = ref<{ x: number; y: number } | null>(null)
const leader = ref<{ path: string; x: number; y: number } | null>(null)

function follow() {
  const engine = atlas.engine()
  if (!engine) return
  if (double.value) {
    const away = Math.abs(turn.value)
    const front = away < 35 ? 'Anterior' : away > 145 ? 'Posterior' : ''
    const back = front === 'Anterior' ? 'Posterior' : front ? 'Anterior' : ''
    paneLabels.value = engine.paneCenters().map((x, i) => ({ x, text: i ? back : front }))
  } else if (paneLabels.value.length) {
    paneLabels.value = []
  }
  placeTag()
}

/** Nothing of the chosen structure is left on this side of the cut. */
const cutAway = ref(false)
const tagNote = ref('')
const TAG_NOTES: Record<Anchor['is'], string> = {
  seen: '',
  cut: 'Queda fuera del corte',
  covered: 'Tapada desde este lado',
  away: '',
}

/**
 * The name on a paper tag, with a line to the structure. Phones have it on the sheet, so
 * there it is only for a spot, which has to be marked on the model.
 */
function placeTag() {
  const element = tag.value
  const box = root.value
  const engine = atlas.engine()
  if (!element || !box || !engine) return
  const ids = selected.value ? atlas.focusIds() : []
  cutAway.value = engine.isCutAway(ids)
  const point = selected.value?.point
  const at = engine.flying ? null : point ? atlas.spot() : compact.value ? null : engine.anchor(ids)
  const shown = at !== null && at.is !== 'away'
  element.style.visibility = shown ? 'visible' : 'hidden'
  leader.value = null
  if (!shown) return
  const note = TAG_NOTES[at.is]
  if (note !== tagNote.value) {
    tagNote.value = note
    // It is measured below, so it has to have its new size already.
    void nextTick(() => atlas.engine()?.invalidate())
  }
  const w = element.offsetWidth
  const h = element.offsetHeight
  const min = insets.left + 4
  const max = Math.max(min, box.offsetWidth - insets.right - 4 - w)
  const highest = insets.top - (double.value ? 32 : 0) + 4
  const lowest =
    box.offsetHeight -
    (compact.value ? insets.bottom : dockHeight.value) -
    h -
    (compact.value ? 6 : 14)
  if (at.is !== 'seen') {
    // Nothing to point at: under the search field, in the middle.
    element.style.left = `${(min + max) / 2}px`
    element.style.top = `${highest}px`
    return
  }
  const clampX = (x: number) => Math.min(max, Math.max(min, x))
  const clampY = (y: number) => Math.max(highest, Math.min(lowest, y))
  const [rise, aside] = compact.value ? [14, 44] : [40, 110]
  const y = clampY(at.y - h - rise)
  // On the side with more room, and never over the spot it points to.
  const sides = [clampX(at.x + aside), clampX(at.x - w - aside)]
  if (at.x < (min + max + w) / 2) sides.reverse()
  const gap = 24
  const clear = (x: number) => x > at.x + gap || x + w < at.x - gap
  const beside = sides.find(clear)
  const x = beside ?? clampX(at.x - w / 2)
  const top = beside === undefined && at.y - gap < y + h ? clampY(at.y + 40) : y
  element.style.left = `${x}px`
  element.style.top = `${top}px`
  const from = x > at.x ? x : x + w < at.x ? x + w : x + w / 2
  const fromY = top > at.y ? top : top + h - 6
  leader.value = {
    path: `M${from} ${fromY}Q${(from + at.x) / 2} ${fromY + (top > at.y ? -14 : 14)} ${at.x} ${at.y}`,
    x: at.x,
    y: at.y,
  }
}
atlas.onFrame(follow)

/* ---------- pointer and keyboard on the model ---------- */

let pressed: { x: number; y: number; touches: number } | null = null
let lastHover = 0

const local = (event: PointerEvent) => {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function down(event: PointerEvent) {
  // A second finger makes it a pinch: lifting it must not select anything.
  pressed = event.isPrimary && event.button === 0 ? { ...local(event), touches: 1 } : null
  pointer.value = null
}

function up(event: PointerEvent) {
  const start = pressed
  pressed = null
  if (!start || !started.value) return
  const at = local(event)
  if (Math.hypot(at.x - start.x, at.y - start.y) > 6) return
  atlas.tap(at.x, at.y, false)
}

function moveOver(event: PointerEvent) {
  if (event.pointerType === 'touch' || event.buttons || !started.value) return
  if (atlas.engine()?.flying || event.timeStamp - lastHover < 70) return
  lastHover = event.timeStamp
  const at = local(event)
  pointer.value = atlas.hover(at.x, at.y) ? at : null
}

function leave() {
  pointer.value = null
  atlas.unhover()
}

function key(event: KeyboardEvent) {
  const engine = atlas.engine()
  if (!engine || event.ctrlKey || event.metaKey || event.altKey) return
  const shift = event.shiftKey
  const actions: Record<string, () => void> = {
    ArrowLeft: () => (shift ? engine.nudge({ right: -1 }) : engine.rotate(-0.18, 0)),
    ArrowRight: () => (shift ? engine.nudge({ right: 1 }) : engine.rotate(0.18, 0)),
    ArrowUp: () => (shift ? engine.nudge({ up: 1 }) : engine.rotate(0, -0.12)),
    ArrowDown: () => (shift ? engine.nudge({ up: -1 }) : engine.rotate(0, 0.12)),
    PageUp: () => engine.nudge({ up: 1 }),
    PageDown: () => engine.nudge({ up: -1 }),
    '+': () => engine.nudge({ zoom: 1 }),
    '=': () => engine.nudge({ zoom: 1 }),
    '-': () => engine.nudge({ zoom: -1 }),
    Enter: atlas.selectCenter,
  }
  const run = actions[event.key]
  if (!run) return
  event.preventDefault()
  run()
}

function globalKey(event: KeyboardEvent) {
  // Escape and undo mean something else while writing.
  if ((event.target as HTMLElement | null)?.closest('input[type="text"], textarea')) return
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey
  if (plain && event.key.toLowerCase() === 'h' && !event.repeat) void toggleAll()
  if (practising.value) return
  if (plain && event.key === '/' && isClosed('search')) {
    event.preventDefault()
    void openSearch()
  }
  if (event.key === 'Escape') {
    if (pending.value) atlas.forget()
    else if (trail.value.length) goUp()
    else if (selected.value) closeCard()
    else sheet.value = null
  }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    atlas.undo()
  }
}

async function openSearch() {
  await putAway(['search'], false)
  root.value?.querySelector<HTMLInputElement>('.atlas__search input')?.focus()
}

/* ---------- panels ---------- */

/** Pulling a sheet down lifts the finger somewhere else. */
const hold = (event: PointerEvent) =>
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)

function chooseRegion(region: RegionKey | null) {
  sheet.value = null
  layout()
  atlas.setRegion(region)
}

const FEMALE_NOTE =
  'Todo el cuerpo es una adaptación del modelo base, que es masculino, a las proporciones de un modelo de referencia de mujer: pelvis más ancha en relación con la altura, tórax y hombros más angostos y 1,67\u00a0m de altura. Los órganos femeninos y la piel vienen de ese modelo de mujer, con adaptaciones. No incluye el detalle de la vulva ni la uretra femenina.'

const TITLES: Record<Tab, string> = {
  regions: 'Elegí una región',
}

const announcement = computed(() => {
  const wait = pending.value
  if (wait) return wait.failed ? `No pudimos cargar ${wait.name}` : `Cargando ${wait.name}…`
  if (!selected.value) return ''
  const card = isClosed('panel') ? '. La ficha está oculta' : ''
  return `Elegiste ${chosenName.value}${card}`
})

const known = (keys: string[]) => keys.map(atlas.unit).filter((u): u is Unit => u !== undefined)
const saved = computed(() =>
  status.value === 'ready' && !locks.value.saved ? known(notebook.value.saved) : [],
)
const siblings = computed(() => (selected.value ? atlas.sameNerve(selected.value.unit) : []))
const points = computed(() => (selected.value ? atlas.pointsOf(selected.value.unit) : []))
/** The parts next to this one, without those that are closed. */
const beside = computed(() =>
  atlas.beside.value.filter(({ key }) => {
    const target = selected.value?.part ? undefined : atlas.target(key)
    return !target || !targetLock(target)
  }),
)
const attached = computed(() => known(selected.value?.unit.attached ?? []))

const openUnit = (unit: { key: string }) => void openKey(unit.key, selected.value?.side || null)

/* ---------- from a card to another, and back ---------- */

/** How each card was left: how far down, and which of its lists were open. */
let leftAt: Array<{ top: number; open: boolean[] }> = []
const lists = () => [...(right.value?.querySelectorAll('details') ?? [])]
const noteCard = () => ({ top: right.value?.scrollTop ?? 0, open: lists().map((d) => d.open) })

const focusOn = (find: () => HTMLElement | null | undefined) =>
  void nextTick(() => find()?.focus({ preventScroll: true }))
const backButton = () => right.value?.querySelector<HTMLElement>('.way__back')

/** From the card, to one of its parts or to something related to it. */
async function goInto(unit: { key: string }) {
  const sel = selected.value
  if (!sel) return
  const note = noteCard()
  const level = trail.value.length
  const part =
    sel.whole?.units.some((u) => u.key === unit.key) || points.value.some((p) => p.key === unit.key)
  if (await openKey(unit.key, sel.side || null, part ? 'part' : 'related')) {
    leftAt = [...leftAt.slice(0, level), note]
    focusOn(backButton)
  }
}
function goBeside({ key }: { key: string }) {
  const sel = selected.value
  if (sel?.part) return atlas.choosePart(key)
  void openKey(key, sel?.side || null, 'beside')
}
function choosePortion(part: string | null) {
  const from = trail.value.at(-1)
  if (part === null && from?.part && from.selection.unit === selected.value?.unit) return goUp()
  if (part !== null && !selected.value?.part) leftAt[trail.value.length] = noteCard()
  atlas.choosePart(part)
}

/** Back in the history of the browser, so that its button and this one never disagree. */
function goUp(level = trail.value.length - 1) {
  const steps = trail.value.length - level
  if (noted() === depth()) window.history.go(-steps)
  else returnTo(level)
}
let returning = false
function returnTo(level: number) {
  const key = selected.value?.point?.key ?? selected.value?.unit.key
  const note = leftAt[level]
  returning = true
  void atlas.goBack(level)
  void nextTick(() => {
    const now = lists()
    note?.open.forEach((open, i) => {
      const list = now[i]
      if (list) list.open = open
    })
    if (right.value) right.value.scrollTop = note?.top ?? 0
    right.value?.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true })
  })
}
/** Out of everything. The steps in the history go too, so that going back doesn't open them. */
function closeCard() {
  const steps = noted()
  atlas.close()
  if (steps > 0) {
    unwinding = true
    window.history.go(-steps)
  }
}
let unwinding = false

/** How many cards deep they are, and what the history says of it. */
const depth = () => (selected.value ? trail.value.length + 1 : 0)
const noted = (): number => window.history.state?.atlas ?? 0

function popped() {
  if (unwinding) {
    unwinding = false
    return writeAddress()
  }
  if (practising.value || !selected.value) return
  const wanted = noted()
  if (wanted >= depth()) return
  if (wanted) returnTo(wanted - 1)
  else atlas.close()
}

const asideMuscles = computed(
  () => view.value.isolated?.some((id) => atlas.systemOf(id) === 'm') ?? false,
)
function chooseTool(next: Tool | null) {
  atlas.setTool(next)
}

/* ---------- a link to each structure ---------- */

/** The address only says which body once it isn't the usual one, or they chose. */
const chosenSex = ref(false)
async function chooseSex(sex: Sex) {
  if (sex === 'f' && locks.value.female) return tellFeature('female')
  if (await atlas.setSex(sex)) rememberSex(sex, () => window.localStorage)
}
watch(
  () => view.value.sex,
  () => {
    chosenSex.value = true
    writeAddress()
  },
)

/**
 * The address follows the card. Only going deeper adds to the history, so that the back button
 * of the browser or the phone goes up one step instead of leaving the page.
 */
function writeAddress() {
  if (unwinding) return
  const sel = selected.value
  const { pathname, search } = window.location
  const hash = sel ? toHash(sel.point?.key ?? sel.unit.key, sel.side) : ''
  const query = chosenSex.value ? withSexParam(search, view.value.sex) : search
  const [now, before] = [depth(), noted()]
  if (window.location.hash === hash && search === query && now === before) return
  const address = `${pathname}${query}${hash}`
  const state = { ...window.history.state, atlas: now }
  if (now > before) {
    // The router counts its own steps, and tells back from forward by them.
    const position = (state.position ?? 0) + 1
    window.history.pushState({ ...state, position, back: window.location.pathname }, '', address)
  } else window.history.replaceState(state, '', address)
}
async function readAddress() {
  if (practising.value || unwinding) return
  const sel = selected.value
  // The history already took them there.
  if (sel && window.location.hash === toHash(sel.point?.key ?? sel.unit.key, sel.side)) return
  const wanted = fromHash(window.location.hash)
  const sex = readSex(window.location.search, () => window.localStorage)
  if (sex !== view.value.sex && !(sex === 'f' && locks.value.female)) await atlas.setSex(sex)
  if (!wanted) return
  if (!(await openKey(wanted.key, wanted.side)) && !selected.value) writeAddress()
}

// The card takes the regions' place. On a phone that means opening the sheet.
watch(selected, async (now, before) => {
  writeAddress()
  const back = returning
  returning = false
  const other =
    now?.unit !== before?.unit || now?.point !== before?.point || now?.part !== before?.part
  if (other && !back && right.value) right.value.scrollTop = 0
  if (!compact.value) return
  if (now) {
    sheet.value = isClosed('panel') ? null : 'regions'
    await nextTick()
    layout()
    if (!back && (other || now.side !== before?.side)) atlas.flyToSelected()
  } else if (before && sheet.value === 'regions' && tab.value === 'regions') {
    sheet.value = null
  }
})
watch(insertions, async (state) => {
  await nextTick()
  if (state === 'on') layout()
})
watch(
  [sheet, named, double, () => view.value.sex, () => view.value.isolated !== null],
  () => void settle(),
)

function load() {
  if (canvas.value) void atlas.start(canvas.value)
}
// Approved while they were here, or the owners changed it: the model has other things to show.
watch(
  () => atlasVersion(parts.value),
  (now) => {
    if (now && status.value !== 'unsupported' && !practising.value) void retry()
  },
)
// The address may already name a structure: its card opens with the names, and what it needs
// goes first.
watch(searchable, (now) => {
  if (now && !coming) void readAddress()
})

/* ---------- a new version of the atlas ---------- */

const newer = ref(false)
// Or the owners changed what is open, and then the files only have another address: with it the
// atlas starts again by itself.
watch(outdated, async (now) => {
  newer.value = false
  if (!now) return
  await refreshAtlasParts()
  newer.value = outdated.value
})
/** Only they load the page again, so a file that is nowhere can't keep it going round. */
function update() {
  keepComeback(atlas.comeback(), () => window.sessionStorage)
  window.location.reload()
}
/** What they were looking at when the page was loaded again. */
let coming: Comeback | null = null
watch(status, async (now) => {
  if (now !== 'ready' || !coming) return
  const state = coming
  coming = null
  if (state.view.sex === 'f' && locks.value.female) state.view.sex = 'm'
  await atlas.comeBack(state)
  // It failed before there was anything to look at: the address says what they came for.
  if (!selected.value) await readAddress()
})
/** On a phone, waiting has its sheet like any other card. */
watch(pending, (now) => {
  if (!compact.value) return
  if (now) sheet.value = isClosed('panel') ? null : 'regions'
  else if (!selected.value && sheet.value === 'regions' && tab.value === 'regions')
    sheet.value = null
})

/** After a lost context the old canvas is spent, so a retry gets a new one. */
const canvasKey = ref(0)
async function again() {
  // The files they are after may have changed address.
  await refreshAtlasParts()
  await retry()
}
async function retry() {
  canvasKey.value++
  await nextTick()
  load()
}

onMounted(() => {
  compactQuery = window.matchMedia('(max-width: 900px)')
  const update = () => {
    compact.value = compactQuery?.matches ?? false
  }
  update()
  compactQuery.addEventListener('change', update)
  window.addEventListener('keydown', globalKey)
  layout()
  observer = new ResizeObserver(resized)
  if (root.value) observer.observe(root.value)
  panelObserver = new ResizeObserver(dockResized)
  if (bottom.value) panelObserver.observe(bottom.value)
  // Each question has its own height, and on a phone the model takes what is left.
  questionObserver = new ResizeObserver(() => {
    if (compact.value && practising.value) resized()
  })
  if (right.value) questionObserver.observe(right.value)
  // What the history says of a visit before this one means nothing now.
  window.history.replaceState({ ...window.history.state, atlas: 0 }, '')
  coming = takeComeback(() => window.sessionStorage)
  if (coming) atlas.tried(coming)
  window.addEventListener('popstate', popped)
  window.addEventListener('hashchange', readAddress)
  load()
  onBeforeUnmount(() => compactQuery?.removeEventListener('change', update))
})
onBeforeUnmount(() => {
  observer?.disconnect()
  panelObserver?.disconnect()
  questionObserver?.disconnect()
  window.removeEventListener('popstate', popped)
  window.removeEventListener('hashchange', readAddress)
  window.removeEventListener('keydown', globalKey)
})
</script>

<template>
  <div ref="root" class="atlas" :class="{ 'atlas--practising': practising, 'atlas--named': named, 'atlas--nobar': compact && isClosed('dock') }" :data-status="status" :data-height="lookHeight" :data-turn="turn" :style="{ '--dock': `${dockHeight}px`, '--left': `${sides.left}px`, '--right': `${sides.right}px`, '--labels': `${labelsAt}px`, '--aside': `${asideAt}px` }">
    <canvas
      ref="canvas"
      :key="canvasKey"
      class="atlas__canvas"
      :class="{ 'atlas__canvas--over': hovered }"
      tabindex="0"
      role="application"
      aria-label="Modelo 3D del cuerpo humano"
      aria-describedby="atlas-keys"
      @pointerdown="down"
      @pointerup="up"
      @pointercancel="pressed = null"
      @pointermove="moveOver"
      @pointerleave="leave"
      @keydown="key"
    />
    <p id="atlas-keys" class="sr">
      Flechas para girar. Mayúscula y flechas, o Re Pág y Av Pág, para moverte. Más y menos para
      acercar y alejar. Enter elige la estructura del centro.
    </p>
    <p class="sr" role="status">{{ announcement }}</p>
    <p class="sr" role="status">{{ barNews }}</p>

    <svg class="atlas__leader" aria-hidden="true">
      <template v-if="leader">
        <path class="atlas__halo" :d="leader.path" />
        <path :d="leader.path" />
        <circle :cx="leader.x" :cy="leader.y" r="5" />
      </template>
    </svg>
    <div ref="tag" class="atlas__tag" aria-hidden="true">
      {{ chosenName }}
      <small v-if="tagNote">{{ tagNote }}</small>
    </div>
    <div
      v-if="hovered && pointer && !practising"
      class="atlas__bubble"
      aria-hidden="true"
      :style="{ left: `${pointer.x}px`, top: `${pointer.y}px` }"
    >
      {{ hovered.unit.name }}
    </div>
    <template v-if="status === 'ready' && !(compact && raised)">
      <span
        v-for="(l, i) in paneLabels"
        :key="i"
        class="atlas__pane"
        aria-hidden="true"
        :style="{ left: `${l.x}px` }"
        >{{ l.text }}</span
      >
    </template>

    <div v-if="view.isolated && !practising && status === 'ready'" class="aside" role="group" aria-label="Aislamiento">
      <span>Aislado: <b>{{ view.aside.name }}</b></span>
      <button type="button" @click="atlas.wholeBody">Ver todo el cuerpo</button>
    </div>

    <OutdatedNotice
      v-if="newer && !pending && !practising && status !== 'error'"
      class="atlas__closed atlas__closed--over"
      @update="update"
      @close="newer = false"
    />
    <LockNotice
      v-else-if="closed && !practising"
      class="atlas__closed"
      :name="closed.name"
      :lock="closed.lock"
      @close="closed = null"
    />
    <PendingCard
      v-else-if="pending && !practising && isAway('panel')"
      class="atlas__closed atlas__closed--wait"
      :pending="pending"
      :progress="pendingProgress"
        :outdated="outdated"
        @update="update"
      @close="atlas.forget"
    />
    <MomentNotice
      v-else-if="greeting && status === 'ready' && !practising && !selected && !(compact && raised)"
      class="atlas__closed"
      :name="greeting.name"
      :values="greeting.values"
      @close="dismiss"
    />

    <div v-if="status === 'loading' && started" class="atlas__rest">
      <p role="status">Cargando el resto del cuerpo</p>
      <progress :value="progress" max="1" aria-label="Carga del modelo" />
    </div>
    <div v-else-if="status !== 'ready'" class="atlas__message">
      <template v-if="status === 'loading'">
        <p class="atlas__title" role="status">Armando el cuerpo</p>
        <progress :value="progress" max="1" aria-label="Carga del modelo" />
        <MomentoPegado name="loading" style="--sticker: 110px" />
      </template>
      <template v-else-if="status === 'error' && outdated">
        <p class="atlas__title" role="alert">Hay una versión nueva del atlas</p>
        <p>Actualizalo para seguir.</p>
        <Button @click="update">Actualizar</Button>
      </template>
      <template v-else-if="status === 'error'">
        <p class="atlas__title" role="alert">No pudimos cargar el modelo</p>
        <p>Revisá tu conexión y probá otra vez.</p>
        <Button @click="again">Reintentar</Button>
      </template>
      <template v-else>
        <p class="atlas__title" role="alert">Tu navegador no puede mostrar el modelo 3D</p>
        <p>Actualizalo a la última versión o abrí esta página en otro dispositivo.</p>
      </template>
    </div>

    <SearchBox
      v-show="!practising && !tight && !isClosed('search')"
      class="atlas__search"
      :find="atlas.find"
      :ready="searchable"
      :lock="targetLock"
      :shut="!!locks.search"
      @locked="tellFeature('search')"
      @open="sheet = null"
      @hide="toggle('search')"
      @choose="openUnit"
    />
    <div v-if="!practising && !tight" class="chips">
      <button v-if="!compact && isClosed('systems')" type="button" class="chip" data-part="systems" aria-expanded="false" @click="toggle('systems')">Sistemas</button>
      <button v-if="isClosed('search')" type="button" class="chip" data-part="search" aria-expanded="false" @click="openSearch">Buscar</button>
    </div>
    <button v-if="!compact && isAway('panel')" type="button" class="chip chip--panel" :class="{ 'chip--new': selected || practising }" data-part="panel" aria-expanded="false" @click="toggle('panel')">
      <span>{{ panelName }}</span><small v-if="selected">Ver ficha</small>
    </button>
    <div v-if="named && selected" class="named">
      <button v-if="trail.length" type="button" class="named__back" :aria-label="`Volver a ${upName}`" @click="goUp()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <b>{{ chosenName }}</b>
      <button type="button" @click="showCard">Ver ficha</button>
      <button type="button" @click="closeCard">Soltar</button>
    </div>

    <aside
      v-show="!practising && (compact || !isClosed('systems'))"
      ref="left"
      class="panel panel--left"
      :class="{ 'panel--open': raised === 'systems' }"
      aria-label="Sistemas"
    >
      <button v-if="compact" type="button" class="lower" aria-label="Bajar" @click="lower" @pointerdown="hold" @pointerup="lower" />
      <div class="panel__head">
        <h2>Sistemas</h2>
        <button type="button" class="panel__close" @click="sheet = null">Cerrar</button>
      </div>
      <SexSwitch v-if="!compact" class="body" :locked="!!locks.female" :sex="view.sex" :loading="atlas.changingSex.value" @choose="chooseSex" />
      <p v-if="view.sex === 'f'" class="about">{{ FEMALE_NOTE }}</p>
      <SystemsPanel
        :view="view"
        :thumbs="atlas.systemThumbs"
        :loading="atlas.loading"
        :locks="systemLocks"
        @locked="tellSystem"
        @toggle="atlas.setSystem"
        @only="atlas.onlySystem"
        @depth="atlas.setDepth"
        :altered="atlas.altered.value"
        :nearby="atlas.nearbyCount.value"
        :nearby-failed="atlas.nearbyFailed.value"
        :absent="atlas.absent.value"
        :outdated="outdated"
        @retry="atlas.findNeighbours"
        @update="update"
        @every="atlas.setEverySystem"
        @complete="atlas.completeSystem"
      />
    </aside>

    <aside
      v-show="compact || !isAway('panel')"
      ref="right"
      class="panel panel--right"
      :class="{ 'panel--open': raised === 'regions' }"
      :aria-label="selected || pending ? 'Estructura elegida' : 'Regiones'"
    >
      <button v-if="compact" type="button" class="lower" aria-label="Bajar" @click="lower" @pointerdown="hold" @pointerup="lower" />
      <PendingCard
        v-if="pending && !practising"
        :pending="pending"
        :progress="pendingProgress"
        :outdated="outdated"
        @update="update"
        @close="atlas.forget"
      />
      <StructureCard
        v-else-if="selected"
        :selection="selected"
        :key="selected.point?.key ?? selected.unit.key"
        :trail="trail"
        :beside="beside"
        :isolated="atlas.alone.value"
        :look="atlas.looks.value"
        :cut-away="cutAway"
        :insertions="insertions"
        :siblings="siblings"
        :attached="attached"
        :points="points"
        :note="notebook.notes[selected.unit.key] ?? ''"
        :saved="notebook.saved.includes(selected.unit.key)"
        :locks="locks"
        @locked="tellFeature"
        @isolate="atlas.toggleIsolated"
        @ghost="atlas.ghostSelected"
        @hide="atlas.hideSelected"
        @show="atlas.showSelected"
        @close="closeCard"
        @back="goUp"
        @beside="goBeside"
        @insertions="atlas.toggleInsertions"
        @part="choosePortion"
        @choose="goInto"
        @note="setNote(selected.unit.key, $event)"
        @save="toggleSaved(selected.unit.key)"
      />
      <template v-else>
        <div class="panel__head">
          <h2>{{ TITLES[tab] }}</h2>
          <button type="button" class="panel__close" @click="sheet = null">Cerrar</button>
        </div>
        <RegionsPanel :region="view.region" :thumbs="atlas.regionThumbs" :saved="saved" :locks="regionLocks" @choose="chooseRegion" @open="openUnit" @locked="tellRegion" />
      </template>
    </aside>

    <template v-if="!compact">
      <button v-if="!practising && !isClosed('systems')" type="button" class="flap flap--left" data-part="systems" aria-label="Ocultar Sistemas" title="Ocultar Sistemas" aria-expanded="true" @click="toggle('systems')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <button v-if="!isAway('panel')" type="button" class="flap flap--right" data-part="panel" aria-label="Ocultar panel derecho" title="Ocultar panel derecho" aria-expanded="true" @click="toggle('panel')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
    </template>

    <div
      v-show="!practising"
      ref="bottom"
      class="dock"
      :class="[`dock--${barPlace.edge ?? (barPlace.y < 0.5 ? 'high' : 'low')}`, { 'dock--open': raised === 'tools', 'dock--loose': !barPlace.edge, 'dock--moving': dragging }]"
      data-bar
      :style="compact ? undefined : { left: `${barAt.left}px`, top: `${barAt.top}px`, maxWidth: `${area.right - area.left}px`, maxHeight: `${area.bottom - area.top}px` }"
    >
      <button v-if="compact" type="button" class="lower" aria-label="Bajar" @click="lower" @pointerdown="hold" @pointerup="lower" />
      <button v-if="!compact && isClosed('dock')" type="button" class="chip" data-part="dock" aria-expanded="false" @click="toggle('dock')">Vistas y herramientas</button>
      <template v-else>
        <ToolPanel
          v-if="tool"
          class="dock__tool"
          :tool="tool"
          :cut="cut"
          :spread="spread"
          :palette="paletteOf(view)"
          :parts="view.isolated ? atlas.partLegend.value : null"
          :muscles="asideMuscles"
          :nerves="nerves"
          @cut="atlas.setCut"
          @spread="atlas.setSpread"
          @palette="atlas.setPalette"
          @close="chooseTool(null)"
        />
        <ViewTools
          :tool="tool"
          :see-through="seesThrough(view)"
          :idle="atlas.idle.value"
          @why="toast.push($event)"
          :upright="!compact && isUpright(barPlace.edge)"
          :locks="locks"
          @locked="tellFeature"
          @tool="chooseTool"
          @see-through="atlas.toggleSeeThrough"
          :facing="facing"
          :can-undo="atlas.canUndo.value"
          @look="atlas.look"
          @undo="atlas.undo"
          @reset="atlas.reset"
        >
          <div v-if="!compact" class="dock__hold">
            <button type="button" class="dock__grip" aria-label="Mover la barra" aria-describedby="atlas-grip" title="Arrastrá para mover la barra. Doble clic: vuelve a su lugar" v-on="grip">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01" /></svg>
            </button>
            <button type="button" data-part="dock" aria-label="Ocultar la barra" title="Ocultar la barra" aria-expanded="true" @click="toggle('dock')">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l6 6 6-6M5 18h14" /></svg>
            </button>
          </div>
        </ViewTools>
      </template>
      <p id="atlas-grip" class="sr">
        Flechas para llevarla a un borde. Mayúscula y flechas para moverla de a poco. Inicio la
        devuelve a su lugar.
      </p>
    </div>

    <SexSwitch
      v-if="compact"
      v-show="!sheet && !practising && !covered && !isClosed('dock')"
      class="atlas__sex"
      :locked="!!locks.female"
      :sex="view.sex"
      :loading="atlas.changingSex.value"
      @choose="chooseSex"
    />
    <MoveControls
      v-show="!isAway('move') && !(compact && (raised || covered))"
      class="atlas__move"
      :row="moveRow && !compact"
      :class="{ 'atlas__move--row': moveRow, [`atlas__move--${barPlace.edge}`]: !isClosed('dock') && !practising }"
      :style="{ '--bar': `${barSize.w + 22}px` }"
      @hide="toggle('move')"
      @hold="atlas.engine()?.hold($event)"
      @release="atlas.engine()?.release()"
      @nudge="atlas.engine()?.nudge($event)"
    />

    <button v-if="isAway('move') && !(compact && (raised || covered))" type="button" class="chip chip--move" data-part="move" aria-expanded="false" @click="toggle('move')">Mover</button>
    <button v-if="compact && !practising && isClosed('dock') && !raised" type="button" class="chip chip--bar" data-part="dock" aria-expanded="false" @click="toggle('dock')">Paneles</button>

    <div v-show="!(compact && raised)" class="credit">
      <details>
        <summary>Ayuda</summary>
        <div class="credit__box">
          <p v-if="view.sex === 'f'">{{ FEMALE_NOTE }}</p>
          <p>Arrastrá para girar, acercá con dos dedos o la rueda y tocá una estructura para ver su ficha.</p>
          <p>Créditos y licencia: en el archivo README.</p>
        </div>
      </details>
      <button type="button" class="credit__all" aria-keyshortcuts="h" title="Tecla H" @click="toggleAll">
        {{ allAway ? 'Mostrar paneles' : 'Ocultar paneles' }}
      </button>
    </div>

    <nav v-show="!practising && !isClosed('dock')" class="bar" aria-label="Paneles del atlas">
      <button
        v-for="b in BAR"
        :key="b.label"
        type="button"
        :aria-expanded="isOpen(b)"
        @click="toggleSheet(b)"
      >
        {{ b.label }}
      </button>
      <button type="button" class="bar__hide" data-part="dock" aria-label="Ocultar la barra" @click="sheet = null; toggle('dock')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l6 6 6-6M5 18h14" /></svg>
      </button>
    </nav>
  </div>
</template>

<style scoped>
.atlas {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: clip;
  /* Ruled notebook paper, brighter behind the body. */
  background:
    radial-gradient(60% 70% at 50% 46%, var(--papel) 0 35%, transparent),
    repeating-linear-gradient(transparent 0 33px, var(--marcador) 33px 34px),
    linear-gradient(var(--papel), var(--rosa-t));
}

.atlas__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: grab;
}

.atlas__canvas--over {
  cursor: pointer;
}

.atlas__canvas:active {
  cursor: grabbing;
}

.atlas__canvas:focus {
  outline: none;
}

.atlas__canvas:focus-visible {
  outline: 2px solid var(--tinta);
  outline-offset: -4px;
}

.atlas__closed {
  position: absolute;
  z-index: 8;
  bottom: calc(var(--dock, 90px) + 14px);
  left: 50%;
  width: min(420px, calc(100% - 24px));
  transform: translateX(-50%);
}

.atlas__closed--wait {
  padding: 10px 16px 16px;
  border-left: 4px solid var(--rojo);
  border-radius: var(--radius);
  background: var(--papel);
  box-shadow: var(--shadow), 0 0 0 1px var(--linea);
}

/* Whatever they were doing, nothing else will load. */
.atlas__closed.atlas__closed--over {
  z-index: 12;
}

.atlas__rest {
  position: absolute;
  z-index: 4;
  top: calc(var(--labels) + 2px);
  left: calc(var(--left) + (100% - var(--left) - var(--right)) / 2);
  display: grid;
  gap: 4px;
  justify-items: center;
  padding: 8px 16px 10px;
  border: 1px solid var(--linea);
  border-radius: 14px;
  background: var(--papel);
  box-shadow: var(--shadow);
  font-size: 14px;
  pointer-events: none;
  transform: translateX(-50%);
}

.atlas__rest progress {
  width: 200px;
  accent-color: var(--rojo);
}

.aside {
  position: absolute;
  z-index: 5;
  top: var(--aside);
  left: calc(var(--left) + (100% - var(--left) - var(--right)) / 2);
  display: flex;
  align-items: center;
  gap: 4px 12px;
  width: max-content;
  max-width: min(520px, calc(100% - var(--left) - var(--right) - 24px));
  padding: 0 4px 0 14px;
  border: 1px solid var(--rojo);
  border-radius: 14px;
  background: var(--rosa-t);
  box-shadow: var(--shadow);
  font-size: 14px;
  line-height: 1.2;
  transform: translateX(-50%);
}

.aside span {
  min-width: 0;
  overflow-wrap: break-word;
}

.aside button {
  flex: none;
  min-height: 44px;
  padding: 0 10px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-decoration: underline;
}

.nopractice {
  display: grid;
  gap: 8px;
  justify-items: start;
}

.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.atlas__leader {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.atlas__leader path {
  fill: none;
  stroke: var(--tinta);
  stroke-width: 2;
  stroke-linecap: round;
}

/* Over a dark muscle the line alone would get lost. */
.atlas__leader .atlas__halo {
  stroke: var(--papel);
  stroke-width: 5.5;
}

.atlas__leader circle {
  fill: var(--tinta);
  stroke: var(--papel);
  stroke-width: 2.5;
}

.atlas__tag {
  position: absolute;
  visibility: hidden;
  /* As wide as the longest word needs: "esternocleidomastoideo" is one. */
  width: max-content;
  max-width: 300px;
  padding: 9px 14px;
  border-radius: 2px;
  background: var(--rosa-s);
  box-shadow: var(--shadow);
  color: var(--tinta);
  font-family: var(--font-hand);
  font-size: 22px;
  font-weight: 700;
  line-height: 1.05;
  overflow-wrap: break-word;
  text-wrap: balance;
  pointer-events: none;
}

.atlas__tag small {
  display: block;
  margin-top: 4px;
  font-family: var(--font-body);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
}

.atlas__bubble {
  position: absolute;
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--tinta);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  transform: translate(14px, -130%);
}

.atlas__pane {
  position: absolute;
  top: var(--labels, 70px);
  padding: 4px 12px;
  border-radius: 9px;
  background: var(--papel);
  color: var(--gris-ink);
  font-family: var(--font-hand);
  font-size: 22px;
  font-weight: 700;
  line-height: 1;
  pointer-events: none;
  transform: translateX(-50%);
}

.atlas__message {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
  pointer-events: none;
}

.atlas__message > * {
  max-width: 340px;
  margin: 0;
}

.atlas__message :deep(.btn) {
  pointer-events: auto;
}

.atlas__title {
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 700;
  line-height: 1.15;
}

.atlas__message progress {
  width: 220px;
  accent-color: var(--rojo);
}

.panel {
  position: absolute;
  z-index: 6;
  top: 14px;
  max-height: calc(100% - 28px);
  padding: 14px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--linea);
  border-radius: 16px;
  /* A shadow at each edge while there is more that way. The sheets over it travel with the text. */
  background:
    linear-gradient(var(--sheet) 40%, transparent) top / 100% 44px no-repeat local,
    linear-gradient(transparent, var(--sheet) 60%) bottom / 100% 44px no-repeat local,
    linear-gradient(var(--linea), transparent) top / 100% 16px no-repeat scroll,
    linear-gradient(transparent, var(--linea)) bottom / 100% 16px no-repeat scroll,
    var(--sheet);
  --sheet: #fff;
  box-shadow: var(--shadow);
}

/* Always there when it scrolls: macOS hides the usual one until you try. */
.panel::-webkit-scrollbar {
  width: 9px;
}

.panel::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 9px;
  background: var(--gris) padding-box;
}

.panel::-webkit-scrollbar-track {
  margin: 14px 0;
}

@supports not selector(::-webkit-scrollbar) {
  .panel {
    scrollbar-width: thin;
  }
}

.panel--left {
  left: 14px;
  width: 282px;
}

.panel--right {
  right: 14px;
  width: 320px;
}

.panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.panel__head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 23px;
  font-weight: 700;
  line-height: 1.15;
}

.panel__close {
  display: none;
  min-height: 44px;
  padding: 0 6px;
  color: var(--rojo-osc);
  font-size: 14px;
  font-weight: 600;
}

/* Over the free space between the two panels. */
.atlas__search {
  position: absolute;
  z-index: 9;
  top: 14px;
  right: max(250px, var(--right) + 16px);
  left: max(250px, var(--left) + 16px);
  max-width: 460px;
  margin: 0 auto;
}

/* What was put away leaves its name, to bring it back. */
.chip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--linea);
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--shadow);
  color: var(--tinta);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.15;
  white-space: nowrap;
  pointer-events: auto;
}

.chip:hover {
  border-color: var(--rojo);
  color: var(--rojo-osc);
}

.chip--new {
  border-color: var(--rojo);
  background: var(--marcador);
}

.chip small {
  flex: none;
  color: var(--rojo-osc);
  font-size: 13px;
  text-decoration: underline;
}

.chips {
  position: absolute;
  z-index: 8;
  top: 14px;
  left: calc(var(--left) + 14px);
  display: flex;
  gap: 8px;
}

.chip--panel {
  position: absolute;
  z-index: 8;
  top: 14px;
  right: 14px;
  max-width: 226px;
  text-align: left;
  white-space: normal;
}

.chip--move {
  position: absolute;
  z-index: 5;
  right: calc(var(--right) + 14px);
  bottom: 36px;
}

.flap {
  position: absolute;
  z-index: 5;
  top: 76px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 60px;
  border: 1px solid var(--linea);
  background: #fff;
  box-shadow: var(--shadow);
  color: var(--gris-ink);
}

.flap:hover {
  color: var(--rojo-osc);
}

.flap--left {
  left: calc(var(--left) - 1px);
  border-left: 0;
  border-radius: 0 12px 12px 0;
}

.flap--right {
  right: calc(var(--right) - 1px);
  border-right: 0;
  border-radius: 12px 0 0 12px;
}

.bar__lock {
  position: absolute;
  top: 4px;
  right: 2px;
  width: 13px;
  height: 13px;
}

.flap svg,
.dock__hold svg,
.bar__hide svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (pointer: coarse) {
  .flap {
    width: 34px;
  }
}

/* Wherever the reader left it, in the free space between the panels. */
.dock {
  position: absolute;
  z-index: 7;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: max-content;
  pointer-events: none;
}

.dock--top,
.dock--high {
  flex-direction: column-reverse;
}

.dock--left {
  flex-direction: row-reverse;
  align-items: flex-start;
}

.dock--right {
  flex-direction: row;
  align-items: flex-start;
}

.dock--left,
.dock--right {
  overflow-y: auto;
  scrollbar-width: thin;
}

.dock--left .dock__tool,
.dock--right .dock__tool {
  flex: none;
  width: 250px;
}

.dock--loose :deep(.tools) {
  max-width: 440px;
}

.dock :deep(.group) {
  pointer-events: auto;
}

.dock__hold {
  display: flex;
  border: 1px solid var(--linea);
  border-radius: 12px;
  background: #fff;
  box-shadow: var(--shadow);
  pointer-events: auto;
}

.dock__hold button {
  display: grid;
  place-items: center;
  width: 36px;
  min-height: 46px;
  border-radius: 11px;
  color: var(--gris-ink);
}

.dock__hold button:hover {
  color: var(--rojo-osc);
}

.dock--left .dock__hold,
.dock--right .dock__hold {
  justify-content: space-around;
}

.dock__hold .dock__grip {
  cursor: grab;
  touch-action: none;
}

.dock__grip svg {
  stroke-width: 3.4;
}

.dock--moving .dock__grip {
  background: var(--marcador);
  cursor: grabbing;
}

.dock--moving {
  user-select: none;
}

.atlas__move {
  position: absolute;
  z-index: 5;
  right: calc(var(--right) + 16px);
  bottom: calc(var(--dock) + 10px);
}

.atlas__move--row {
  right: var(--right);
  left: var(--left);
}

.atlas__move--right {
  padding-right: var(--bar);
}

.atlas__move--row.atlas__move--left {
  padding-left: var(--bar);
}

.lower,
.named,
.chip--bar,
.chip--question {
  display: none;
}

.credit {
  position: absolute;
  z-index: 4;
  right: var(--right);
  bottom: 0;
  left: var(--left);
  display: flex;
  gap: 6px;
  width: fit-content;
  margin: 0 auto;
  padding: 4px 12px 6px;
  border-radius: 10px 10px 0 0;
  color: var(--gris-ink);
  font-size: 12px;
  line-height: 1.35;
  text-align: center;
  background: var(--papel);
}

/* The question takes the place of the tools, so the body gets all the room. */
.credit__all {
  padding: 4px 8px;
  color: var(--rojo-osc);
  font-size: 12px;
  font-weight: 700;
}

.atlas--practising .atlas__move {
  bottom: 40px;
}

.tabs,
.body {
  margin-bottom: 10px;
}

.about {
  margin: 0 2px 10px;
  color: var(--gris-ink);
  font-size: 12px;
  line-height: 1.4;
}

.credit p {
  margin: 0;
}

/* Open, it is read over the tools. */
.credit:has([open]) {
  z-index: 12;
}

.credit__box {
  position: absolute;
  bottom: 100%;
  left: 50%;
  display: grid;
  gap: 6px;
  width: min(330px, 100vw - 24px);
  padding: 12px 16px 4px;
  border-radius: var(--radius);
  background: var(--papel);
  box-shadow: var(--shadow), 0 0 0 1px var(--linea);
  font-size: 13px;
  text-align: left;
  transform: translateX(-50%);
}

.credit summary {
  padding: 4px 8px;
  cursor: pointer;
}

.credit a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--rojo-osc);
}

.bar {
  display: none;
}

@media (max-width: 1240px) and (min-width: 901px) {
  .panel {
    padding: 12px 10px;
  }

  .panel--left {
    width: 252px;
  }

  .panel--right {
    width: 264px;
  }

}

@media (max-width: 900px) {
  .atlas__closed {
    z-index: 10;
    bottom: calc(84px + env(safe-area-inset-bottom, 0px));
  }

  .panel,
  .dock {
    z-index: 10;
    inset: auto 0 0;
    width: auto;
    max-width: 620px;
    margin: 0 auto;
    padding: 14px 16px calc(76px + env(safe-area-inset-bottom, 0px));
    visibility: hidden;
    border: 1px solid var(--linea);
    border-bottom: 0;
    border-radius: 20px 20px 0 0;
    --sheet: #fffaf8;
    transform: translateY(105%);
    transition:
      transform 0.24s ease,
      visibility 0.24s;
    pointer-events: auto;
  }

  .panel {
    max-height: 62%;
  }

  .dock {
    flex-direction: column;
    align-items: stretch;
    background: var(--sheet);
  }

  .lower {
    position: relative;
    display: block;
    flex: none;
    width: 100%;
    height: 28px;
    margin: -12px 0 2px;
    cursor: grab;
    touch-action: none;
  }

  /* Easier to hit than it looks. */
  .lower::before {
    position: absolute;
    inset: -4px 0 -8px;
    content: '';
  }

  .lower::after {
    display: block;
    width: 48px;
    height: 5px;
    margin: 0 auto;
    border-radius: 5px;
    background: var(--gris);
    content: '';
  }

  .panel--open,
  .dock--open {
    visibility: visible;
    transform: none;
  }

  .panel__close {
    display: block;
  }

  .atlas--practising .credit {
    display: none;
  }

  .atlas--practising .panel--right {
    max-height: 56%;
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }

  .atlas__search {
    z-index: 9;
    top: 10px;
    right: 12px;
    left: 12px;
  }

  .chips {
    top: 10px;
    left: 12px;
  }

  .chip--bar,
  .chip--move,
  .chip--question {
    position: absolute;
    z-index: 5;
    display: flex;
    bottom: calc(10px + var(--up) + env(safe-area-inset-bottom, 0px));
  }

  .chip--bar {
    left: 10px;
  }

  .chip--move {
    right: 10px;
  }

  .chip--question {
    left: 50%;
    transform: translateX(-50%);
  }

  /* Over the bar while it is there, and over the name of what is chosen. */
  .atlas {
    --lift: 0px;
    --up: 112px;
  }

  .atlas--nobar,
  .atlas--practising {
    --up: 0px;
  }

  .atlas--named {
    --lift: 58px;
  }

  .atlas--named.atlas--nobar {
    --lift: 88px;
  }

  .atlas--named .chip--bar,
  .atlas--named .chip--move {
    bottom: calc(10px + var(--up) + var(--lift) + env(safe-area-inset-bottom, 0px));
  }

  .named {
    position: absolute;
    z-index: 6;
    right: 10px;
    bottom: calc(92px + env(safe-area-inset-bottom, 0px));
    left: 10px;
    display: flex;
    align-items: center;
    gap: 4px;
    max-width: 460px;
    margin: 0 auto;
    padding: 4px 4px 4px 14px;
    border: 1px solid var(--rojo);
    border-radius: 14px;
    background: var(--rosa-t);
    box-shadow: var(--shadow);
    font-size: 15px;
    line-height: 1.2;
  }

  .atlas--nobar .named {
    bottom: calc(34px + env(safe-area-inset-bottom, 0px));
  }

  .named b {
    flex: 1;
    min-width: 0;
    overflow-wrap: break-word;
  }

  .named .named__back {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    margin-left: -10px;
    padding: 0;
  }

  .named__back svg {
    width: 22px;
    height: 22px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .named button {
    min-height: 44px;
    padding: 0 8px;
    color: var(--rojo-osc);
    font-size: 14px;
    font-weight: 700;
  }

  .atlas__move {
    right: 10px;
    bottom: calc(10px + var(--up) + var(--lift) + env(safe-area-inset-bottom, 0px));
    left: auto;
    padding: 0;
  }

  .atlas__sex {
    position: absolute;
    z-index: 5;
    bottom: calc(122px + var(--lift) + env(safe-area-inset-bottom, 0px));
    left: 10px;
    box-shadow: var(--shadow);
  }

  .credit {
    right: 0;
    bottom: calc(60px + env(safe-area-inset-bottom, 0px));
    left: 0;
    padding: 0 10px 4px;
  }

  .atlas--nobar .credit {
    bottom: env(safe-area-inset-bottom, 0px);
  }

  .bar {
    position: absolute;
    z-index: 11;
    inset: auto 0 0;
    display: flex;
    gap: 4px;
    padding: 5px 6px calc(5px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--linea);
    background: #fff;
  }

  .bar button {
    position: relative;
    flex: 1;
    min-height: 48px;
    border-radius: 10px;
    color: var(--gris-ink);
    font-size: 14px;
    font-weight: 600;
  }

  .bar .bar__hide {
    display: grid;
    flex: 0 0 40px;
    place-items: center;
  }

  .bar button[aria-expanded='true'] {
    background: var(--marcador);
    color: var(--rojo-osc);
  }
}

@media (prefers-reduced-motion: reduce) {
  .panel,
  .dock {
    transition: none;
  }
}
</style>
