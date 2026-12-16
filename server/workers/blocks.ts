import { parentPort, workerData } from 'node:worker_threads'
import { BlockEngine } from '../lib/block-engine'
import type { BlockReply, BlockRequest, BlockWorkerData } from '../lib/block-client'
import { control } from '../lib/unbound-control'

/** Worker thread that runs `BlockEngine`. Bundled on its own by `scripts/blocks-worker-plugin.ts`. */
const { folder, controlSocket } = workerData as BlockWorkerData
const engine = new BlockEngine(folder, (command, input) => control(command, { socketPath: controlSocket, input }))

async function handle(request: BlockRequest): Promise<unknown> {
  switch (request.type) {
    case 'refresh': return engine.refresh(request.subscription, request.force)
    case 'forget': return engine.forget(request.id)
    case 'invalidate': return engine.invalidate()
    case 'apply': return engine.apply(request.desired)
  }
}

parentPort!.on('message', ({ call, request }: { call: number, request: BlockRequest }) => {
  const reply = (message: BlockReply): void => parentPort!.postMessage(message)
  handle(request).then(
    value => reply({ call, ok: true, value }),
    (error: unknown) => reply({ call, ok: false, message: error instanceof Error ? error.message : 'Blocklist worker failed' }),
  )
})
