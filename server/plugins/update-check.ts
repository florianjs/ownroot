const FIRST_CHECK_MS = 30_000
const CHECK_EVERY_MS = 12 * 60 * 60_000

/** Looks for a new ownroot release twice a day, unless NUXT_UPDATE_CHECK=false. */
export default defineNitroPlugin((nitro) => {
  if (!isUpdateCheckEnabled()) return
  const first = setTimeout(() => void checkForUpdate(), FIRST_CHECK_MS)
  const timer = setInterval(() => void checkForUpdate(), CHECK_EVERY_MS)
  nitro.hooks.hook('close', () => {
    clearTimeout(first)
    clearInterval(timer)
  })
})
