import type { UpdateStatus } from '#shared/types/api'

export default defineEventHandler((): UpdateStatus => {
  const { latest, available } = updateState()
  return {
    current: useRuntimeConfig().version,
    latest,
    available,
    checkEnabled: isUpdateCheckEnabled(),
    command: 'cd ownroot && scripts/update.sh',
  }
})
