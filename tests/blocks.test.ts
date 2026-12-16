import { describe, expect, it } from 'vitest'
import { BATCH_SIZE, BlockSync, desiredZones as zonesFrom, diffZones, mergeLists, parseOwnZones, type ZoneType, type Zones } from '../server/lib/blocks'
import type { Run } from '../server/lib/rules'

/**
 * Fake Unbound 1.18+: keeps its zones, answers the bulk commands BlockSync
 * uses, and resolves a name with the closest enclosing zone.
 */
function fakeUnbound(initial: string[] = []) {
  const zones = new Map<string, string>(initial.map((line) => {
    const [name, type] = line.split(' ')
    return [name!, type!]
  }))
  const commands: string[] = []
  let failNext = false
  const run: Run = async (command, input = []) => {
    commands.push(command)
    if (failNext) {
      failNext = false
      throw new Error('socket closed')
    }
    if (command === 'list_local_zones') return [...zones].map(([name, type]) => `${name} ${type}\n`).join('')
    if (command === 'local_zones') for (const line of input) zones.set(line.split(' ')[0]!, line.split(' ')[1]!)
    if (command === 'local_zones_remove') for (const name of input) zones.delete(name)
    return 'ok\n'
  }
  const blocked = () => [...zones].filter(([, type]) => type === 'always_nxdomain').map(([name]) => name).sort()
  const resolves = (name: string): boolean => {
    const labels = name.split('.')
    for (let i = 0; i < labels.length; i++) {
      const type = zones.get(`${labels.slice(i).join('.')}.`)
      if (type) return type !== 'always_nxdomain'
    }
    return true
  }
  return { run, commands, blocked, resolves, zones, failOnce: () => { failNext = true } }
}

const desiredZones = (manual: string[], lists: string[][], allowed: string[] = []): Zones =>
  zonesFrom(manual, mergeLists(lists, allowed), allowed)

const toObject = (zones: Zones): Record<string, ZoneType> => Object.fromEntries(zones)

describe('desiredZones', () => {
  it('merges manual blocks and lists without duplicates or covered subdomains', () => {
    expect(toObject(desiredZones(['ads.example.com', 'mine.test'], [
      ['example.com', 'tracker.example.net'],
      ['tracker.example.net', 'a.mine.test'],
    ]))).toEqual({
      'example.com': 'always_nxdomain',
      'mine.test': 'always_nxdomain',
      'tracker.example.net': 'always_nxdomain',
    })
  })

  it('drops allowed names and their subdomains from the lists', () => {
    expect(toObject(desiredZones([], [['ads.example.com', 'x.cdn.example.net', 'cdn.example.net', 'keep.test']], ['example.com', 'cdn.example.net'])))
      .toEqual({ 'keep.test': 'always_nxdomain' })
  })

  it('opens an allowed name inside a domain a list blocks', () => {
    expect(toObject(desiredZones([], [['example.com']], ['cdn.example.com', 'unrelated.org']))).toEqual({
      'example.com': 'always_nxdomain',
      'cdn.example.com': 'always_transparent',
    })
  })

  it('never lets the allowlist override a manual block', () => {
    expect(toObject(desiredZones(['example.com'], [['example.com']], ['cdn.example.com'])))
      .toEqual({ 'example.com': 'always_nxdomain' })
  })

  it('keeps a manual block that sits inside an allowed name', () => {
    expect(toObject(desiredZones(['ads.cdn.example.com'], [['example.com']], ['cdn.example.com']))).toEqual({
      'example.com': 'always_nxdomain',
      'cdn.example.com': 'always_transparent',
      'ads.cdn.example.com': 'always_nxdomain',
    })
  })

  it('needs one allowed zone for nested allowed names', () => {
    expect(toObject(desiredZones([], [['example.com']], ['cdn.example.com', 'img.cdn.example.com']))).toEqual({
      'example.com': 'always_nxdomain',
      'cdn.example.com': 'always_transparent',
    })
  })
})

describe('diffZones', () => {
  it('adds missing zones, changes types and removes the rest', () => {
    const applied: Zones = new Map([['a.test', 'always_nxdomain'], ['b.test', 'always_nxdomain']])
    const desired: Zones = new Map([['b.test', 'always_transparent'], ['c.test', 'always_nxdomain']])
    expect(diffZones(applied, desired)).toEqual({
      add: [['b.test', 'always_transparent'], ['c.test', 'always_nxdomain']],
      remove: ['a.test'],
    })
  })
})

describe('parseOwnZones', () => {
  it('keeps only the zones this app creates', () => {
    const text = 'localhost. static\nads.example.com. always_nxdomain\nok.example.com. always_transparent\nhome.arpa. static\nnas.lan. transparent\n. always_nxdomain\n\n'
    expect(toObject(parseOwnZones(text))).toEqual({ 'ads.example.com': 'always_nxdomain', 'ok.example.com': 'always_transparent' })
  })
})

describe('BlockSync', () => {
  it('reads Unbound once, then only sends the difference', async () => {
    const unbound = fakeUnbound(['localhost. static', 'old.test. always_nxdomain', 'kept.test. always_nxdomain'])
    const sync = new BlockSync(unbound.run)

    await sync.apply(desiredZones(['kept.test', 'new.test'], []))
    expect(unbound.blocked()).toEqual(['kept.test.', 'new.test.'])
    expect(unbound.zones.get('localhost.')).toBe('static')

    await sync.apply(desiredZones(['kept.test', 'new.test', 'more.test'], []))
    expect(unbound.commands).toEqual(['list_local_zones', 'local_zones_remove', 'local_zones', 'local_zones'])
  })

  it('resolves allowed names and keeps blocking the rest', async () => {
    const unbound = fakeUnbound()
    const sync = new BlockSync(unbound.run)
    await sync.apply(desiredZones(['ads.cdn.example.com'], [['example.com', 'tracker.test']], ['cdn.example.com']))

    expect(unbound.resolves('example.com')).toBe(false)
    expect(unbound.resolves('www.example.com')).toBe(false)
    expect(unbound.resolves('cdn.example.com')).toBe(true)
    expect(unbound.resolves('img.cdn.example.com')).toBe(true)
    expect(unbound.resolves('ads.cdn.example.com')).toBe(false)
    expect(unbound.resolves('tracker.test')).toBe(false)

    // Removing the allowlist entry blocks the name again.
    await sync.apply(desiredZones(['ads.cdn.example.com'], [['example.com', 'tracker.test']]))
    expect(unbound.resolves('img.cdn.example.com')).toBe(false)
    expect([...unbound.zones.keys()].sort()).toEqual(['example.com.', 'tracker.test.'])
  })

  it('sends nothing when nothing changed', async () => {
    const unbound = fakeUnbound(['a.test. always_nxdomain'])
    const sync = new BlockSync(unbound.run)
    await sync.apply(desiredZones(['a.test'], []))
    expect(unbound.commands).toEqual(['list_local_zones'])
  })

  it('reads Unbound again after invalidate (restart)', async () => {
    const unbound = fakeUnbound()
    const sync = new BlockSync(unbound.run)
    await sync.apply(desiredZones(['a.test'], []))
    unbound.zones.clear()
    sync.invalidate()
    await sync.apply(desiredZones(['a.test'], []))
    expect(unbound.blocked()).toEqual(['a.test.'])
  })

  it('recovers after a failed command', async () => {
    const unbound = fakeUnbound()
    const sync = new BlockSync(unbound.run)
    await sync.apply(desiredZones(['a.test'], []))
    unbound.failOnce()
    await expect(sync.apply(desiredZones(['a.test', 'b.test'], []))).rejects.toThrow('socket closed')
    await sync.apply(desiredZones(['b.test'], []))
    expect(unbound.blocked()).toEqual(['b.test.'])
  })

  it('serializes concurrent calls', async () => {
    const unbound = fakeUnbound()
    const sync = new BlockSync(unbound.run)
    await Promise.all([
      sync.apply(desiredZones(['a.test'], [])),
      sync.apply(desiredZones(['a.test', 'b.test'], [])),
      sync.apply(desiredZones(['c.test'], [])),
    ])
    expect(unbound.blocked()).toEqual(['c.test.'])
  })

  it('sends big changes in batches', async () => {
    const unbound = fakeUnbound()
    const sync = new BlockSync(unbound.run)
    const count = BATCH_SIZE * 2 + 1
    const domains = Array.from({ length: count }, (_, i) => `d${i}.test`)
    await sync.apply(desiredZones(domains, []))
    expect(unbound.commands).toEqual(['list_local_zones', 'local_zones', 'local_zones', 'local_zones'])
    expect(unbound.blocked()).toHaveLength(count)

    await sync.apply(desiredZones([], []))
    expect(unbound.commands.slice(4)).toEqual(['local_zones_remove', 'local_zones_remove', 'local_zones_remove'])
    expect(unbound.blocked()).toEqual([])
  })

  it('handles lists of hundreds of thousands of domains quickly', async () => {
    const big = Array.from({ length: 300_000 }, (_, i) => `d${i}.example${i % 10}.com`)
    const started = performance.now()
    const desired = desiredZones(['manual.test'], [big, big.slice(0, 100_000)], ['d5.example5.com'])
    await new BlockSync(fakeUnbound().run).apply(desired)
    expect(desired.size).toBe(300_000)
    expect(performance.now() - started).toBeLessThan(5_000)
  })
})
