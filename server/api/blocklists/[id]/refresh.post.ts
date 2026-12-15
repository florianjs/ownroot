import type { BlocklistChange } from '#shared/types/api'

/** Downloads the list now, ignoring the cache headers. */
export default defineEventHandler(async (event): Promise<BlocklistChange> => {
  const { subscription, changed } = await refreshList(getRouterParam(event, 'id') ?? '', true)
  if (!subscription) throw createError({ statusCode: 404, message: 'This list is not in use' })
  const { applied } = changed ? await reconcileBlocks() : { applied: true }
  return { subscription: toSubscriptionView(subscription), applied }
})
