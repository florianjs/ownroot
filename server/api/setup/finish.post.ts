import {
  emptyAuthSettings, githubAuthorizeUrl, githubClientProblem, hashPassword, passwordProblem, randomToken,
} from '../../lib/admin-auth'
import type { SetupFinish } from '#shared/types/api'

interface FinishBody {
  password?: unknown
  /** `{ created: true }` uses the GitHub App made from the manifest. */
  github?: { clientId?: unknown, clientSecret?: unknown, created?: unknown } | null
}

/**
 * Last wizard step. Password only: saved now. With GitHub: kept in memory
 * and saved once GitHub confirms the admin's account (see the callback).
 */
export default defineEventHandler(async (event): Promise<SetupFinish> => {
  if (!(await isSetupNeeded())) throw createError({ statusCode: 409, message: 'This server is already set up. Sign in instead.' })
  const session = await useAdminSession(event)
  if (session.data.setup !== true || !useSetupGate().isOpen) {
    throw createError({ statusCode: 401, message: 'Enter the setup code first' })
  }

  const body = (await readBody<FinishBody>(event)) ?? {}
  const password = typeof body.password === 'string' && body.password.length > 0 ? body.password : null
  const created = body.github?.created === true ? getCreatedApp() : null
  if (body.github?.created === true && !created) {
    throw createError({ statusCode: 400, message: 'The GitHub app was not created yet, or it expired. Create it again.' })
  }
  const github = created
    ? { clientId: created.clientId, clientSecret: created.clientSecret }
    : body.github && typeof body.github === 'object'
      ? { clientId: String(body.github.clientId ?? '').trim(), clientSecret: String(body.github.clientSecret ?? '').trim() }
      : null
  if (!password && !github) throw createError({ statusCode: 400, message: 'Choose at least one way to sign in' })

  if (password) {
    const problem = passwordProblem(password)
    if (problem) throw createError({ statusCode: 400, message: problem })
  }
  if (github && !created) {
    const problem = githubClientProblem(github.clientId, github.clientSecret)
    if (problem) throw createError({ statusCode: 400, message: problem })
  }
  const passwordHash = password ? await hashPassword(password) : null

  if (!github) {
    await saveAuthSettings({ ...emptyAuthSettings(), passwordHash, github: null })
    useSetupGate().close()
    await signInAsAdmin(event, { setup: false })
    return { redirect: '/' }
  }

  const callbackUrl = githubCallbackUrl(event)
  setPendingSetup({ passwordHash, github: { ...github, callbackUrl }, expiresAt: Date.now() + PENDING_SETUP_MS })
  const state = randomToken()
  const verifier = randomToken()
  await session.update({ oauth: { state, verifier, purpose: 'setup', startedAt: Date.now() } })
  return { redirect: githubAuthorizeUrl({ clientId: github.clientId, callbackUrl, state, verifier }) }
})
