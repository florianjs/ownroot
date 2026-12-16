import { replayRecords } from '../lib/rules'
import { parseStats } from '../lib/unbound-control'

const CHECK_INTERVAL_MS = 15_000

/**
 * Rules live in Unbound's memory. This replays them when the app starts and
 * whenever Unbound's uptime goes backwards, which means it restarted.
 */
export default defineNitroPlugin((nitro) => {
  let lastUptime: number | null = null

  const check = async (): Promise<void> => {
    try {
      const uptime = parseStats(await runControl('stats_noreset'))['time.up'] ?? 0
      if (lastUptime === null || uptime < lastUptime) {
        try {
          await replayRecords(runControl, (await useStore().read()).records)
        }
        finally {
          // A problem with the records must never leave the server without its blocks.
          // Unbound's zones are unknown after a restart: read them, then send the difference.
          await useBlockClient().invalidate()
          await applyBlocks()
        }
      }
      lastUptime = uptime
    }
    catch {
      // Resolver unreachable: force a replay as soon as it answers again.
      lastUptime = null
    }
  }

  void check()
  const timer = setInterval(() => void check(), CHECK_INTERVAL_MS)
  nitro.hooks.hook('close', () => clearInterval(timer))
})
