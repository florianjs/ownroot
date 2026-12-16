import { Worker } from 'node:worker_threads'
import type { DesiredBlocks, ListRefresh } from './block-engine'
import type { Subscription } from './store'

/** Main-thread side of the blocklist worker: each call is a message and its reply. */

export interface BlockWorkerData {
  /** Folder of the list files. */
  folder: string
  controlSocket: string
}

export type BlockRequest =
  | { type: 'refresh', subscription: Subscription, force: boolean }
  | { type: 'forget', id: string }
  | { type: 'invalidate' }
  | { type: 'apply', desired: DesiredBlocks }

export type BlockReply =
  | { call: number, ok: true, value: unknown }
  | { call: number, ok: false, message: string }

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

export class BlockClient {
  private worker: Worker | null = null
  private readonly pending = new Map<number, Pending>()
  private calls = 0

  /** `source` is a self-contained script, run as is. */
  constructor(private readonly source: string, private readonly data: BlockWorkerData) {}

  refresh(subscription: Subscription, force: boolean): Promise<ListRefresh> {
    return this.call({ type: 'refresh', subscription, force }) as Promise<ListRefresh>
  }

  async forget(id: string): Promise<void> {
    await this.call({ type: 'forget', id })
  }

  async invalidate(): Promise<void> {
    await this.call({ type: 'invalidate' })
  }

  async apply(desired: DesiredBlocks): Promise<void> {
    await this.call({ type: 'apply', desired })
  }

  private call(request: BlockRequest): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const call = ++this.calls
      this.worker ??= this.start()
      this.pending.set(call, { resolve, reject })
      this.worker.postMessage({ call, request })
    })
  }

  private start(): Worker {
    const worker = new Worker(this.source, { eval: true, workerData: this.data })
    worker.on('message', (reply: BlockReply) => {
      const entry = this.pending.get(reply.call)
      this.pending.delete(reply.call)
      if (reply.ok) entry?.resolve(reply.value)
      else entry?.reject(new Error(reply.message))
    })
    // A crash (out of memory) fails the calls in progress; the next call starts
    // a new worker, which reads the files and Unbound's zones again.
    worker.on('error', error => this.drop(worker, error instanceof Error ? error : new Error('Blocklist worker failed')))
    worker.on('exit', () => this.drop(worker, new Error('Blocklist worker stopped')))
    worker.unref()
    return worker
  }

  private drop(worker: Worker, error: Error): void {
    if (this.worker !== worker) return
    this.worker = null
    for (const entry of this.pending.values()) entry.reject(error)
    this.pending.clear()
  }
}
