import { checksum, HEADER_BYTES, MAGIC, PACKED, type SystemGeometry } from './binary'
import { packMesh, type Span } from './mesh'

const zigzag16 = (v: number) => {
  const signed = (v << 16) >> 16
  return ((signed << 1) ^ (signed >> 15)) & 0xffff
}

/**
 * The inverse of `decodeSystem`, in the format that takes less. The order of the vertices and
 * triangles inside each structure changes; none of their values does.
 */
export function packSystem(g: SystemGeometry, entries: Array<{ vertices: Span; indices: Span }>) {
  const spans = spansOf(g, entries)
  const lengths: number[] = []
  for (let value of spans.flat()) {
    for (; value > 127; value = Math.floor(value / 128)) lengths.push((value & 127) | 128)
    lengths.push(value)
  }
  const mesh = packMesh(g, spans)
  const out = new Uint8Array(HEADER_BYTES + lengths.length + mesh.length)
  out.set(lengths, HEADER_BYTES)
  out.set(mesh, HEADER_BYTES + lengths.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, PACKED, true)
  view.setUint32(8, spans.length, true)
  view.setUint32(4, checksum(out.subarray(8)), true)
  return out
}

/** Every vertex and index is in one, also those of nothing in the manifest. */
function spansOf(g: SystemGeometry, entries: Array<{ vertices: Span; indices: Span }>): Span[] {
  const spans: Span[] = []
  let [vertex, index] = [0, 0]
  const upTo = (v: number, i: number) => {
    if (v < vertex || i < index) throw new Error('structures out of order')
    if (v > vertex || i > index) spans.push([v - vertex, i - index])
    vertex = v
    index = i
  }
  for (const { vertices, indices } of entries) {
    upTo(vertices[0], indices[0])
    upTo(vertices[0] + vertices[1], indices[0] + indices[1])
  }
  upTo(g.positions.length / 3, g.indices.length)
  return spans
}

/** The inverse of `decodeSystem` in the first format, before gzip. */
export function encodeSystem(g: SystemGeometry): Uint8Array {
  const vertices = g.positions.length / 3
  if (g.normals.length !== vertices * 3 || g.extras.length !== vertices * 2) {
    throw new Error('vertex attributes have different lengths')
  }
  const out = new Uint8Array(HEADER_BYTES + vertices * 11 + g.indices.length * 2)
  const view = new DataView(out.buffer)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, vertices, true)
  view.setUint32(8, g.indices.length, true)
  let at = HEADER_BYTES

  const write16 = (values: Uint16Array, stride: number) => {
    const perChannel = values.length / stride
    for (let channel = 0; channel < stride; channel++) {
      let last = 0
      for (let i = 0; i < perChannel; i++) {
        const value = values[i * stride + channel] ?? 0
        const coded = zigzag16(value - last)
        last = value
        out[at + channel * perChannel + i] = coded & 0xff
        out[at + values.length + channel * perChannel + i] = coded >> 8
      }
    }
    at += values.length * 2
  }
  const write8 = (values: Int8Array | Uint8Array, stride: number) => {
    const perChannel = values.length / stride
    for (let channel = 0; channel < stride; channel++) {
      let last = 0
      for (let i = 0; i < perChannel; i++) {
        const value = values[i * stride + channel] ?? 0
        out[at + channel * perChannel + i] = value - last
        last = value
      }
    }
    at += values.length
  }

  write16(g.positions, 3)
  write16(g.indices, 1)
  write8(g.normals, 3)
  write8(g.extras, 2)
  return out
}
