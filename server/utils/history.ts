import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { History, type HistoryState } from '../lib/history'

/** Counter history on the data volume: aggregate numbers only, no names, no clients. */

let history: History | null = null
let loading: Promise<History> | null = null

const historyPath = (): string => join(useRuntimeConfig().dataDir, 'history.json')

export function useHistory(): Promise<History> {
  if (history) return Promise.resolve(history)
  loading ??= (async () => {
    let saved: HistoryState | null = null
    try {
      saved = JSON.parse(await readFile(historyPath(), 'utf8')) as HistoryState
    }
    catch {
      // Missing or unreadable file: start an empty history.
    }
    history = new History(saved)
    return history
  })()
  return loading
}

export async function saveHistory(): Promise<void> {
  if (!history) return
  const path = historyPath()
  await mkdir(useRuntimeConfig().dataDir, { recursive: true })
  await writeFile(`${path}.tmp`, JSON.stringify(history), { mode: 0o600 })
  await rename(`${path}.tmp`, path)
}
