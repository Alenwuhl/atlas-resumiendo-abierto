import { reshape, type ShapeGrid } from './shape'
import type { ShapeJob } from './shaper'

/** Away from the page's thread: on a phone, the muscles alone would freeze it. */
const scope = self as unknown as {
  onmessage: (event: MessageEvent<ShapeGrid | ShapeJob>) => void
  postMessage: (data: unknown, transfer: Transferable[]) => void
}
let grid: ShapeGrid | null = null
scope.onmessage = ({ data }) => {
  if (!('id' in data)) {
    grid = data
    return
  }
  if (!grid) return
  const shape = reshape(data.positions, data.normals, data.spans, grid)
  scope.postMessage({ id: data.id, shape }, [shape.positions.buffer, shape.normals.buffer])
}
