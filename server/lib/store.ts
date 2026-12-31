import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes, randomUUID } from 'node:crypto'
import type { RecordType } from './validation'
import { findCatalogEntry } from './blocklist-catalog'
import { createDotLabel } from './dot'

export interface Device {
  id: string
  name: string
  /** Secret path segment of this device's DoH URL. */
  token: string
  /** Secret first label of this device's DNS over TLS hostname (see `dot.ts`). */
  dotLabel: string
  createdAt: string
}

export interface LocalRecord {
  id: string
  name: string
  type: RecordType
  value: string
}

/** A public blocklist the resolver follows. Its domains live in a separate file. */
export interface Subscription {
  id: string
  /** Entry of the built-in catalogue, or null for a custom URL. */
  catalogId: string | null
  name: string
  url: string
  addedAt: string
  /** Last download that brought new content. */
  updatedAt: string | null
  /** Last attempt, successful or not. */
  checkedAt: string | null
  domainCount: number
  skipped: number
  etag: string | null
  lastModified: string | null
  /** Message of the last failed attempt; the last good copy stays in use. */
  error: string | null
}

export type SubscriptionPatch = Partial<Omit<Subscription, 'id' | 'catalogId' | 'url' | 'addedAt'>>

export interface State {
  version: 1
  devices: Device[]
  blocked: string[]
  records: LocalRecord[]
  subscriptions: Subscription[]
  /** Domains that subscribed lists must not block. Manual blocks still apply. */
  allowed: string[]
  /** Open DoH endpoint at /dns-query, for anyone, without a device token. Off by default. */
  openResolver: boolean
}

export class ConflictError extends Error {}

const emptyState = (): State => ({ version: 1, devices: [], blocked: [], records: [], subscriptions: [], allowed: [], openResolver: false })

/**
 * Small JSON file store. The whole state fits in memory (a handful of
 * devices and rules); writes are serialized and atomic (temp file + rename).
 */
export class Store {
  private loading: Promise<State> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  read(): Promise<State> {
    // One load shared by concurrent first callers, so a backfill runs once.
    this.loading ??= this.load().catch((error: unknown) => {
      this.loading = null
      throw error
    })
    return this.loading
  }

  private async load(): Promise<State> {
    let state: State
    try {
      const saved = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<State>
      // Files written before a field existed get its empty default.
      state = { ...emptyState(), ...saved }
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return emptyState()
    }
    // Devices added before DNS over TLS get their label once, saved right away so it never changes.
    const unlabeled = state.devices.filter(device => !device.dotLabel)
    for (const device of unlabeled) device.dotLabel = createDotLabel()
    // Built-in lists follow the catalogue. Keep the last good copy until the new source responds.
    let changed = unlabeled.length > 0
    for (const list of state.subscriptions) {
      if (!list.catalogId) continue
      const entry = findCatalogEntry(list.catalogId)
      if (!entry || entry.url === list.url) continue
      list.url = entry.url
      list.etag = null
      list.lastModified = null
      list.checkedAt = null
      list.error = null
      changed = true
    }
    if (changed) await this.save(state)
    return state
  }

  private async save(state: State): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const temporary = `${this.filePath}.tmp`
    await writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600 })
    await rename(temporary, this.filePath)
  }

  private mutate<T>(change: (state: State) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const state = await this.read()
      const result = change(state)
      await this.save(state)
      return result
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  addDevice(name: string): Promise<Device> {
    return this.mutate((state) => {
      if (state.devices.some(device => device.name === name)) throw new ConflictError('A device with this name already exists')
      const device: Device = {
        id: randomUUID(),
        name,
        token: randomBytes(24).toString('base64url'),
        dotLabel: createDotLabel(),
        createdAt: new Date().toISOString(),
      }
      state.devices.push(device)
      return device
    })
  }

  removeDevice(id: string): Promise<Device | null> {
    return this.mutate((state) => {
      const index = state.devices.findIndex(device => device.id === id)
      return index === -1 ? null : state.devices.splice(index, 1)[0]!
    })
  }

  setOpenResolver(open: boolean): Promise<void> {
    return this.mutate((state) => {
      state.openResolver = open
    })
  }

  addBlocked(domain: string): Promise<void> {
    return this.mutate((state) => {
      if (state.blocked.includes(domain)) throw new ConflictError('This domain is already blocked')
      if (state.allowed.includes(domain)) throw new ConflictError('This domain is on the allowlist. Remove it there first.')
      state.blocked.push(domain)
      state.blocked.sort()
    })
  }

  removeBlocked(domain: string): Promise<boolean> {
    return this.mutate((state) => {
      const index = state.blocked.indexOf(domain)
      if (index === -1) return false
      state.blocked.splice(index, 1)
      return true
    })
  }

  addAllowed(domain: string): Promise<void> {
    return this.mutate((state) => {
      if (state.allowed.includes(domain)) throw new ConflictError('This domain is already allowed')
      if (state.blocked.includes(domain)) throw new ConflictError('This domain is blocked by hand. Unblock it first.')
      state.allowed.push(domain)
      state.allowed.sort()
    })
  }

  removeAllowed(domain: string): Promise<boolean> {
    return this.mutate((state) => {
      const index = state.allowed.indexOf(domain)
      if (index === -1) return false
      state.allowed.splice(index, 1)
      return true
    })
  }

  addRecord(name: string, type: RecordType, value: string): Promise<LocalRecord> {
    return this.mutate((state) => {
      if (state.records.some(r => r.name === name && r.type === type && r.value === value)) {
        throw new ConflictError('This record already exists')
      }
      const record: LocalRecord = { id: randomUUID(), name, type, value }
      state.records.push(record)
      return record
    })
  }

  removeRecord(id: string): Promise<LocalRecord | null> {
    return this.mutate((state) => {
      const index = state.records.findIndex(record => record.id === id)
      return index === -1 ? null : state.records.splice(index, 1)[0]!
    })
  }

  addSubscription(input: { catalogId: string | null, name: string, url: string }): Promise<Subscription> {
    return this.mutate((state) => {
      if (state.subscriptions.some(s => s.url === input.url)) throw new ConflictError('This list is already in use')
      const subscription: Subscription = {
        id: randomUUID(),
        ...input,
        addedAt: new Date().toISOString(),
        updatedAt: null,
        checkedAt: null,
        domainCount: 0,
        skipped: 0,
        etag: null,
        lastModified: null,
        error: null,
      }
      state.subscriptions.push(subscription)
      return subscription
    })
  }

  updateSubscription(id: string, patch: SubscriptionPatch): Promise<Subscription | null> {
    return this.mutate((state) => {
      const subscription = state.subscriptions.find(s => s.id === id)
      if (!subscription) return null
      Object.assign(subscription, patch)
      return subscription
    })
  }

  removeSubscription(id: string): Promise<Subscription | null> {
    return this.mutate((state) => {
      const index = state.subscriptions.findIndex(s => s.id === id)
      return index === -1 ? null : state.subscriptions.splice(index, 1)[0]!
    })
  }
}
