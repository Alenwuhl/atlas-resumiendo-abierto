import type { ModelEntry, Vec3 } from './types'

/**
 * Takes the shared geometry, which is a man's, to the proportions of the female
 * body: a grid of displacements over the right half, mirrored for the left.
 * The organs and the skin of the female file already come in that body.
 */
export interface ShapeGrid {
  /** First node, in metres. The last one across is the midline. */
  from: Vec3
  step: number
  size: Vec3
  /** Metres per unit of `offsets`. */
  scale: number
  /** Three per node, x slowest and z fastest. */
  offsets: Int16Array
}

export interface Shape {
  positions: Uint16Array
  normals: Int8Array
}

type Span = Pick<ModelEntry, 'side' | 'vertices'>

const SCALE = 1.75 / 65535
const ORIGIN: Vec3 = [0.875, 0.02, 0.875]
/** How far apart the surface is sampled to turn its normals. */
const TANGENT = 0.002
/**
 * Between the thighs the two halves of the grid part ways, which would tear what
 * lies on the midline, like the coccyx. Within this distance they come together.
 */
const SEAM = 0.03

/** 1 the right half, -1 the left one, 0 whichever each vertex is on. */
type Half = 1 | -1 | 0
const halfOf = (side: Span['side']): Half => (side === '' ? 0 : side === 'l' ? -1 : 1)

export function displacement(grid: ShapeGrid) {
  const { offsets, from, step, size, scale } = grid
  const [nx, ny, nz] = size
  const clamp = (v: number, first: number, count: number) =>
    Math.min(count - 1.0001, Math.max(0, (v - first) / step))
  const found: Vec3 = [0, 0, 0]
  function read(x: number, y: number, z: number) {
    const fx = clamp(x, from[0], nx)
    const fy = clamp(y, from[1], ny)
    const fz = clamp(z, from[2], nz)
    const [i, j, k] = [Math.floor(fx), Math.floor(fy), Math.floor(fz)]
    const [a, b, c] = [fx - i, fy - j, fz - k]
    found[0] = found[1] = found[2] = 0
    for (let corner = 0; corner < 8; corner++) {
      const [di, dj, dk] = [corner & 1, (corner >> 1) & 1, corner >> 2]
      const weight = (di ? a : 1 - a) * (dj ? b : 1 - b) * (dk ? c : 1 - c) * scale
      const at = (((i + di) * ny + j + dj) * nz + k + dk) * 3
      found[0] += weight * (offsets[at] ?? 0)
      found[1] += weight * (offsets[at + 1] ?? 0)
      found[2] += weight * (offsets[at + 2] ?? 0)
    }
  }
  /** Where a point of the shared body goes, written in `out`. */
  return (x: number, y: number, z: number, half: Half, out: Vec3): Vec3 => {
    const mirror = half || (x > 0 ? -1 : 1)
    const right = x * mirror
    let seam = 0
    if (half === 0 && right > -SEAM) {
      read(0, y, z)
      seam = found[0] * (1 + right / SEAM)
    }
    read(right, y, z)
    out[0] = (right + found[0] - seam) * mirror
    out[1] = y + found[1]
    out[2] = z + found[2]
    return out
  }
}

/** New positions and normals, in the format they came in. */
export function reshape(
  positions: Uint16Array,
  normals: Int8Array,
  spans: Span[],
  grid: ShapeGrid,
): Shape {
  const move = displacement(grid)
  const out: Shape = { positions: positions.slice(), normals: normals.slice() }
  const p: Vec3 = [0, 0, 0]
  const a: Vec3 = [0, 0, 0]
  const b: Vec3 = [0, 0, 0]
  for (const { side, vertices } of spans) {
    const half = halfOf(side)
    const end = (vertices[0] + vertices[1]) * 3
    for (let i = vertices[0] * 3; i < end; i += 3) {
      const x = (positions[i] ?? 0) * SCALE - ORIGIN[0]
      const y = (positions[i + 1] ?? 0) * SCALE - ORIGIN[1]
      const z = (positions[i + 2] ?? 0) * SCALE - ORIGIN[2]
      move(x, y, z, half, p)
      for (const q of [0, 1, 2] as const) {
        const packed = Math.round((p[q] + ORIGIN[q]) / SCALE)
        out.positions[i + q] = Math.min(65535, Math.max(0, packed))
      }

      let nx = normals[i] ?? 0
      let ny = normals[i + 1] ?? 0
      let nz = normals[i + 2] ?? 0
      const length = Math.hypot(nx, ny, nz)
      if (!length) continue
      nx /= length
      ny /= length
      nz /= length
      // Two tangents, taken to the new body, and their cross product.
      let [tx, ty, tz] = Math.abs(ny) < 0.9 ? [nz, 0, -nx] : [0, -nz, ny]
      const span = Math.hypot(tx, ty, tz)
      tx /= span
      ty /= span
      tz /= span
      const ux = ny * tz - nz * ty
      const uy = nz * tx - nx * tz
      const uz = nx * ty - ny * tx
      // Sampled on its own side of the body: the other one is a mirror image.
      const outwards = x > 0 ? 1 : -1
      const h = (x + tx * TANGENT) * outwards < 0 ? -TANGENT : TANGENT
      const g = (x + ux * TANGENT) * outwards < 0 ? -TANGENT : TANGENT
      move(x + tx * h, y + ty * h, z + tz * h, half, a)
      move(x + ux * g, y + uy * g, z + uz * g, half, b)
      for (const q of [0, 1, 2] as const) {
        a[q] = (a[q] - p[q]) / h
        b[q] = (b[q] - p[q]) / g
      }
      const cx = a[1] * b[2] - a[2] * b[1]
      const cy = a[2] * b[0] - a[0] * b[2]
      const cz = a[0] * b[1] - a[1] * b[0]
      const unit = 127 / (Math.hypot(cx, cy, cz) || 1)
      out.normals[i] = Math.round(cx * unit)
      out.normals[i + 1] = Math.round(cy * unit)
      out.normals[i + 2] = Math.round(cz * unit)
    }
  }
  return out
}
