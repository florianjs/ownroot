/** Stops following a list. Its domains are unblocked, except those blocked by hand or by another list. */
export default defineEventHandler(async (event) => {
  const removed = await useStore().removeSubscription(getRouterParam(event, 'id') ?? '')
  if (!removed) throw createError({ statusCode: 404, message: 'This list is not in use' })
  await deleteList(removed.id)
  return reconcileBlocks()
})
