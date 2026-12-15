import { RateLimiter } from '../../lib/auth'

const limiter = new RateLimiter(5, 60_000)

/** Checks the one-time setup code printed in the app logs. */
export default defineEventHandler(async (event) => {
  if (!(await isSetupNeeded())) throw createError({ statusCode: 409, message: 'This server is already set up. Sign in instead.' })
  const client = clientAddress(event)
  if (!limiter.allow(client)) throw createError({ statusCode: 429, message: 'Too many attempts. Wait a minute and try again.' })
  const code = await readStringField(event, 'code')
  if (!useSetupGate().check(code)) throw createError({ statusCode: 401, message: 'Wrong setup code. Copy it again from the app logs.' })
  limiter.reset(client)
  const session = await useAdminSession(event)
  await session.update({ setup: true })
  return { unlocked: true }
})
