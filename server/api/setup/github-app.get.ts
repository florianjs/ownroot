import { safeEqual } from '../../lib/auth'
import { GITHUB_FAILURES, GithubError, githubAppFromManifestCode } from '../../lib/admin-auth'

const MAX_FLOW_MS = 60 * 60_000

/** Small page shown in the GitHub tab: no script, no external file. */
function page(title: string, text: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#e7efff;font:16px/1.5 system-ui,sans-serif;color:#101930}main{max-width:26rem;margin:1rem;padding:2rem;background:#fff;border-radius:24px;box-shadow:0 24px 70px -12px #16366535}h1{margin:0 0 .5rem;font-size:1.5rem}p{margin:0;color:#586783}</style>
</head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`
}

/** GitHub sends the browser here after "Create GitHub App" (manifest flow). */
export default defineEventHandler(async (event) => {
  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  setHeader(event, 'cache-control', 'no-store')
  const session = await useAdminSession(event)
  const flow = session.data.manifest
  await session.update({ manifest: undefined })

  const query = getQuery(event)
  const code = typeof query.code === 'string' ? query.code : ''
  const state = typeof query.state === 'string' ? query.state : ''
  if (!flow || !code || !state || !safeEqual(state, flow.state) || Date.now() - flow.startedAt > MAX_FLOW_MS
    || session.data.setup !== true || !(await isSetupNeeded())) {
    setResponseStatus(event, 400)
    return page('This link expired', 'Go back to the setup tab and click "Create the GitHub app" again.')
  }

  try {
    const app = await githubAppFromManifestCode((url, init) => fetch(url, init), code)
    setCreatedApp({ ...app, callbackUrl: githubCallbackUrl(event), expiresAt: Date.now() + MAX_FLOW_MS })
  }
  catch (error) {
    setResponseStatus(event, 502)
    const reason = error instanceof GithubError ? error.reason : 'failed'
    return page('GitHub app not created', `${GITHUB_FAILURES[reason]} Go back to the setup tab and try again.`)
  }
  return page('GitHub app created', 'You can close this tab and go back to the setup tab to finish.')
})
