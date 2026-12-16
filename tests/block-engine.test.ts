import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BlockClient } from '../server/lib/block-client'
import { BlockEngine } from '../server/lib/block-engine'
import type { Run } from '../server/lib/rules'
import type { Subscription } from '../server/lib/store'

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'ownroot-blocks-'))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const subscription = (id: string): Subscription => ({
  id, catalogId: null, name: id, url: `https://lists.test/${id}`, addedAt: '2026-12-16T00:00:00.000Z',
  updatedAt: null, checkedAt: null, domainCount: 0, skipped: 0, etag: null, lastModified: null, error: null,
})

/** Fake Unbound that keeps its zones, and the commands it received. */
function fakeUnbound() {
  const zones = new Map<string, string>()
  const commands: { command: string, input: string[] }[] = []
  const run: Run = async (command, input = []) => {
    commands.push({ command, input })
    if (command === 'list_local_zones') return [...zones].map(([name, type]) => `${name} ${type}\n`).join('')
    if (command === 'local_zones') for (const line of input) zones.set(line.split(' ')[0]!, line.split(' ')[1]!)
    if (command === 'local_zones_remove') for (const name of input) zones.delete(name)
    return 'ok\n'
  }
  return { run, commands, zones }
}

/** Serves `lists` by name, or a 500 for anything else. */
const serve = (lists: Record<string, string>): typeof fetch => async (input) => {
  const text = lists[String(input).split('/').at(-1)!]
  return text === undefined ? new Response('', { status: 500 }) : new Response(text)
}

describe('BlockEngine', () => {
  it('downloads a list, stores it, then blocks its domains next to manual blocks', async () => {
    const unbound = fakeUnbound()
    const engine = new BlockEngine(folder, unbound.run, { fetch: serve({ ads: '0.0.0.0 ads.test\ntracker.test\n' }) })
    const { patch, changed } = await engine.refresh(subscription('ads'), true)
    expect(changed).toBe(true)
    expect(patch).toMatchObject({ domainCount: 2, error: null })
    expect(await readFile(join(folder, 'ads.txt'), 'utf8')).toBe('ads.test\ntracker.test\n')

    await engine.apply({ manual: ['mine.test'], allowed: [], lists: ['ads'] })
    expect([...unbound.zones.keys()].sort()).toEqual(['ads.test.', 'mine.test.', 'tracker.test.'])
  })

  it('sends only the manual block when the lists did not change', async () => {
    const unbound = fakeUnbound()
    const engine = new BlockEngine(folder, unbound.run, { fetch: serve({ ads: 'ads.test\ntracker.test\n' }) })
    await engine.refresh(subscription('ads'), true)
    await engine.apply({ manual: [], allowed: [], lists: ['ads'] })
    unbound.commands.length = 0
    await engine.apply({ manual: ['mine.test'], allowed: [], lists: ['ads'] })
    expect(unbound.commands).toEqual([{ command: 'local_zones', input: ['mine.test. always_nxdomain'] }])
  })

  it('uses the new content of a refreshed list and the new allowlist', async () => {
    const unbound = fakeUnbound()
    const lists = { ads: 'ads.test\nold.test\n' }
    const engine = new BlockEngine(folder, unbound.run, { fetch: serve(lists) })
    await engine.refresh(subscription('ads'), true)
    await engine.apply({ manual: [], allowed: [], lists: ['ads'] })
    lists.ads = 'ads.test\nnew.test\n'
    await engine.refresh(subscription('ads'), true)
    await engine.apply({ manual: [], allowed: [], lists: ['ads'] })
    expect([...unbound.zones.keys()].sort()).toEqual(['ads.test.', 'new.test.'])
    await engine.apply({ manual: [], allowed: ['ads.test'], lists: ['ads'] })
    expect([...unbound.zones.keys()]).toEqual(['new.test.'])
  })

  it('keeps the last good copy after a failed download, and reads it back after a restart', async () => {
    const unbound = fakeUnbound()
    const lists: Record<string, string> = { ads: 'ads.test\n' }
    const engine = new BlockEngine(folder, unbound.run, { fetch: serve(lists) })
    await engine.refresh(subscription('ads'), true)
    delete lists.ads
    const { patch, changed } = await engine.refresh(subscription('ads'), true)
    expect(changed).toBe(false)
    expect(patch.error).toBe('The list server answered 500')

    const restarted = new BlockEngine(folder, unbound.run)
    await restarted.apply({ manual: [], allowed: [], lists: ['ads', 'never-downloaded'] })
    expect([...unbound.zones.keys()]).toEqual(['ads.test.'])
  })

  it('removes the file of a list that is no longer followed', async () => {
    const engine = new BlockEngine(folder, fakeUnbound().run, { fetch: serve({ ads: 'ads.test\n' }) })
    await engine.refresh(subscription('ads'), true)
    await engine.forget('ads')
    await engine.forget('ads')
    expect(await readdir(folder)).toEqual([])
  })
})

describe('BlockClient', () => {
  const data = () => ({ folder, controlSocket: '/nowhere.sock' })
  const REPLY = `const { parentPort } = require('node:worker_threads')
    parentPort.on('message', ({ call, request }) => {
      if (request.type === 'invalidate') process.exit(1)
      if (request.type === 'forget') return parentPort.postMessage({ call, ok: false, message: 'no ' + request.id })
      parentPort.postMessage({ call, ok: true, value: { patch: { name: request.subscription?.id }, changed: true } })
    })`

  it('matches replies to calls and passes errors on', async () => {
    const client = new BlockClient(REPLY, data())
    const [a, b] = await Promise.all([client.refresh(subscription('a'), true), client.refresh(subscription('b'), false)])
    expect([a.patch.name, b.patch.name]).toEqual(['a', 'b'])
    await expect(client.forget('x')).rejects.toThrow('no x')
  })

  it('fails the calls in progress when the worker stops, then starts a new one', async () => {
    const client = new BlockClient(REPLY, data())
    await expect(client.invalidate()).rejects.toThrow('Blocklist worker stopped')
    expect((await client.refresh(subscription('a'), true)).changed).toBe(true)
  })
})
