import type { Bounds, Vec3 } from './types'

/**
 * How far every place around something is from it: a box of little cubes, each with its distance
 * to the surface. Inside is zero. It tells which stretch of a long vessel runs next to an organ.
 */
export interface Field {
  /** The middle of the first cube. */
  from: Vec3
  step: number
  size: Vec3
  /** Metres, x fastest and z slowest. */
  away: Float32Array
}

const FAR = 1e9

/** Squared distance to the nearest mark along one line (Felzenszwalb and Huttenlocher). */
function sweep(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -FAR
  z[1] = FAR
  for (let q = 1; q < n; q++) {
    const at = (p: number) =>
      ((f[q] as number) + q * q - ((f[p] as number) + p * p)) / (2 * q - 2 * p)
    let s = at(v[k] as number)
    while (k > 0 && s <= (z[k] as number)) s = at(v[--k] as number)
    if (s <= (z[k] as number)) s = z[k] as number
    v[++k] = q
    z[k] = s
    z[k + 1] = FAR
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while ((z[k + 1] as number) < q) k++
    const p = v[k] as number
    d[q] = (q - p) ** 2 + (f[p] as number)
  }
}

/**
 * `triangles` calls back with each corner of each triangle, in metres. `margin` is how far around
 * it is known, and `cubes` about how many there are at most.
 */
export function distanceField(
  { min, max }: Bounds,
  triangles: (add: (a: Vec3, b: Vec3, c: Vec3) => void) => void,
  { margin, cubes, finest }: { margin: number; cubes: number; finest: number },
): Field {
  const span = [0, 1, 2].map((q) => (max[q] as number) - (min[q] as number) + 2 * margin) as Vec3
  const step = Math.max(finest, Math.cbrt((span[0] * span[1] * span[2]) / cubes))
  const from = min.map((v) => v - margin) as Vec3
  const size = span.map((s) => Math.ceil(s / step) + 1) as Vec3
  const [nx, ny, nz] = size
  const marks = new Uint8Array(nx * ny * nz)
  const mark = (x: number, y: number, z: number) => {
    const i = Math.round((x - from[0]) / step)
    const j = Math.round((y - from[1]) / step)
    const k = Math.round((z - from[2]) / step)
    marks[(k * ny + j) * nx + i] = 1
  }
  triangles((a, b, c) => {
    const long = Math.max(
      Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]),
      Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]),
    )
    const n = Math.max(1, Math.ceil(long / (step * 0.7)))
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const [u, v] = [i / n, j / n]
        const w = 1 - u - v
        mark(
          a[0] * w + b[0] * u + c[0] * v,
          a[1] * w + b[1] * u + c[1] * v,
          a[2] * w + b[2] * u + c[2] * v,
        )
      }
  })
  fillInside(marks, size)

  const total = nx * ny * nz
  const squared = new Float32Array(total)
  for (let i = 0; i < total; i++) squared[i] = marks[i] ? 0 : FAR
  const most = Math.max(nx, ny, nz)
  const [f, d, v, z] = [
    new Float64Array(most),
    new Float64Array(most),
    new Int32Array(most),
    new Float64Array(most + 1),
  ]
  const along = (n: number, stride: number, starts: (run: (at: number) => void) => void) =>
    starts((at) => {
      for (let q = 0; q < n; q++) f[q] = squared[at + q * stride] as number
      sweep(f, n, d, v, z)
      for (let q = 0; q < n; q++) squared[at + q * stride] = d[q] as number
    })
  along(nx, 1, (run) => {
    for (let at = 0; at < total; at += nx) run(at)
  })
  along(ny, nx, (run) => {
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) run(k * nx * ny + i)
  })
  along(nz, nx * ny, (run) => {
    for (let at = 0; at < nx * ny; at++) run(at)
  })
  for (let i = 0; i < total; i++) squared[i] = Math.sqrt(squared[i] as number) * step
  return { from, step, size, away: squared }
}

/** What can't be reached from outside is inside. */
function fillInside(marks: Uint8Array, [nx, ny, nz]: Vec3) {
  const OUT = 2
  const queue = new Int32Array(marks.length)
  let end = 0
  const reach = (at: number) => {
    if (marks[at]) return
    marks[at] = OUT
    queue[end++] = at
  }
  reach(0)
  for (let start = 0; start < end; start++) {
    const at = queue[start] as number
    const i = at % nx
    const j = Math.floor(at / nx) % ny
    const k = Math.floor(at / (nx * ny))
    if (i > 0) reach(at - 1)
    if (i < nx - 1) reach(at + 1)
    if (j > 0) reach(at - nx)
    if (j < ny - 1) reach(at + nx)
    if (k > 0) reach(at - nx * ny)
    if (k < nz - 1) reach(at + nx * ny)
  }
  for (let i = 0; i < marks.length; i++) marks[i] = marks[i] === OUT ? 0 : 1
}

/** How far a point is. Past the box, more than anything counts. */
export function awayFrom({ from, step, size, away }: Field, [x, y, z]: Vec3): number {
  const i = Math.round((x - from[0]) / step)
  const j = Math.round((y - from[1]) / step)
  const k = Math.round((z - from[2]) / step)
  if (i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2]) return FAR
  return away[(k * size[1] + j) * size[0] + i] as number
}
