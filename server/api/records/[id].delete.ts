import { removeRecord } from '../../lib/rules'

export default defineEventHandler(async (event) => {
  const store = useStore()
  const removed = await store.removeRecord(getRouterParam(event, 'id') ?? '')
  if (!removed) throw createError({ statusCode: 404, message: 'Record not found' })

  const { records } = await store.read()
  return applyToResolver(() => removeRecord(runControl, removed, records))
})
