import { decodeSystem, inflate } from './binary'

/** Away from the page's thread: a phone would stop answering while it unpacks the muscles. */
const scope = self as unknown as {
  onmessage: (event: MessageEvent<{ id: number; bytes: Uint8Array<ArrayBuffer> }>) => void
  postMessage: (data: unknown, transfer?: Transferable[]) => void
}
scope.onmessage = async ({ data: { id, bytes } }) => {
  try {
    const geometry = decodeSystem(await inflate(bytes))
    const { positions, indices, normals, extras } = geometry
    scope.postMessage({ id, geometry }, [
      positions.buffer,
      indices.buffer,
      normals.buffer,
      extras.buffer,
    ])
  } catch {
    scope.postMessage({ id, failed: true })
  }
}
