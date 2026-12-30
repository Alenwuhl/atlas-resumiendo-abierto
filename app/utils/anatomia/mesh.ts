import type { SystemGeometry } from './binary'

/**
 * The mesh codec behind the `.bin` files. Nothing is lost: every triangle comes back with the
 * same three vertices and the same values. What changes is the order they are listed in.
 *
 * It walks each structure's surface from triangle to triangle, so most of them cost a couple of
 * bits instead of three numbers. A vertex is written as how far it falls from where its
 * neighbours say it should be, and its normal as how far it is from the one its triangles give.
 * What is left goes through an adaptive range coder.
 */

/** How many vertices and indices each structure has, one after another. */
export type Span = readonly [vertices: number, indices: number]

/* ---------- the range coder ---------- */

const HALF = 1 << 15
/** Two estimates of each bit, one quick and one steady: their middle beats either. */
class Odds {
  readonly quick: Uint16Array
  readonly slow: Uint16Array
  constructor(size: number) {
    this.quick = new Uint16Array(size).fill(HALF)
    this.slow = new Uint16Array(size).fill(HALF)
  }
}

interface Coder {
  /** Writes the bit, or ignores it and returns the one that was written. */
  bit(odds: Odds, at: number, value: number): number
  raw(count: number, value: number): number
}

/** Carries go back over what is written, so the output is kept whole until the end. */
class Writer implements Coder {
  private out = new Uint8Array(1 << 16)
  private length = 0
  private low = 0
  private range = 0xffffffff

  bit(odds: Odds, at: number, value: number) {
    const quick = odds.quick[at] as number
    const slow = odds.slow[at] as number
    const bound = (this.range >>> 16) * (((quick + slow) >>> 1) | 1)
    if (value) {
      this.range = bound
      odds.quick[at] = quick + ((65535 - quick) >> 4)
      odds.slow[at] = slow + ((65535 - slow) >> 7)
    } else {
      this.low += bound
      this.range -= bound
      odds.quick[at] = quick - (quick >> 4)
      odds.slow[at] = slow - (slow >> 7)
    }
    this.settle()
    return value
  }

  raw(count: number, value: number) {
    for (let i = count - 1; i >= 0; i--) {
      const half = this.range >>> 1
      if ((value >>> i) & 1) this.range = half
      else {
        this.low += half
        this.range -= half
      }
      this.settle()
    }
    return value
  }

  private settle() {
    if (this.low > 0xffffffff) {
      this.low -= 0x100000000
      let i = this.length - 1
      while (this.out[i] === 255) this.out[i--] = 0
      this.out[i] = (this.out[i] as number) + 1
    }
    while (this.range < 0x1000000) {
      this.push(this.low >>> 24)
      this.low = (this.low << 8) >>> 0
      this.range = (this.range << 8) >>> 0
    }
  }

  private push(byte: number) {
    if (this.length === this.out.length) {
      const more = new Uint8Array(this.length * 2)
      more.set(this.out)
      this.out = more
    }
    this.out[this.length++] = byte
  }

  finish() {
    for (let i = 0; i < 4; i++) {
      this.push(this.low >>> 24)
      this.low = (this.low << 8) >>> 0
    }
    return this.out.slice(0, this.length)
  }
}

class Reader implements Coder {
  private at = 4
  private code: number
  private range = 0xffffffff

  constructor(private readonly bytes: Uint8Array) {
    const [a = 0, b = 0, c = 0, d = 0] = bytes
    this.code = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
  }

  bit(odds: Odds, at: number) {
    const quick = odds.quick[at] as number
    const slow = odds.slow[at] as number
    const bound = (this.range >>> 16) * (((quick + slow) >>> 1) | 1)
    let value = 0
    if (this.code < bound) {
      value = 1
      this.range = bound
      odds.quick[at] = quick + ((65535 - quick) >> 4)
      odds.slow[at] = slow + ((65535 - slow) >> 7)
    } else {
      this.code -= bound
      this.range -= bound
      odds.quick[at] = quick - (quick >> 4)
      odds.slow[at] = slow - (slow >> 7)
    }
    while (this.range < 0x1000000) this.next()
    return value
  }

  raw(count: number) {
    let value = 0
    for (let i = 0; i < count; i++) {
      const half = this.range >>> 1
      if (this.code < half) {
        value = (value << 1) | 1
        this.range = half
      } else {
        value <<= 1
        this.code -= half
        this.range -= half
      }
      while (this.range < 0x1000000) this.next()
    }
    return value
  }

  /** Past the end there are only zeros: a cut file is noticed before, by its checksum. */
  private next() {
    this.code = ((this.code << 8) | (this.bytes[this.at++] ?? 0)) >>> 0
    this.range = (this.range << 8) >>> 0
  }
}

/* ---------- numbers ---------- */

const CLASSES = 18
/** Whole numbers near zero: how many bits it has, its sign, and then the bits. */
class Near {
  private readonly size: Odds
  private readonly sign: Odds
  private readonly top: Odds
  /** Bits of the last one. */
  bits = 0

  constructor(contexts: number) {
    this.size = new Odds(contexts * CLASSES)
    this.sign = new Odds(contexts)
    this.top = new Odds(CLASSES * 8)
  }

  code(coder: Coder, context: number, value: number): number {
    const size = value < 0 ? -value : value
    const wanted = 32 - Math.clz32(size)
    const from = context * CLASSES
    let bits = 0
    while (bits < CLASSES - 1 && coder.bit(this.size, from + bits, wanted > bits ? 1 : 0)) bits++
    this.bits = bits
    if (!bits) return 0
    const minus = coder.bit(this.sign, context, value < 0 ? 1 : 0)
    let out = 1
    let left = bits - 1
    for (let depth = 1; depth < 4 && left; left--, depth++) {
      const bit = (size >>> (left - 1)) & 1
      const known = depth === 1 ? 1 : depth === 2 ? 2 + (out & 1) : 4 + (out & 3)
      out = (out << 1) | coder.bit(this.top, bits * 8 + known, bit)
    }
    if (left) out = (out << left) | coder.raw(left, size & ((1 << left) - 1))
    return minus ? -out : out
  }
}

/* ---------- the walk ---------- */

const NEW = 0
const NEXT = 1
const PREVIOUS = 2
const NONE = 3
const OTHER = 4

const wrap16 = (v: number) => (v << 16) >> 16
const wrap8 = (v: number) => (v << 24) >> 24
const clamp = (v: number, most: number) => (v < 0 ? 0 : v > most ? most : v)

/**
 * One structure after another, forwards or backwards: the same steps write and read, so they
 * can't disagree. `from` is what is being written, or null when reading.
 */
function walk(
  coder: Coder,
  spans: readonly Span[],
  out: SystemGeometry,
  from: SystemGeometry | null,
) {
  const most = spans.reduce((n, [v]) => Math.max(n, v), 0)
  const mostTriangles = spans.reduce((n, [, i]) => Math.max(n, i / 3), 0)

  const empty = new Odds(1)
  const step = new Odds(5 * 64 * 4)
  const known = new Odds(3)
  const far = new Near(1)
  const place = new Near(3 * 10 * 18)
  const slope = new Near(3 * 9 * 8)
  const mark = new Near(2 * 9 * 3)

  // The edges of what is already walked, each next to the following one around the hole.
  const size = mostTriangles * 3 + 8
  const [edgeFrom, edgeTo, edgeOpposite, edgeNext, edgePrevious] = Array.from(
    { length: 5 },
    () => new Int32Array(size),
  ) as [Int32Array, Int32Array, Int32Array, Int32Array, Int32Array]
  const alive = new Uint8Array(size)
  const gates = new Int32Array(size)
  const edgeAt = new Int32Array(most)
  const valence = new Uint8Array(most)
  /** How far the guess fell in each vertex: it is much the same nearby. */
  const rough = new Uint8Array(most)
  const sums = new Float64Array(most * 3)

  let vertexBase = 0
  let indexBase = 0
  for (const [vertices, indices] of spans) {
    const source = from && new Source(from, vertexBase, vertices, indexBase, indices)
    // What is closed leaves the server as zeros.
    if (coder.bit(empty, 0, source?.empty ? 1 : 0)) {
      vertexBase += vertices
      indexBase += indices
      continue
    }
    const { positions, normals, extras, indices: triangles } = out
    let count = 0
    let edges = 0
    let open = 0
    let previous = 0
    let written = 0
    valence.fill(0, 0, vertices)
    edgeAt.fill(-1, 0, vertices)
    sums.fill(0, 0, vertices * 3)

    /** Writes or reads the next vertex, guessed at x, y, z, near two others. */
    const vertex = (x: number, y: number, z: number, a: number, b: number) => {
      const at = (vertexBase + count) * 3
      const old = source ? source.take() * 3 : 0
      const near = (((rough[a] as number) + (rough[b] as number) + 1) >> 1) >> 1
      let last = 0
      let worst = 0
      for (let q = 0; q < 3; q++) {
        const guess = clamp(q === 0 ? x : q === 1 ? y : z, 65535)
        const off = source && from ? wrap16((from.positions[old + q] as number) - guess) : 0
        const got = place.code(coder, (q * 10 + Math.min(near, 9)) * 18 + last, off)
        positions[at + q] = guess + got
        last = place.bits
        worst = Math.max(worst, last)
      }
      rough[count] = worst
      for (let q = 0; q < 2; q++) {
        const [ea, eb] = [
          extras[(vertexBase + a) * 2 + q] as number,
          extras[(vertexBase + b) * 2 + q] as number,
        ]
        const guess = count ? (ea + eb + 1) >> 1 : 0
        const apart = Math.min(8, 32 - Math.clz32(Math.abs(ea - eb)))
        const flat = guess === 0 ? 0 : guess === 255 ? 1 : 2
        const off = source && from ? wrap8((from.extras[(old / 3) * 2 + q] as number) - guess) : 0
        extras[(vertexBase + count) * 2 + q] =
          guess + mark.code(coder, (q * 9 + apart) * 3 + flat, off)
      }
      return count++
    }
    const at = (v: number, q: number) => positions[(vertexBase + v) * 3 + q] as number
    const triangle = (a: number, b: number, c: number) => {
      triangles[indexBase + written++] = a
      triangles[indexBase + written++] = b
      triangles[indexBase + written++] = c
      valence[a] = (valence[a] as number) + 1
      valence[b] = (valence[b] as number) + 1
      valence[c] = (valence[c] as number) + 1
      const [x, y, z] = [at(a, 0), at(a, 1), at(a, 2)]
      const [ux, uy, uz] = [at(b, 0) - x, at(b, 1) - y, at(b, 2) - z]
      const [vx, vy, vz] = [at(c, 0) - x, at(c, 1) - y, at(c, 2) - z]
      const nx = uy * vz - uz * vy
      const ny = uz * vx - ux * vz
      const nz = ux * vy - uy * vx
      for (const v of [a, b, c]) {
        sums[v * 3] = (sums[v * 3] as number) + nx
        sums[v * 3 + 1] = (sums[v * 3 + 1] as number) + ny
        sums[v * 3 + 2] = (sums[v * 3 + 2] as number) + nz
      }
    }
    const edge = (a: number, b: number, opposite: number) => {
      const e = edges++
      edgeFrom[e] = a
      edgeTo[e] = b
      edgeOpposite[e] = opposite
      alive[e] = 1
      edgeAt[a] = e
      return e
    }
    const link = (a: number, b: number) => {
      edgeNext[a] = b
      edgePrevious[b] = a
    }
    /** An edge and the one that comes straight back: there is no hole left between them. */
    const close = (e: number) => {
      const next = edgeNext[e] as number
      if (next === e || edgeTo[next] !== edgeFrom[e]) return
      const [before, after] = [edgePrevious[e] as number, edgeNext[next] as number]
      alive[e] = 0
      alive[next] = 0
      if (before !== next) link(before, after)
    }

    while (written < indices) {
      // A new patch: its first triangle says its three vertices.
      const start = source?.start() ?? null
      const corners = [0, 0, 0]
      for (let k = 0; k < 3; k++) {
        const wanted = start ? source?.known(start[k] as number) : undefined
        if (coder.bit(known, k, wanted !== undefined ? 1 : 0)) {
          corners[k] = count - 1 - far.code(coder, 0, wanted === undefined ? 0 : count - 1 - wanted)
        } else {
          source?.meet(start?.[k] as number)
          const by = k ? (corners[k - 1] as number) : Math.max(0, count - 1)
          corners[k] = count
            ? vertex(at(by, 0), at(by, 1), at(by, 2), by, by)
            : vertex(32768, 32768, 32768, 0, 0)
        }
      }
      const [a, b, c] = corners as [number, number, number]
      triangle(a, b, c)
      const [ab, bc, ca] = [edge(a, b, c), edge(b, c, a), edge(c, a, b)]
      link(ab, bc)
      link(bc, ca)
      link(ca, ab)
      open = 0
      gates[open++] = ca
      gates[open++] = bc
      gates[open++] = ab

      while (open) {
        const gate = gates[--open] as number
        if (!alive[gate]) continue
        const [u, v] = [edgeFrom[gate] as number, edgeTo[gate] as number]
        const [before, after] = [edgePrevious[gate] as number, edgeNext[gate] as number]
        const [ahead, behind] = [edgeTo[after] as number, edgeFrom[before] as number]
        const third = source ? source.across(v, u) : -1
        const met = third < 0 ? undefined : source?.known(third)
        const wanted =
          third < 0
            ? NONE
            : met === undefined
              ? NEW
              : met === ahead
                ? NEXT
                : met === behind
                  ? PREVIOUS
                  : OTHER
        const context =
          (previous * 64 +
            Math.min(valence[u] as number, 7) * 8 +
            Math.min(valence[v] as number, 7)) *
          4
        let kind = NEW
        if (coder.bit(step, context, wanted === NEW ? 1 : 0)) kind = NEW
        else if (coder.bit(step, context + 1, wanted === NEXT ? 1 : 0)) kind = NEXT
        else if (coder.bit(step, context + 2, wanted === PREVIOUS ? 1 : 0)) kind = PREVIOUS
        else kind = coder.bit(step, context + 3, wanted === NONE ? 1 : 0) ? NONE : OTHER
        previous = kind
        if (kind === NONE) continue

        let w = 0
        if (kind === NEW) {
          source?.meet(third)
          const o = edgeOpposite[gate] as number
          w = vertex(
            at(u, 0) + at(v, 0) - at(o, 0),
            at(u, 1) + at(v, 1) - at(o, 1),
            at(u, 2) + at(v, 2) - at(o, 2),
            u,
            v,
          )
        } else if (kind === NEXT) w = ahead
        else if (kind === PREVIOUS) w = behind
        else w = count - 1 - far.code(coder, 0, met === undefined ? 0 : count - 1 - met)
        triangle(v, u, w)
        alive[gate] = 0

        if (kind === NEXT) {
          alive[after] = 0
          const e = edge(u, w, v)
          const rest = edgeNext[after] as number
          link(before === after ? e : before, e)
          link(e, rest === gate ? e : rest)
          gates[open++] = e
          close(e)
        } else if (kind === PREVIOUS) {
          alive[before] = 0
          const e = edge(w, v, u)
          const rest = edgePrevious[before] as number
          link(rest === gate ? e : rest, e)
          link(e, after === before ? e : after)
          gates[open++] = e
          close(e)
        } else {
          const touching = kind === OTHER ? (edgeAt[w] as number) : -1
          const one = edge(u, w, v)
          const two = edge(w, v, u)
          const splits =
            touching >= 0 && alive[touching] && edgeFrom[touching] === w && touching !== gate
          link(before, one)
          link(two, after)
          if (splits) {
            const rest = edgePrevious[touching] as number
            link(one, touching)
            link(rest, two)
          } else link(one, two)
          gates[open++] = one
          gates[open++] = two
        }
      }
    }
    // Vertices no triangle uses.
    while (count < vertices) {
      source?.meetLoose()
      const by = Math.max(0, count - 1)
      vertex(at(by, 0), at(by, 1), at(by, 2), by, by)
    }

    // With the whole surface there, the normals are nearly known.
    for (let v = 0; v < vertices; v++) {
      const old = source ? source.old(v) * 3 : 0
      const [sx, sy, sz] = [sums[v * 3], sums[v * 3 + 1], sums[v * 3 + 2]] as [
        number,
        number,
        number,
      ]
      const length = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1
      const guess = [
        Math.round((sx / length) * 127),
        Math.round((sy / length) * 127),
        Math.round((sz / length) * 127),
      ] as const
      const [gx, gy, gz] = guess.map(Math.abs) as [number, number, number]
      // The longest goes last: the other two all but say it.
      const longest = gx >= gy && gx >= gz ? 0 : gy >= gz ? 1 : 2
      const near = Math.min(rough[v] as number, 8)
      let left = 16129
      let last = 0
      for (let k = 0; k < 3; k++) {
        const q = (longest + 1 + k) % 3
        const hint =
          k < 2
            ? (guess[q] as number)
            : Math.round(Math.sqrt(Math.max(0, left))) * ((guess[q] as number) < 0 ? -1 : 1)
        const to = (vertexBase + v) * 3 + q
        const off = source && from ? wrap8((from.normals[old + q] as number) - hint) : 0
        const got = hint + slope.code(coder, (k * 9 + near) * 8 + Math.min(last, 7), off)
        normals[to] = got
        left -= wrap8(got) ** 2
        last = Math.max(last, slope.bits)
      }
    }
    vertexBase += vertices
    indexBase += indices
  }
}

/** The structure being written: which triangles are left, and the new number of each vertex. */
class Source {
  private readonly edges = new Map<number, number[]>()
  private readonly done: Uint8Array
  private readonly now: Int32Array
  private readonly order: number[] = []
  private next = 0
  private loose = 0
  readonly empty: boolean
  private readonly corners: Uint16Array

  constructor(
    from: SystemGeometry,
    private readonly base: number,
    vertices: number,
    first: number,
    count: number,
  ) {
    this.corners = from.indices.subarray(first, first + count)
    this.now = new Int32Array(vertices).fill(-1)
    this.done = new Uint8Array(count / 3)
    this.empty =
      this.corners.every((i) => i === 0) &&
      from.positions.subarray(base * 3, (base + vertices) * 3).every((v) => v === 0) &&
      from.normals.subarray(base * 3, (base + vertices) * 3).every((v) => v === 0) &&
      from.extras.subarray(base * 2, (base + vertices) * 2).every((v) => v === 0)
    if (this.empty) return
    for (let i = 0; i < count; i++) {
      const t = i - (i % 3)
      const key = this.key(this.corners[i] as number, this.corners[t + ((i + 1) % 3)] as number)
      const list = this.edges.get(key)
      if (list) list.push(i)
      else this.edges.set(key, [i])
    }
  }

  private key = (a: number, b: number) => a * 65536 + b
  /** The new number of a vertex, if it has one. */
  known(old: number) {
    const now = this.now[old] as number
    return now < 0 ? undefined : now
  }
  private met = 0
  meet(old: number) {
    this.met = old
  }
  meetLoose() {
    while ((this.now[this.loose] as number) >= 0) this.loose++
    this.met = this.loose
  }
  /** Give the one just met its number, and say where it was. */
  take() {
    this.now[this.met] = this.order.length
    this.order.push(this.met)
    return this.base + this.met
  }
  old(now: number) {
    return this.base + (this.order[now] as number)
  }
  start(): [number, number, number] {
    while (this.done[this.next]) this.next++
    const t = this.next * 3
    this.done[this.next] = 1
    return [this.corners[t], this.corners[t + 1], this.corners[t + 2]] as [number, number, number]
  }
  /** The third corner of a triangle left on the other side of an edge, by new numbers. */
  across(a: number, b: number): number {
    const found = this.edges.get(this.key(this.order[a] as number, this.order[b] as number))
    const i = found?.find((corner) => !this.done[(corner - (corner % 3)) / 3])
    if (i === undefined) return -1
    const t = i - (i % 3)
    this.done[t / 3] = 1
    return this.corners[t + ((i + 2) % 3)] as number
  }
}

const blank = (vertices: number, indices: number): SystemGeometry => ({
  positions: new Uint16Array(vertices * 3),
  indices: new Uint16Array(indices),
  normals: new Int8Array(vertices * 3),
  extras: new Uint8Array(vertices * 2),
})
const totals = (spans: readonly Span[]) =>
  spans.reduce(([v, i], span) => [v + span[0], i + span[1]] as [number, number], [0, 0] as [
    number,
    number,
  ])

export function packMesh(from: SystemGeometry, spans: readonly Span[]): Uint8Array {
  const writer = new Writer()
  walk(writer, spans, blank(...totals(spans)), from)
  return writer.finish()
}

export function unpackMesh(bytes: Uint8Array, spans: readonly Span[]): SystemGeometry {
  const out = blank(...totals(spans))
  walk(new Reader(bytes), spans, out, null)
  return out
}
