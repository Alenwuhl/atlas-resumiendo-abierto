import { decodeSystem, inflate, type SystemGeometry } from './binary'

type Answer = { id: number; geometry: SystemGeometry } | { id: number; failed: true }
interface Job {
  bytes: Uint8Array<ArrayBuffer>
  done: (geometry: SystemGeometry) => void
  fail: (error: Error) => void
}
interface Hand {
  worker: Worker
  jobs: Map<number, Job>
}

const here = async (bytes: Uint8Array<ArrayBuffer>) => decodeSystem(await inflate(bytes))

/** Unpacks the model in workers, or right here where there are none to be had. */
export class Decoder {
  private hands: Hand[] = []
  private count = 0
  private able = typeof Worker !== 'undefined'
  /** One for each of the systems that come first, if the device has room for them. */
  private readonly most =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency >= 6 ? 3 : 2

  /** Have them ready before the first file is in. */
  prepare() {
    while (this.able && this.hands.length < this.most) this.hire()
  }

  run(bytes: Uint8Array<ArrayBuffer>): Promise<SystemGeometry> {
    this.prepare()
    const hand = this.hands.reduce<Hand | null>(
      (best, h) => (best && best.jobs.size <= h.jobs.size ? best : h),
      null,
    )
    if (!hand) return here(bytes)
    const id = this.count++
    return new Promise((done, fail) => {
      hand.jobs.set(id, { bytes, done, fail })
      hand.worker.postMessage({ id, bytes })
    })
  }

  /** Let them go: another file would call them again. */
  rest() {
    if (!this.hands.some((h) => h.jobs.size)) this.letGo()
  }

  /** Nobody waits for what they were doing any more. */
  dispose() {
    for (const { fail } of this.letGo()) fail(new Error('anatomy model: stopped'))
  }

  private letGo(): Job[] {
    const jobs = this.hands.flatMap((h) => [...h.jobs.values()])
    for (const { worker } of this.hands) worker.terminate()
    this.hands = []
    return jobs
  }

  private hire() {
    try {
      const worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
      const hand: Hand = { worker, jobs: new Map() }
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        const job = hand.jobs.get(data.id)
        hand.jobs.delete(data.id)
        if ('failed' in data) job?.fail(new Error('anatomy model: damaged file'))
        else job?.done(data.geometry)
      }
      worker.onerror = () => this.without()
      this.hands.push(hand)
    } catch {
      this.without()
    }
  }

  private without() {
    this.able = false
    for (const { bytes, done, fail } of this.letGo()) here(bytes).then(done, fail)
  }
}
