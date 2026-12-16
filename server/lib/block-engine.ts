import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BlockSync, desiredZones, mergeLists } from './blocks'
import type { Run } from './rules'
import type { Subscription, SubscriptionPatch } from './store'
import { refreshSubscription } from './subscriptions'
import type { FetchOptions } from './blocklist-fetch'

/**
 * All the heavy work on blocklists: downloads, parsing, list files on the
 * data volume, the in-memory copy of their domains, and sending Unbound the
 * difference. Lists reach a million domains, so this runs in a worker thread
 * (server/workers/blocks.ts): the main thread keeps answering DNS meanwhile.
 */

export interface DesiredBlocks {
  /** Domains blocked by hand. */
  manual: string[]
  allowed: string[]
  /** Ids of the subscriptions in use. */
  lists: string[]
}

export interface ListRefresh {
  patch: SubscriptionPatch
  /** True when new domains were stored and must be applied. */
  changed: boolean
}

export class BlockEngine {
  private readonly lists = new Map<string, string[]>()
  private readonly sync: BlockSync
  /** Last `mergeLists` result, with what it was made from. */
  private merged: { lists: string[][], allowed: string, domains: Set<string> } | null = null

  constructor(private readonly folder: string, run: Run, private readonly fetchOptions: FetchOptions = {}) {
    this.sync = new BlockSync(run)
  }

  /** Subscription ids are UUIDs created by the store, so the path stays inside the folder. */
  private path(id: string): string {
    return join(this.folder, `${id}.txt`)
  }

  private async load(id: string): Promise<string[] | null> {
    const cached = this.lists.get(id)
    if (cached) return cached
    try {
      const domains = (await readFile(this.path(id), 'utf8')).split('\n').filter(line => line !== '')
      this.lists.set(id, domains)
      return domains
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  private async save(id: string, domains: string[]): Promise<void> {
    const path = this.path(id)
    await mkdir(this.folder, { recursive: true })
    await writeFile(`${path}.tmp`, domains.join('\n') + '\n', { mode: 0o600 })
    await rename(`${path}.tmp`, path)
    this.lists.set(id, domains)
  }

  /** Downloads one list and stores its domains. A failed download is reported in the patch. */
  async refresh(subscription: Subscription, force: boolean): Promise<ListRefresh> {
    const hasCopy = (await this.load(subscription.id)) !== null
    const { patch, domains } = await refreshSubscription(subscription, new Date(), force || !hasCopy, this.fetchOptions)
    if (domains) await this.save(subscription.id, domains)
    return { patch, changed: domains !== null }
  }

  async forget(id: string): Promise<void> {
    this.lists.delete(id)
    await rm(this.path(id), { force: true })
  }

  /** Call after an Unbound restart: the next apply reads its zones again. */
  invalidate(): void {
    this.sync.invalidate()
  }

  /** Sends Unbound the difference between what it holds and what should be blocked or allowed. Throws on failure. */
  async apply(desired: DesiredBlocks): Promise<void> {
    const lists: string[][] = []
    for (const id of desired.lists) {
      const domains = await this.load(id)
      if (domains) lists.push(domains)
    }
    await this.sync.apply(desiredZones(desired.manual, this.merge(lists, desired.allowed), desired.allowed))
  }

  private merge(lists: string[][], allowed: string[]): Set<string> {
    const allowedKey = allowed.join(' ')
    const last = this.merged
    // A refreshed list is a new array, so comparing references is enough.
    if (last && last.allowed === allowedKey && last.lists.length === lists.length && last.lists.every((list, i) => list === lists[i])) {
      return last.domains
    }
    this.merged = { lists, allowed: allowedKey, domains: mergeLists(lists, allowed) }
    return this.merged.domains
  }
}
