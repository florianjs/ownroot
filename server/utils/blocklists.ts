import { join } from 'node:path'
import blocksWorkerSource from '#blocks-worker'
import { BlockClient } from '../lib/block-client'
import { isDue } from '../lib/subscriptions'
import type { Subscription } from '../lib/store'
import type { BlocklistSubscriptionView } from '#shared/types/api'

/**
 * Nitro glue for blocklists. The work itself (downloads, parsing, comparing
 * a million domains, talking to Unbound) happens in a worker thread, so DNS
 * answers are not held up meanwhile.
 */

const inFlight = new Map<string, Promise<RefreshResult>>()
let client: BlockClient | null = null

export function useBlockClient(): BlockClient {
  const { dataDir, controlSocket } = useRuntimeConfig()
  client ??= new BlockClient(blocksWorkerSource, { folder: join(dataDir, 'blocklists'), controlSocket })
  return client
}

export const deleteList = (id: string): Promise<void> => useBlockClient().forget(id)

/** Sends Unbound the difference between what it holds and what should be blocked or allowed. Throws on failure. */
export async function applyBlocks(): Promise<void> {
  const { blocked, allowed, subscriptions } = await useStore().read()
  await useBlockClient().apply({ manual: blocked, allowed, lists: subscriptions.map(s => s.id) })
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

    const { patch, changed } = await useBlockClient().refresh(subscription, force)
    const updated = await useStore().updateSubscription(id, patch)
    if (!updated) {
      // Removed while downloading: do not leave its file behind.
      await deleteList(id)
      return { subscription: null, changed: false }
    }
    return { subscription: updated, changed }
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
