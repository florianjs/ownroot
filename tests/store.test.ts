import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, Store } from '../server/lib/store'

describe('Store', () => {
  let directory: string
  let filePath: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'ownroot-'))
    filePath = join(directory, 'nested', 'ownroot.json')
  })

  afterEach(() => rm(directory, { recursive: true }))

  it('starts empty and persists across instances', async () => {
    const store = new Store(filePath)
    expect((await store.read()).devices).toEqual([])

    const device = await store.addDevice('Laptop')
    await store.addBlocked('b.test')
    await store.addBlocked('a.test')

    const reopened = await new Store(filePath).read()
    expect(reopened.devices).toEqual([device])
    expect(reopened.blocked).toEqual(['a.test', 'b.test'])
  })

  it('gives each device a distinct, URL-safe token', async () => {
    const store = new Store(filePath)
    const [first, second] = [await store.addDevice('One'), await store.addDevice('Two')]
    expect(first.token).toMatch(/^[\w-]{32}$/)
    expect(first.token).not.toBe(second.token)
  })

  it('writes the file readable by its owner only', async () => {
    await new Store(filePath).addDevice('Laptop')
    expect((await stat(filePath)).mode & 0o777).toBe(0o600)
  })

  it('refuses duplicates', async () => {
    const store = new Store(filePath)
    await store.addDevice('Laptop')
    await store.addBlocked('a.test')
    await store.addRecord('nas.home.arpa', 'A', '192.168.1.10')

    await expect(store.addDevice('Laptop')).rejects.toThrow(ConflictError)
    await expect(store.addBlocked('a.test')).rejects.toThrow(ConflictError)
    await expect(store.addRecord('nas.home.arpa', 'A', '192.168.1.10')).rejects.toThrow(ConflictError)
  })

  it('keeps working after a rejected change', async () => {
    const store = new Store(filePath)
    await store.addBlocked('a.test')
    await expect(store.addBlocked('a.test')).rejects.toThrow(ConflictError)
    await store.addBlocked('b.test')
    expect((await store.read()).blocked).toEqual(['a.test', 'b.test'])
  })

  it('removes entries and reports what was missing', async () => {
    const store = new Store(filePath)
    const device = await store.addDevice('Laptop')
    const record = await store.addRecord('nas.home.arpa', 'A', '192.168.1.10')
    await store.addBlocked('a.test')

    expect(await store.removeDevice(device.id)).toEqual(device)
    expect(await store.removeDevice(device.id)).toBeNull()
    expect(await store.removeRecord(record.id)).toEqual(record)
    expect(await store.removeRecord('nope')).toBeNull()
    expect(await store.removeBlocked('a.test')).toBe(true)
    expect(await store.removeBlocked('a.test')).toBe(false)
  })

  it('serializes concurrent writes', async () => {
    const store = new Store(filePath)
    await Promise.all(Array.from({ length: 20 }, (_, i) => store.addBlocked(`d${i}.test`)))
    const saved = JSON.parse(await readFile(filePath, 'utf8')) as { blocked: string[] }
    expect(saved.blocked).toHaveLength(20)
  })

  it('reads a file written before subscriptions existed', async () => {
    await mkdir(join(directory, 'nested'), { recursive: true })
    await writeFile(filePath, JSON.stringify({ version: 1, devices: [], blocked: ['a.test'], records: [] }))
    const state = await new Store(filePath).read()
    expect(state.subscriptions).toEqual([])
    expect(state.allowed).toEqual([])
    expect(state.openResolver).toBe(false)
    expect(state.blocked).toEqual(['a.test'])
  })

  it('moves saved catalogue lists to the new source without losing domains or changing custom lists', async () => {
    const store = new Store(filePath)
    const old = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/'
    const list = await store.addSubscription({ catalogId: 'hagezi-light', name: 'Light', url: old + 'light.txt' })
    const custom = await store.addSubscription({ catalogId: null, name: 'Custom', url: old + 'pro.txt' })
    const updatedAt = '2026-12-30T00:00:00.000Z'
    await store.updateSubscription(list.id, {
      domainCount: 123, updatedAt, checkedAt: updatedAt, etag: '"old"', lastModified: updatedAt, error: '404',
    })

    const reopened = new Store(filePath)
    const { subscriptions } = await reopened.read()
    expect(subscriptions[0]).toMatchObject({
      id: list.id, url: 'https://hagezi-mirror.dnsbunker.org/adblock/light.txt',
      domainCount: 123, updatedAt, checkedAt: null, etag: null, lastModified: null, error: null,
    })
    expect(subscriptions[1]).toEqual(custom)
    expect(JSON.parse(await readFile(filePath, 'utf8')).subscriptions).toEqual(subscriptions)
    await reopened.updateSubscription(list.id, { etag: '"new"' })
    expect((await new Store(filePath).read()).subscriptions[0]?.etag).toBe('"new"')
  })

  it('adds, updates and removes subscriptions, one per URL', async () => {
    const store = new Store(filePath)
    const input = { catalogId: null, name: 'Mine', url: 'https://lists.example/ads.txt' }
    const subscription = await store.addSubscription(input)
    expect(subscription).toMatchObject({ ...input, domainCount: 0, error: null, checkedAt: null })
    await expect(store.addSubscription({ ...input, name: 'Again' })).rejects.toThrow(ConflictError)

    await store.updateSubscription(subscription.id, { domainCount: 12, error: 'The list server answered 500' })
    expect((await new Store(filePath).read()).subscriptions[0]).toMatchObject({ domainCount: 12, error: 'The list server answered 500' })

    expect(await store.updateSubscription('missing', { domainCount: 1 })).toBeNull()
    expect(await store.removeSubscription(subscription.id)).toMatchObject({ id: subscription.id })
    expect(await store.removeSubscription(subscription.id)).toBeNull()
  })

  it('keeps the allowlist and manual blocks apart', async () => {
    const store = new Store(filePath)
    await store.addAllowed('cdn.example.com')
    await expect(store.addAllowed('cdn.example.com')).rejects.toThrow(ConflictError)
    await expect(store.addBlocked('cdn.example.com')).rejects.toThrow('on the allowlist')

    await store.addBlocked('ads.example.com')
    await expect(store.addAllowed('ads.example.com')).rejects.toThrow('blocked by hand')

    expect((await new Store(filePath).read()).allowed).toEqual(['cdn.example.com'])
    expect(await store.removeAllowed('cdn.example.com')).toBe(true)
    expect(await store.removeAllowed('cdn.example.com')).toBe(false)
  })

  it('keeps the public resolver closed until turned on', async () => {
    const store = new Store(filePath)
    expect((await store.read()).openResolver).toBe(false)
    await store.setOpenResolver(true)
    expect((await new Store(filePath).read()).openResolver).toBe(true)
  })

  it('gives each device a DNS over TLS label, and backfills older devices once', async () => {
    const device = await new Store(filePath).addDevice('Phone')
    expect(device.dotLabel).toMatch(/^[a-z2-7]{26}$/)

    await writeFile(filePath, JSON.stringify({ version: 1, devices: [{ id: 'a', name: 'Old', token: 't', createdAt: '2026-01-01' }] }))
    const store = new Store(filePath)
    const [first, second] = await Promise.all([store.read(), store.read()])
    expect(first).toBe(second)
    const label = first.devices[0]!.dotLabel
    expect(label).toMatch(/^[a-z2-7]{26}$/)
    expect((await new Store(filePath).read()).devices[0]!.dotLabel).toBe(label)
  })
})
