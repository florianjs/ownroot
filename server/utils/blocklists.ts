import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BlockSync, desiredZones } from '../lib/blocks'
import { isDue, refreshSubscription } from '../lib/subscriptions'
import type { Subscription } from '../lib/store'
import type { BlocklistSubscriptionView } from '#shared/types/api'

/**
 * Nitro glue for blocklists: list files on the data volume, the in-memory
 * copy of their domains, and applying manual blocks plus lists to Unbound.
 */

const lists = new Map<string, string[]>()
const inFlight = new Map<string, Promise<RefreshResult>>()
let blockSync: BlockSync | null = null

export function useBlockSync(): BlockSync {
  blockSync ??= new BlockSync(runControl)
  return blockSync
}

/** Subscription ids are UUIDs created by the store, so the path stays inside the folder. */
const listPath = (id: string): string => join(useRuntimeConfig().dataDir, 'blocklists', `${id}.txt`)

async function loadList(id: string): Promise<string[] | null> {
  const cached = lists.get(id)
  if (cached) return cached
  try {
    const domains = (await readFile(listPath(id), 'utf8')).split('\n').filter(line => line !== '')
    lists.set(id, domains)
    return domains
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function saveList(id: string, domains: string[]): Promise<void> {
  const path = listPath(id)
  await mkdir(join(useRuntimeConfig().dataDir, 'blocklists'), { recursive: true })
  await writeFile(`${path}.tmp`, domains.join('\n') + '\n', { mode: 0o600 })
  await rename(`${path}.tmp`, path)
  lists.set(id, domains)
}

export async function deleteList(id: string): Promise<void> {
  lists.delete(id)
  await rm(listPath(id), { force: true })
}

/** Sends Unbound the difference between what it holds and what should be blocked or allowed. Throws on failure. */
export async function applyBlocks(): Promise<void> {
  const state = await useStore().read()
  const loaded: string[][] = []
  for (const subscription of state.subscriptions) {
    const domains = await loadList(subscription.id)
    if (domains) loaded.push(domains)
  }
  await useBlockSync().apply(desiredZones(state.blocked, loaded, state.allowed))
}

/** Same as `applyBlocks`, for API routes: a failure is replayed later by the resolver sync. */
export function reconcileBlocks(): Promise<{ applied: boolean }> {
  return applyToResolver(applyBlocks)
}

export interface RefreshResult {
  subscription: Subscription | null
  /** True when new domains were stored and must be applied. */
  changed: boolean
}

/** Downloads one list now. Concurrent calls for the same list share one download. */
export function refreshList(id: string, force = false): Promise<RefreshResult> {
  const running = inFlight.get(id)
  if (running) return running

  const run = (async (): Promise<RefreshResult> => {
    const subscription = (await useStore().read()).subscriptions.find(s => s.id === id)
    if (!subscription) return { subscription: null, changed: false }

    const hasCopy = (await loadList(id)) !== null
    const outcome = await refreshSubscription(subscription, new Date(), force || !hasCopy)
    if (outcome.domains) await saveList(id, outcome.domains)
    const updated = await useStore().updateSubscription(id, outcome.patch)
    if (!updated) {
      // Removed while downloading: do not leave its file behind.
      await deleteList(id)
      return { subscription: null, changed: false }
    }
    return { subscription: updated, changed: outcome.domains !== null }
  })()

  inFlight.set(id, run)
  return run.finally(() => inFlight.delete(id))
}

/** Refreshes every list whose time has come, then applies the result once. */
export async function refreshDueLists(): Promise<void> {
  const now = new Date()
  const due = (await useStore().read()).subscriptions.filter(s => isDue(s, now))
  let changed = false
  for (const subscription of due) changed = (await refreshList(subscription.id)).changed || changed
  if (changed) await reconcileBlocks()
}

export function toSubscriptionView(subscription: Subscription): BlocklistSubscriptionView {
  const { id, catalogId, name, url, addedAt, updatedAt, checkedAt, domainCount, skipped, error } = subscription
  return { id, catalogId, name, url, addedAt, updatedAt, checkedAt, domainCount, skipped, error }
}
