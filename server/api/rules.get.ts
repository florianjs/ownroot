import type { Rules } from '#shared/types/api'

export default defineEventHandler(async (): Promise<Rules> => {
  const state = await useStore().read()
  return { blocked: state.blocked, allowed: state.allowed, records: state.records }
})
