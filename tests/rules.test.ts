import { describe, expect, it } from 'vitest'
import { addRecord, removeRecord, replayRecords, type Run } from '../server/lib/rules'
import type { LocalRecord } from '../server/lib/store'

function recorder() {
  const calls: { command: string, input?: string[] }[] = []
  const run: Run = async (command, input) => {
    calls.push(input ? { command, input } : { command })
    return 'ok\n'
  }
  return { calls, run }
}

const nasV4: LocalRecord = { id: '1', name: 'nas.home.arpa', type: 'A', value: '192.168.1.10' }
const nasV6: LocalRecord = { id: '2', name: 'nas.home.arpa', type: 'AAAA', value: 'fd00::10' }
const pi: LocalRecord = { id: '3', name: 'pi.home.arpa', type: 'A', value: '192.168.1.11' }

describe('rules', () => {
  it('adds a record with its type and a TTL', async () => {
    const { calls, run } = recorder()
    await addRecord(run, nasV6)
    expect(calls).toEqual([{ command: 'local_data nas.home.arpa. 300 IN AAAA fd00::10' }])
  })

  it('restores the other records of a name after removing one', async () => {
    const { calls, run } = recorder()
    await removeRecord(run, nasV4, [nasV6, pi])
    expect(calls).toEqual([
      { command: 'local_data_remove nas.home.arpa.' },
      { command: 'local_data nas.home.arpa. 300 IN AAAA fd00::10' },
    ])
  })

  it('replays every record in one bulk command', async () => {
    const { calls, run } = recorder()
    await replayRecords(run, [nasV4, pi])
    expect(calls).toEqual([
      { command: 'local_datas', input: ['nas.home.arpa. 300 IN A 192.168.1.10', 'pi.home.arpa. 300 IN A 192.168.1.11'] },
    ])
  })

  it('leaves out a saved address Unbound would refuse: it would fail the whole replay', async () => {
    const { calls, run } = recorder()
    await replayRecords(run, [{ id: '9', name: 'v6.home.arpa', type: 'AAAA', value: 'fe80::1%eth0' }, nasV4])
    expect(calls).toEqual([{ command: 'local_datas', input: ['nas.home.arpa. 300 IN A 192.168.1.10'] }])
  })

  it('sends nothing when there is no record', async () => {
    const { calls, run } = recorder()
    await replayRecords(run, [])
    expect(calls).toEqual([])
  })
})
