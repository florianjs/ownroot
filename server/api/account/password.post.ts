import { RateLimiter } from '../../lib/auth'
import { changePassword } from '../../lib/admin-auth'

const limiter = new RateLimiter(5, 60_000)

/** Sets or changes the admin password. Every other browser is signed out; this one stays signed in. */
export default defineEventHandler(async (event) => {
  const client = clientAddress(event)
  if (!limiter.allow(client)) throw createError({ statusCode: 429, message: 'Too many attempts. Wait a minute and try again.' })

  const current = await readStringField(event, 'current')
  const password = await readStringField(event, 'password')
  const result = await changePassword(await readAuthSettings(), { current, password }, legacyPassword())
  if (!result.ok) throw createError({ statusCode: result.statusCode, message: result.message })

  await saveAuthSettings(result.settings)
  limiter.reset(client)
  await signInAsAdmin(event)
  return { changed: true }
})
