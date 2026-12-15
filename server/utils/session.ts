import type { H3Event } from 'h3'
import { safeEqual } from '../lib/auth'

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7
const MIN_SESSION_PASSWORD_LENGTH = 32

interface SessionData {
  admin?: boolean
  /** `sessionGeneration` of auth.json at sign-in. Absent in sessions made before it existed: 0. */
  generation?: number
  /** The setup code was accepted: the wizard may save sign-in methods. */
  setup?: boolean
  /** A GitHub sign-in in progress. */
  oauth?: { state: string, verifier: string, purpose: 'login' | 'setup', startedAt: number }
  /** A GitHub App creation from a manifest in progress (setup only). */
  manifest?: { state: string, startedAt: number }
}

export function hasSessionSecret(): boolean {
  return useRuntimeConfig().sessionPassword.length >= MIN_SESSION_PASSWORD_LENGTH
}

export function useAdminSession(event: H3Event) {
  if (!hasSessionSecret()) {
    throw createError({ statusCode: 503, message: 'Set NUXT_SESSION_PASSWORD (32+ characters) in .env first' })
  }
  return useSession<SessionData>(event, {
    name: 'ownroot',
    password: useRuntimeConfig().sessionPassword,
    maxAge: SESSION_MAX_AGE_SECONDS,
    // Lax, not Strict: the GitHub callback is a top-level navigation coming from github.com.
    // Lax still keeps the cookie off cross-site POST requests.
    // LAN mode is served over plain HTTP on the local network.
    cookie: { httpOnly: true, sameSite: 'lax', secure: useMode() === 'public' && !import.meta.dev },
  })
}

/** API clients (scripts, a future desktop app) may send `Authorization: Bearer <NUXT_API_KEY>`. */
function hasValidApiKey(event: H3Event): boolean {
  const { apiKey } = useRuntimeConfig()
  const header = getHeader(event, 'authorization') ?? ''
  return apiKey.length > 0 && header.startsWith('Bearer ') && safeEqual(header.slice(7), apiKey)
}

export async function isAdmin(event: H3Event): Promise<boolean> {
  if (hasValidApiKey(event)) return true
  if (!hasSessionSecret()) return false
  const session = await useAdminSession(event)
  if (session.data.admin !== true) return false
  return (session.data.generation ?? 0) === (await readAuthSettings()).sessionGeneration
}

/** Marks the browser as signed in, for the current session generation. */
export async function signInAsAdmin(event: H3Event, extra: Partial<SessionData> = {}): Promise<void> {
  const session = await useAdminSession(event)
  const { sessionGeneration } = await readAuthSettings()
  await session.update({ ...extra, admin: true, generation: sessionGeneration })
}

/** Client address for rate limits. X-Forwarded-For is trusted only behind the bundled proxy. */
export function clientAddress(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: useMode() === 'public' }) ?? 'unknown'
}
