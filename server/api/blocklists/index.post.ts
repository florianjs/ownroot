import { findCatalogEntry } from '../../lib/blocklist-catalog'
import { normalizeListUrl } from '../../lib/blocklist-fetch'
import { normalizeListName } from '../../lib/validation'
import type { BlocklistChange } from '#shared/types/api'

/**
 * Follows a list: `{ catalogId }` for a built-in one, `{ url, name }` for a custom one.
 * Downloads it right away; if that fails, the list is kept with its error and retried later.
 */
export default defineEventHandler(async (event): Promise<BlocklistChange> => {
  const body: unknown = await readBody(event)
  const field = (key: string): unknown => typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined

  let input: { catalogId: string | null, name: string, url: string }
  const catalogId = field('catalogId')
  if (typeof catalogId === 'string') {
    const entry = findCatalogEntry(catalogId)
    if (!entry) throw createError({ statusCode: 400, message: 'Unknown list' })
    input = { catalogId: entry.id, name: entry.name, url: entry.url }
  }
  else {
    const rawUrl = field('url')
    const rawName = field('name')
    const url = typeof rawUrl === 'string' ? normalizeListUrl(rawUrl) : null
    if (!url) throw createError({ statusCode: 400, message: 'Enter the HTTPS address of a list' })
    const name = typeof rawName === 'string' ? normalizeListName(rawName) : null
    if (!name) throw createError({ statusCode: 400, message: 'Give the list a name of 60 characters at most' })
    input = { catalogId: null, name, url }
  }

  const created = await useStore().addSubscription(input).catch(rethrowConflict)
  const { subscription, changed } = await refreshList(created.id, true)
  const { applied } = changed ? await reconcileBlocks() : { applied: true }
  setResponseStatus(event, 201)
  return { subscription: toSubscriptionView(subscription ?? created), applied }
})
