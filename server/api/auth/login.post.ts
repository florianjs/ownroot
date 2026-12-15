import { RateLimiter, safeEqual } from '../../lib/auth'
import { verifyPassword } from '../../lib/admin-auth'

const limiter = new RateLimiter(5, 60_000)

export default defineEventHandler(async (event) => {
  const session = await useAdminSession(event)
  const client = clientAddress(event)
  if (!limiter.allow(client)) throw createError({ statusCode: 429, message: 'Too many attempts. Wait a minute and try again.' })

  const password = await readStringField(event, 'password')
  const { passwordHash } = await readAuthSettings()
  const legacy = legacyPassword()
  if (!passwordHash && !legacy) throw createError({ statusCode: 400, message: 'Password sign-in is off on this server' })

  const valid = passwordHash ? await verifyPassword(password, passwordHash) : safeEqual(password, legacy)
  if (!valid) throw createError({ statusCode: 401, message: 'Wrong password' })

  limiter.reset(client)
  await session.update({ admin: true })
  return { authenticated: true }
})
