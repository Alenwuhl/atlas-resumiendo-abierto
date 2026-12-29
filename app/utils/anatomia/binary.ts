/**
 * The `.bin` format of one body system: gzip around a 12-byte header (magic,
 * vertex count, index count) and four filtered blocks. Neighbouring values are
 * close to each other, so storing differences, split into low and high bytes,
 * compresses about a third better than the raw arrays.
 *
 * Decoding always writes into freshly allocated typed arrays, never into views
 * over the download, so odd counts can't produce a misaligned array.
 */
export const MAGIC = 0x31414e41 // "ANA1", little-endian
export const HEADER_BYTES = 12

export interface SystemGeometry {
  /** Normalised 0..65535, three per vertex. */
  positions: Uint16Array
  /** Relative to the first vertex of each entry. */
  indices: Uint16Array
  /** Normalised -127..127, three per vertex. */
  normals: Int8Array
  /** Tendon weight and ambient occlusion, 0..255. */
  extras: Uint8Array
}

const unzigzag = (v: number) => (v >>> 1) ^ -(v & 1)

/** Undo the byte split and the differences. `stride` channels, stored one after another. */
function read16(bytes: Uint8Array, offset: number, count: number, stride: number): Uint16Array {
  const out = new Uint16Array(count)
  const perChannel = count / stride
  for (let channel = 0; channel < stride; channel++) {
    let last = 0
    for (let i = 0; i < perChannel; i++) {
      const at = offset + channel * perChannel + i
      last = (last + unzigzag((bytes[at] ?? 0) | ((bytes[at + count] ?? 0) << 8))) & 0xffff
      out[i * stride + channel] = last
    }
  }
  return out
}

function read8<T extends Int8Array | Uint8Array>(
  bytes: Uint8Array,
  offset: number,
  out: T,
  stride: number,
): T {
  const perChannel = out.length / stride
  for (let channel = 0; channel < stride; channel++) {
    let last = 0
    for (let i = 0; i < perChannel; i++) {
      last = (last + (bytes[offset + channel * perChannel + i] ?? 0)) & 0xff
      out[i * stride + channel] = last
    }
  }
  return out
}

export function decodeSystem(bytes: Uint8Array): SystemGeometry {
  if (bytes.byteLength < HEADER_BYTES) throw new Error('anatomy model: truncated header')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== MAGIC) throw new Error('anatomy model: unknown format')
  const vertices = view.getUint32(4, true)
  const indices = view.getUint32(8, true)
  if (bytes.byteLength !== HEADER_BYTES + vertices * 11 + indices * 2) {
    throw new Error('anatomy model: unexpected length')
  }
  let at = HEADER_BYTES
  const positions = read16(bytes, at, vertices * 3, 3)
  at += vertices * 6
  const index = read16(bytes, at, indices, 1)
  at += indices * 2
  const normals = read8(bytes, at, new Int8Array(vertices * 3), 3)
  at += vertices * 3
  const extras = read8(bytes, at, new Uint8Array(vertices * 2), 2)
  return { positions, indices: index, normals, extras }
}

/**
 * Inflate a download. If something between us and the server already undid the
 * gzip (a proxy, or a host that adds Content-Encoding), the bytes arrive plain:
 * the magic number tells the two apart, so both work.
 */
export async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Download with progress, in compressed bytes. */
export async function download(
  url: string,
  signal: AbortSignal,
  onBytes?: (count: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`anatomy model: ${res.status} for ${url}`)
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
    onBytes?.(value.byteLength)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}
