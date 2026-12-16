import { join } from 'node:path'
import type { H3Event } from 'h3'
import { AuthStore, SetupGate, hasSignInMethod, type AuthSettings } from '../lib/admin-auth'

let store: AuthStore | null = null
let cached: AuthSettings | null = null
const gate = new SetupGate()

function useAuthStore(): AuthStore {
  store ??= new AuthStore(join(useRuntimeConfig().dataDir, 'auth.json'))
  return store
}

/** Throws when the file exists but cannot be used: nobody signs in, and the wizard stays closed. Tried again each time. */
export async function readAuthSettings(): Promise<AuthSettings> {
  try {
    cached ??= await useAuthStore().read()
  }
  catch (error) {
    const reason = (error as NodeJS.ErrnoException).code ?? 'damaged file'
    throw createError({ statusCode: 503, message: `The sign-in settings (auth.json on the data volume) cannot be read: ${reason}. DNS keeps working.` })
  }
  return cached
}

export async function saveAuthSettings(settings: AuthSettings): Promise<void> {
  await useAuthStore().write(settings)
  cached = settings
}

/** Password from `.env`, from installs made before the wizard existed. */
export const legacyPassword = (): string => useRuntimeConfig().adminPassword

/** True until the wizard has saved a way to sign in. */
export async function isSetupNeeded(): Promise<boolean> {
  if (legacyPassword()) return false
  return !hasSignInMethod(await readAuthSettings())
}

export const useSetupGate = (): SetupGate => gate

/** Where GitHub sends the browser back. Public mode: the HTTPS domain; LAN and dev: the address in use. */
export function githubCallbackUrl(event: H3Event): string {
  const { domain } = useRuntimeConfig()
  const origin = useMode() === 'public' && domain && !import.meta.dev ? `https://${domain}` : getRequestURL(event).origin
  return `${origin}/api/auth/github/callback`
}

/** Sign-in methods kept in memory between "Connect GitHub" and the callback, during setup only. */
export interface PendingSetup {
  passwordHash: string | null
  github: { clientId: string, clientSecret: string, callbackUrl: string }
  expiresAt: number
}

let pending: PendingSetup | null = null
export const PENDING_SETUP_MS = 10 * 60_000

export function setPendingSetup(value: PendingSetup | null): void {
  pending = value
}

export function takePendingSetup(now = Date.now()): PendingSetup | null {
  const value = pending && pending.expiresAt > now ? pending : null
  pending = null
  return value
}

/** Opens the wizard and prints its code in the app logs (`docker compose logs app`). */
export function openSetupGate(): void {
  if (gate.isOpen) return
  const { domain, setupCode } = useRuntimeConfig()
  const code = gate.open(setupCode.trim() || undefined)
  // The code sits after "#": browsers never send that part, so it stays out of proxy logs.
  const link = domain && useMode() === 'public' && !import.meta.dev ? `https://${domain}/setup#code=${code}` : `/setup#code=${code}`
  console.log(`\n  ownroot is not set up yet.\n  Open ${link}\n  or enter this setup code: ${code}\n`)
}

/** GitHub App created from the wizard's manifest, waiting for "Finish setup". Server memory only: it holds the secret. */
export interface CreatedAppPending {
  clientId: string
  clientSecret: string
  name: string
  htmlUrl: string
  callbackUrl: string
  expiresAt: number
}

let createdApp: CreatedAppPending | null = null

export function setCreatedApp(value: CreatedAppPending | null): void {
  createdApp = value
}

export function getCreatedApp(now = Date.now()): CreatedAppPending | null {
  return createdApp && createdApp.expiresAt > now ? createdApp : null
}

/** Address GitHub sends the browser to after "Create GitHub App". */
export function githubAppRedirectUrl(event: H3Event): string {
  return githubCallbackUrl(event).replace(/\/api\/auth\/github\/callback$/, '/api/setup/github-app')
}
