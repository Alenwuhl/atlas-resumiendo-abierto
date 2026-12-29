import { HEADER_BYTES, MAGIC, type SystemGeometry } from './binary'

const zigzag16 = (v: number) => {
  const signed = (v << 16) >> 16
  return ((signed << 1) ^ (signed >> 15)) & 0xffff
}

/** The inverse of `decodeSystem`, before gzip. */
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
