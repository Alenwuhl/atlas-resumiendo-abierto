/** How deep inside is deep enough, in pixels. Past this, closer to the middle wins. */
const DEEP = 6

/**
 * The best pixel of a shape for a line to end on: well inside it, and as close to
 * the middle of it as that allows. The middle alone won't do: in a ring or an arch
 * it falls outside. Null when there is no shape.
 */
export function bestPoint(
  width: number,
  height: number,
  inside: (x: number, y: number) => boolean,
): { x: number; y: number } | null {
  const depth = new Uint8Array(width * height)
  let count = 0
  let sumX = 0
  let sumY = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue
      const before = Math.min(
        x ? (depth[y * width + x - 1] ?? 0) : 0,
        y ? (depth[(y - 1) * width + x] ?? 0) : 0,
      )
      depth[y * width + x] = Math.min(DEEP, before + 1)
      count++
      sumX += x
      sumY += y
    }
  }
  if (!count) return null
  const middleX = sumX / count
  const middleY = sumY / count
  let best = { x: 0, y: 0 }
  let bestDepth = 0
  let bestAway = Number.POSITIVE_INFINITY
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const at = y * width + x
      if (!depth[at]) continue
      const after = Math.min(
        x < width - 1 ? (depth[at + 1] ?? 0) : 0,
        y < height - 1 ? (depth[at + width] ?? 0) : 0,
      )
      const own = Math.min(depth[at] ?? 0, after + 1)
      depth[at] = own
      const away = (x - middleX) ** 2 + (y - middleY) ** 2
      if (own > bestDepth || (own === bestDepth && away < bestAway)) {
        best = { x, y }
        bestDepth = own
        bestAway = away
      }
    }
  }
  return best
}
