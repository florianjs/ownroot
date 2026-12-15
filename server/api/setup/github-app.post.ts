import { githubAppManifest, githubAppName, randomToken } from '../../lib/admin-auth'
import type { GithubAppForm } from '#shared/types/api'

/** Prepares the form the wizard posts to github.com to create a GitHub App for this server. */
export default defineEventHandler(async (event): Promise<GithubAppForm> => {
  if (!(await isSetupNeeded())) throw createError({ statusCode: 409, message: 'This server is already set up. Sign in instead.' })
  const session = await useAdminSession(event)
  if (session.data.setup !== true || !useSetupGate().isOpen) throw createError({ statusCode: 401, message: 'Enter the setup code first' })

  const callbackUrl = githubCallbackUrl(event)
  const homepageUrl = callbackUrl.replace(/\/api\/auth\/github\/callback$/, '/')
  const state = randomToken()
  await session.update({ manifest: { state, startedAt: Date.now() } })
  const manifest = githubAppManifest({
    name: githubAppName(new URL(homepageUrl).host),
    homepageUrl,
    callbackUrl,
    redirectUrl: githubAppRedirectUrl(event),
  })
  return { action: `https://github.com/settings/apps/new?state=${state}`, manifest: JSON.stringify(manifest) }
})
