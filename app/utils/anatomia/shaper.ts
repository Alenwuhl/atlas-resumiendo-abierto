import { reshape, type Shape, type ShapeGrid } from './shape'
import type { ModelEntry } from './types'

type Span = Pick<ModelEntry, 'side' | 'vertices'>
export interface ShapeJob {
  id: number
  positions: Uint16Array
  normals: Int8Array
  spans: Span[]
}

/** Reshapes in a worker, or right here where there is none to be had. */
export class Shaper {
  private worker: Worker | null = null
  private readonly waiting = new Map<number, { job: ShapeJob; done: (shape: Shape) => void }>()
  private count = 0

  constructor(private readonly grid: ShapeGrid) {
    try {
      this.worker = new Worker(new URL('./shape.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = ({ data }: MessageEvent<{ id: number; shape: Shape }>) => {
        this.waiting.get(data.id)?.done(data.shape)
        this.waiting.delete(data.id)
      }
      this.worker.onerror = () => this.withoutWorker()
      this.worker.postMessage(grid)
    } catch {
      this.withoutWorker()
    }
  }

  run({ positions, normals }: Shape, entries: ModelEntry[]): Promise<Shape> {
    const job: ShapeJob = {
      id: this.count++,
      positions,
      normals,
      spans: entries.map(({ side, vertices }) => ({ side, vertices: [...vertices] })),
    }
    return new Promise((done) => {
      if (!this.worker) return done(this.here(job))
      this.waiting.set(job.id, { job, done })
      this.worker.postMessage(job)
    })
  }

  dispose() {
    this.worker?.terminate()
    this.worker = null
    this.waiting.clear()
  }

  private here = (job: ShapeJob) => reshape(job.positions, job.normals, job.spans, this.grid)

  private withoutWorker() {
    this.worker?.terminate()
    this.worker = null
    for (const { job, done } of this.waiting.values()) done(this.here(job))
    this.waiting.clear()
  }
}
