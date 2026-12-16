import type { LocalRecord } from './store'
import { normalizeAddress } from './validation'

/**
 * Translates saved local records into unbound-control commands. Rules are
 * applied live over the control socket, so the app never writes Unbound's
 * config. They live in Unbound's memory: `replayRecords` sends them again
 * after a restart. Blocked domains go through `BlockSync` (blocks.ts).
 */

export type Run = (command: string, input?: string[]) => Promise<string>

const RECORD_TTL_SECONDS = 300

const dataLine = (record: LocalRecord): string =>
  `${record.name}. ${RECORD_TTL_SECONDS} IN ${record.type} ${record.value}`

export async function addRecord(run: Run, record: LocalRecord): Promise<void> {
  await run(`local_data ${dataLine(record)}`)
}

/**
 * `local_data_remove` drops every record of a name, so the ones that
 * should stay are added back right after.
 */
export async function removeRecord(run: Run, removed: LocalRecord, remaining: LocalRecord[]): Promise<void> {
  await run(`local_data_remove ${removed.name}.`)
  for (const record of remaining.filter(r => r.name === removed.name)) await addRecord(run, record)
}

/**
 * Replays every saved record in one bulk command. Safe to call repeatedly.
 * One line Unbound refuses fails the whole command, so addresses saved before
 * a check existed are left out.
 */
export async function replayRecords(run: Run, records: readonly LocalRecord[]): Promise<void> {
  const valid = records.filter(record => normalizeAddress(record.type, record.value) !== null)
  if (valid.length > 0) await run('local_datas', valid.map(dataLine))
}
