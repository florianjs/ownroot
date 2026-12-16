import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import type { Plugin } from 'rollup'

const MODULE = '#blocks-worker'
const ENTRY = fileURLToPath(new URL('../server/workers/blocks.ts', import.meta.url))

/**
 * Lets server code import the blocklist worker as one self-contained script.
 * Nitro does not bundle workers, and a shared chunk would start a second
 * server inside the worker.
 */
export function blocksWorkerPlugin(): Plugin {
  return {
    name: 'ownroot-blocks-worker',
    resolveId: id => id === MODULE ? `\0${MODULE}` : null,
    async load(id) {
      if (id !== `\0${MODULE}`) return null
      const result = await build({
        entryPoints: [ENTRY],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node24',
        write: false,
        metafile: true,
      })
      for (const file of Object.keys(result.metafile.inputs)) this.addWatchFile(resolve(file))
      return `export default ${JSON.stringify(result.outputFiles[0]!.text)}`
    },
  }
}
