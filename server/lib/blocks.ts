import { compactDomains, compactSet } from './blocklist'
import type { Run } from './rules'

/**
 * Keeps Unbound's blocking zones equal to what the app wants: manual blocks,
 * every subscribed list, and the allowlist. Unbound's current zones are read
 * once, then only the difference is sent, so removing a list never removes a
 * manual block that names the same domain, and the reverse.
 *
 * Precedence: a manual block always applies. The allowlist only overrides
 * subscribed lists: an allowed name is dropped from the lists, and when a list
 * blocks one of its parents, the allowed name gets an `always_transparent`
 * zone so it resolves normally (the most specific zone wins; needs Unbound
 * 1.18 or later, older versions let a child zone unblock its siblings).
 */

export type ZoneType = 'always_nxdomain' | 'always_transparent'

function isZoneType(value: string | undefined): value is ZoneType {
  return value === 'always_nxdomain' || value === 'always_transparent'
}

/** Domain (no trailing dot) to zone type. */
export type Zones = Map<string, ZoneType>

/**
 * Zones per bulk command. The Unbound thread that runs a command answers no
 * DNS until it is done: small batches keep each pause to a few dozen
 * milliseconds, and let other commands (stats) pass in between.
 */
export const BATCH_SIZE = 5_000

function batches<T>(items: readonly T[]): T[][] {
  const result: T[][] = []
  for (let start = 0; start < items.length; start += BATCH_SIZE) result.push(items.slice(start, start + BATCH_SIZE))
  return result
}

export const zoneLine = (domain: string, type: ZoneType = 'always_nxdomain'): string => `${domain}. ${type}`

/** The name itself or its nearest parent found in `set`, or null. Never matches a top-level domain alone. */
function coveringName(domain: string, set: { has: (name: string) => boolean }, includeSelf: boolean): string | null {
  if (includeSelf && set.has(domain)) return domain
  let dot = domain.indexOf('.')
  while (dot !== -1) {
    const parent = domain.slice(dot + 1)
    if (!parent.includes('.')) return null
    if (set.has(parent)) return parent
    dot = domain.indexOf('.', dot + 1)
  }
  return null
}

/**
 * What subscribed lists block once merged: without allowed names, without
 * subdomains of another entry. The slow part with big lists, and manual
 * blocks do not change it: keep the result between two calls.
 */
export function mergeLists(lists: Iterable<readonly string[]>, allowed: readonly string[] = []): Set<string> {
  const allowedSet = new Set(allowed)
  function* blockable(): Generator<string> {
    for (const list of lists) {
      for (const domain of list) if (allowedSet.size === 0 || coveringName(domain, allowedSet, true) === null) yield domain
    }
  }
  return compactSet(blockable())
}

/** Every zone Unbound should hold: merged lists (from `mergeLists`), manual blocks and allowed names. */
export function desiredZones(
  manual: readonly string[],
  merged: ReadonlySet<string>,
  allowed: readonly string[] = [],
): Zones {
  const manualSet = new Set(manual)
  const zones: Zones = new Map()
  for (const domain of merged) {
    if (manualSet.size === 0 || coveringName(domain, manualSet, false) === null) zones.set(domain, 'always_nxdomain')
  }
  for (const domain of manualSet) {
    if (coveringName(domain, manualSet, false) === null && coveringName(domain, merged, false) === null) zones.set(domain, 'always_nxdomain')
  }

  const transparent = new Set(compactDomains(allowed).filter(domain =>
    coveringName(domain, manualSet, true) === null && coveringName(domain, zones, false) !== null))
  for (const domain of transparent) zones.set(domain, 'always_transparent')

  // A manual block dropped as a subdomain of a list entry must come back when
  // an allowed zone now sits between them.
  if (transparent.size > 0) {
    for (const domain of manualSet) {
      if (!zones.has(domain) && coveringName(domain, transparent, false) !== null) zones.set(domain, 'always_nxdomain')
    }
  }
  return zones
}

export interface ZoneDiff {
  add: [string, ZoneType][]
  remove: string[]
}

export function diffZones(applied: ReadonlyMap<string, ZoneType>, desired: ReadonlyMap<string, ZoneType>): ZoneDiff {
  const add: [string, ZoneType][] = []
  for (const [domain, type] of desired) if (applied.get(domain) !== type) add.push([domain, type])
  const remove = [...applied.keys()].filter(domain => !desired.has(domain))
  return { add, remove }
}

/**
 * Reads `list_local_zones` (`name. type` per line) and keeps the zones this
 * app creates. Unbound's built-in zones, and the ones local records create,
 * use other types and are left alone.
 */
export function parseOwnZones(text: string): Zones {
  const zones: Zones = new Map()
  for (const line of text.split('\n')) {
    const [name, type] = line.trim().split(/\s+/)
    if (isZoneType(type) && name && name.length > 1) zones.set(name.replace(/\.$/, ''), type)
  }
  return zones
}

export class BlockSync {
  /** What Unbound holds, or null when it must be read again (first use, restart, failure). */
  private applied: Zones | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly run: Run) {}

  /** Call after an Unbound restart: the next apply reads its zones again. */
  invalidate(): void {
    this.applied = null
  }

  /** Applies one desired set. Calls are serialized. */
  apply(desired: ReadonlyMap<string, ZoneType>): Promise<ZoneDiff> {
    const next = this.queue.then(async () => {
      try {
        const applied = this.applied ?? parseOwnZones(await this.run('list_local_zones'))
        this.applied = applied
        const diff = diffZones(applied, desired)
        for (const batch of batches(diff.remove)) {
          await this.run('local_zones_remove', batch.map(domain => `${domain}.`))
          for (const domain of batch) applied.delete(domain)
        }
        // An existing zone with another type is updated in place.
        for (const batch of batches(diff.add)) {
          await this.run('local_zones', batch.map(([domain, type]) => zoneLine(domain, type)))
          for (const [domain, type] of batch) applied.set(domain, type)
        }
        return diff
      }
      catch (error) {
        // Unknown state after a partial failure: read Unbound again next time.
        this.applied = null
        throw error
      }
    })
    this.queue = next.catch(() => undefined)
    return next
  }
}
