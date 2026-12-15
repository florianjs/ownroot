import { safeEqual } from '../../../lib/auth'
import { GithubError, emptyAuthSettings, findGithubAccount, githubUserFromCode, type GithubAccount } from '../../../lib/admin-auth'

const MAX_FLOW_MS = 10 * 60_000

const fetchGithub: Parameters<typeof githubUserFromCode>[0] = (url, init) => fetch(url, init)

/**
 * GitHub sends the browser back here. Both sign-in and the wizard's
 * "Connect GitHub" end here; the session says which one started.
 */
export default defineEventHandler(async (event) => {
  const session = await useAdminSession(event)
  const flow = session.data.oauth
  await session.update({ oauth: undefined })
  const back = flow?.purpose === 'setup' ? '/setup' : '/login'
  const failWith = (reason: string) => sendRedirect(event, `${back}?error=${reason}`)

  const query = getQuery(event)
  if (query.error === 'access_denied') return failWith('github-denied')
  const code = typeof query.code === 'string' ? query.code : ''
  const state = typeof query.state === 'string' ? query.state : ''
  if (!flow || !code || !state || !safeEqual(state, flow.state) || Date.now() - flow.startedAt > MAX_FLOW_MS) {
    return failWith('github-expired')
  }

  if (flow.purpose === 'setup') {
    const pending = takePendingSetup()
    if (!pending || session.data.setup !== true || !(await isSetupNeeded())) return failWith('github-expired')
    let account: GithubAccount
    try {
      account = await githubUserFromCode(fetchGithub, { ...pending.github, code, verifier: flow.verifier })
    }
    catch (error) {
      return failWith(error instanceof GithubError ? `github-${error.reason}` : 'github-failed')
    }
    await saveAuthSettings({ ...emptyAuthSettings(), passwordHash: pending.passwordHash, github: { ...pending.github, accounts: [account] } })
    useSetupGate().close()
    setCreatedApp(null)
    await signInAsAdmin(event, { setup: false })
    return sendRedirect(event, '/')
  }

  const settings = await readAuthSettings()
  if (!settings.github) return failWith('github-off')
  let account: GithubAccount
  try {
    account = await githubUserFromCode(fetchGithub, { ...settings.github, code, verifier: flow.verifier })
  }
  catch (error) {
    return failWith(error instanceof GithubError ? `github-${error.reason}` : 'github-failed')
  }
  if (!findGithubAccount(settings, account.id)) return failWith('github-not-allowed')
  await signInAsAdmin(event)
  return sendRedirect(event, '/')
})
