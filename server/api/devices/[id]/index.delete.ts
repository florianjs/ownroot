export default defineEventHandler(async (event) => {
  const removed = await useStore().removeDevice(getRouterParam(event, 'id') ?? '')
  if (!removed) throw createError({ statusCode: 404, message: 'Device not found' })
  return { removed: true }
})
