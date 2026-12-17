import { sampleFromStats } from '../lib/history'
import { parseStats } from '../lib/unbound-control'

const SAMPLE_INTERVAL_MS = 60_000
const SAVE_EVERY_SAMPLES = 5

/**
 * Reads Unbound's counters once a minute for the stats page and saves the
 * history every 5 minutes and on shutdown. A missed sample leaves a gap.
 */
export default defineNitroPlugin((nitro) => {
  let samples = 0

  const take = async (): Promise<void> => {
    try {
      const stats = parseStats(await runControl('stats_noreset'))
      const history = await useHistory()
      history.record(sampleFromStats(stats, Math.floor(Date.now() / 1000), blockedAnswers.count))
      samples++
      if (samples % SAVE_EVERY_SAMPLES === 0) await saveHistory()
    }
    catch {
      // Resolver unreachable: no point for this minute.
    }
  }

  void take()
  const timer = setInterval(() => void take(), SAMPLE_INTERVAL_MS)
  nitro.hooks.hook('close', async () => {
    clearInterval(timer)
    await saveHistory().catch(() => undefined)
  })
})
