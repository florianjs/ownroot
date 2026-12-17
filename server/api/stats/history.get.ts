import { isHistoryRange } from '../../lib/history'
import type { StatsHistory } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<StatsHistory> => {
  const range = getQuery(event).range ?? '24h'
  if (!isHistoryRange(range)) throw createError({ statusCode: 400, message: 'Pick a range: 1h, 24h, 7d or 30d' })
  const now = Math.floor(Date.now() / 1000)
  return { range, now, blockedCounted: useMode() === 'public', ...(await useHistory()).points(range, now) }
})
