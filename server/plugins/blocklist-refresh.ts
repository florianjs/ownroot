const FIRST_CHECK_DELAY_MS = 60_000
const CHECK_INTERVAL_MS = 60 * 60 * 1000

/**
 * Keeps subscribed blocklists fresh: every hour, downloads the lists that are
 * due (24 h after the last update, 1 h after a failure) and applies changes.
 */
export default defineNitroPlugin((nitro) => {
  const check = (): void => {
    refreshDueLists().catch(() => undefined)
  }

  const first = setTimeout(check, FIRST_CHECK_DELAY_MS)
  const timer = setInterval(check, CHECK_INTERVAL_MS)
  nitro.hooks.hook('close', () => {
    clearTimeout(first)
    clearInterval(timer)
  })
})
