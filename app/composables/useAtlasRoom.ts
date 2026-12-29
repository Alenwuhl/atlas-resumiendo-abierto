import { computed, onMounted, ref } from 'vue'
import {
  type Area,
  against,
  barAt,
  type Edge,
  HOME,
  isUpright,
  PARTS,
  type Part,
  type Place,
  placeFor,
  type Room,
  readRoom,
  writeRoom,
} from '~/utils/anatomia/room'

const EDGE_NAMES: Record<Edge, string> = {
  top: 'arriba',
  right: 'a la derecha',
  bottom: 'abajo',
  left: 'a la izquierda',
}
const DOUBLE_TAP_MS = 350

/** What the reader put away and where they left the bar, remembered in this browser. */
export function useAtlasRoom(settled: () => void) {
  const store = () => window.localStorage
  const room = ref<Room>({ closed: [], bar: HOME })
  onMounted(() => {
    room.value = readRoom(store)
  })
  function keep(next: Partial<Room>) {
    room.value = { ...room.value, ...next }
    writeRoom(store, room.value)
  }

  const isClosed = (part: Part) => room.value.closed.includes(part)
  const setClosed = (parts: readonly Part[], closed: boolean) =>
    keep({
      closed: PARTS.filter((p) => (parts.includes(p) ? closed : room.value.closed.includes(p))),
    })

  /* ---------- the bar ---------- */

  const area = ref<Area>({ left: 0, top: 0, right: 0, bottom: 0 })
  const size = ref({ w: 0, h: 0 })
  /** Put away at the bottom, its button goes to the corner: in the middle are the feet. */
  const place = computed<Place>(() =>
    isClosed('dock') && room.value.bar.edge === 'bottom' ? against('bottom', 0) : room.value.bar,
  )
  const at = computed(() => barAt(place.value, size.value, area.value))
  const news = ref('')
  const dragging = ref(false)

  function moveTo(bar: Place) {
    keep({ bar })
    news.value = bar.edge ? `Barra ${EDGE_NAMES[bar.edge]}` : 'Barra suelta'
    settled()
  }

  let from: { x: number; y: number; bar: Place } | null = null
  let lastTap = 0

  function grab(event: PointerEvent) {
    if (event.button !== 0) return
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    from = { x: event.clientX, y: event.clientY, bar: room.value.bar }
  }
  function drag(event: PointerEvent) {
    if (!from) return
    if (!dragging.value && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) return
    const handle = event.currentTarget as HTMLElement
    const bar = handle.closest<HTMLElement>('[data-bar]')
    const box = bar?.offsetParent?.getBoundingClientRect()
    if (!bar || !box) return
    dragging.value = true
    const [own, held] = [bar.getBoundingClientRect(), handle.getBoundingClientRect()]
    room.value = {
      ...room.value,
      bar: placeFor(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        { x: held.x + held.width / 2 - own.x, y: held.y + held.height / 2 - own.y },
        { w: own.width, h: own.height },
        area.value,
        room.value.bar.edge,
      ),
    }
  }
  function drop(event: PointerEvent) {
    if (!from) return
    from = null
    if (dragging.value) {
      dragging.value = false
      moveTo(room.value.bar)
    } else if (event.timeStamp - lastTap < DOUBLE_TAP_MS) moveTo(HOME)
    else lastTap = event.timeStamp
  }
  function cancel() {
    if (from) room.value = { ...room.value, bar: from.bar }
    from = null
    dragging.value = false
  }

  /** Arrows take it to an edge; with shift, a little at a time. */
  function key(event: KeyboardEvent) {
    const steps: Record<string, [Edge, number, number]> = {
      ArrowLeft: ['left', -0.1, 0],
      ArrowRight: ['right', 0.1, 0],
      ArrowUp: ['top', 0, -0.1],
      ArrowDown: ['bottom', 0, 0.1],
    }
    const step = steps[event.key]
    if (event.key !== 'Home' && !step) return
    event.preventDefault()
    if (!step) return moveTo(HOME)
    const [edge, dx, dy] = step
    if (!event.shiftKey) return moveTo(against(edge))
    const { edge: now, x, y } = room.value.bar
    const on = (n: number) => Math.max(0, Math.min(1, n))
    const stays = now && (isUpright(now) ? dy !== 0 : dx !== 0)
    moveTo({ edge: stays ? now : null, x: on(x + dx), y: on(y + dy) })
  }

  return {
    isClosed,
    setClosed,
    area,
    size,
    place,
    at,
    news,
    dragging,
    grip: {
      pointerdown: grab,
      pointermove: drag,
      pointerup: drop,
      pointercancel: cancel,
      keydown: key,
    },
  }
}
