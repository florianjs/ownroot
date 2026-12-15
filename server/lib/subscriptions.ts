import { parseBlocklist } from './blocklist'
import { ListFetchError, fetchList, type FetchOptions } from './blocklist-fetch'
import type { Subscription, SubscriptionPatch } from './store'

export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000
/** A failed download is tried again sooner than a good one is refreshed. */
export const RETRY_INTERVAL_MS = 60 * 60 * 1000
export const MAX_LIST_DOMAINS = 1_000_000

export interface RefreshOutcome {
  patch: SubscriptionPatch
  /** New domains to store and apply, or null when the last good copy stays. */
  domains: string[] | null
}

export function isDue(subscription: Subscription, now: Date): boolean {
  if (subscription.checkedAt === null) return true
  const interval = subscription.error === null ? REFRESH_INTERVAL_MS : RETRY_INTERVAL_MS
  return now.getTime() - new Date(subscription.checkedAt).getTime() >= interval
}

/**
 * Downloads and parses one list. Never throws: a failure is recorded in the
 * patch and the previous domains stay in use.
 * `force` ignores the cache headers (first download, or the local copy is gone).
 */
export async function refreshSubscription(
  subscription: Subscription,
  now: Date,
  force: boolean,
  options: FetchOptions = {},
): Promise<RefreshOutcome> {
  const checkedAt = now.toISOString()
  try {
    const cache = force
      ? { etag: null, lastModified: null }
      : { etag: subscription.etag, lastModified: subscription.lastModified }
    const result = await fetchList(subscription.url, cache, options)
    if (result.status === 'not-modified') return { patch: { checkedAt, error: null }, domains: null }

    const { domains, skipped } = parseBlocklist(result.text)
    if (domains.length === 0) throw new ListFetchError('This list has no domain that DNS can block')
    if (domains.length > MAX_LIST_DOMAINS) throw new ListFetchError('This list has more than 1,000,000 domains')

    return {
      patch: {
        checkedAt,
        updatedAt: checkedAt,
        domainCount: domains.length,
        skipped,
        etag: result.etag,
        lastModified: result.lastModified,
        error: null,
      },
      domains,
    }
  }
  catch (error) {
    const message = error instanceof ListFetchError ? error.message : 'Could not update this list'
    return { patch: { checkedAt, error: message }, domains: null }
  }
}
