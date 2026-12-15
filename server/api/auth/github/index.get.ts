import { githubAuthorizeUrl, randomToken } from '../../../lib/admin-auth'

/** "Sign in with GitHub": sends the browser to GitHub with a fresh state and PKCE verifier. */
export default defineEventHandler(async (event) => {
  const { github } = await readAuthSettings()
  if (!github?.accounts.length) return sendRedirect(event, '/login?error=github-off')
  const session = await useAdminSession(event)
  const state = randomToken()
  const verifier = randomToken()
  await session.update({ oauth: { state, verifier, purpose: 'login', startedAt: Date.now() } })
  return sendRedirect(event, githubAuthorizeUrl({ clientId: github.clientId, callbackUrl: github.callbackUrl, state, verifier }))
})
