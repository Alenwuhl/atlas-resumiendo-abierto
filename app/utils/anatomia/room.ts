import { z } from 'zod'

/** What can be put away to see the body bigger, each on its own. */
export const PARTS = ['systems', 'panel', 'search', 'move', 'dock'] as const
export type Part = (typeof PARTS)[number]

export type Edge = 'top' | 'right' | 'bottom' | 'left'
/** Where the bar is: against an edge or loose, and how far along the room it has, 0 to 1. */
export interface Place {
  edge: Edge | null
  x: number
  y: number
}
export const HOME: Place = { edge: 'bottom', x: 0.5, y: 1 }

export interface Room {
  closed: Part[]
  bar: Place
}

const share = z.number().min(0).max(1)
const saved = z.object({
  closed: z.array(z.enum(PARTS)).catch([]),
  bar: z
    .object({ edge: z.enum(['top', 'right', 'bottom', 'left']).nullable(), x: share, y: share })
    .catch(HOME),
})
const KEY = 'resumiendo.atlas.lugar'

export function readRoom(store: () => Storage): Room {
  try {
    return saved.parse(JSON.parse(store().getItem(KEY) ?? '{}'))
  } catch {
    return { closed: [], bar: HOME }
  }
}
/** Best effort: without storage it lasts as long as the page. */
export function writeRoom(store: () => Storage, room: Room) {
  try {
    store().setItem(KEY, JSON.stringify(room))
  } catch {
    // Private mode or no space.
  }
}

/** The area the bar can move in, free of panels and of the search field. */
export interface Area {
  left: number
  top: number
  right: number
  bottom: number
}
interface Size {
  w: number
  h: number
}
const within = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/** Always whole inside the area, whatever its size is now. */
export function barAt({ x, y }: Place, size: Size, area: Area) {
  return {
    left: area.left + x * Math.max(0, area.right - area.left - size.w),
    top: area.top + y * Math.max(0, area.bottom - area.top - size.h),
  }
}

export const isUpright = (edge: Edge | null) => edge === 'left' || edge === 'right'

/** Along an edge, `along` is the part of it that is free to choose. */
export const against = (edge: Edge, along = 0.5): Place =>
  isUpright(edge)
    ? { edge, x: edge === 'left' ? 0 : 1, y: along }
    : { edge, x: along, y: edge === 'top' ? 0 : 1 }

/** How near an edge the pointer has to get. */
const PULL = 52

/**
 * Where the bar goes with the pointer there. It holds on to the edge it is against, so moving
 * along a corner doesn't make it jump.
 */
export function placeFor(
  pointer: { x: number; y: number },
  grip: { x: number; y: number },
  size: Size,
  area: Area,
  now: Edge | null,
): Place {
  const away: Record<Edge, number> = {
    left: pointer.x - area.left,
    right: area.right - pointer.x,
    top: pointer.y - area.top,
    bottom: area.bottom - pointer.y,
  }
  const along = (at: number, from: number, room: number) =>
    room > 0 ? within((at - from) / room, 0, 1) : 0.5
  const x = along(pointer.x - grip.x, area.left, area.right - area.left - size.w)
  const y = along(pointer.y - grip.y, area.top, area.bottom - area.top - size.h)
  const near = (edge: Edge) => away[edge] < PULL
  const edge =
    now && near(now)
      ? now
      : (['left', 'right', 'top', 'bottom'] as const)
          .filter(near)
          .sort((a, b) => away[a] - away[b])[0]
  return edge ? against(edge, isUpright(edge) ? y : x) : { edge: null, x, y }
}
