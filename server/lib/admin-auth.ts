import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { safeEqual } from './auth'

/**
 * How the admin signs in: a password (scrypt hash) and/or a GitHub account.
 * Saved in `<data>/auth.json` by the first-run wizard.
 */

export interface GithubAccount {
  /** Numeric GitHub user id: logins can be renamed, ids cannot. */
  id: number
  login: string
}

export interface GithubSettings {
  clientId: string
  clientSecret: string
  /** The callback URL registered in the GitHub OAuth App. */
  callbackUrl: string
  accounts: GithubAccount[]
}

export interface AuthSettings {
  version: 1
  passwordHash: string | null
  github: GithubSettings | null
  /** Bumped when the password changes: sessions signed in with an older value are signed out. */
  sessionGeneration: number
}

export const emptyAuthSettings = (): AuthSettings => ({ version: 1, passwordHash: null, github: null, sessionGeneration: 0 })

/** True once at least one way to sign in exists. */
export function hasSignInMethod(settings: AuthSettings): boolean {
  return settings.passwordHash !== null || (settings.github?.accounts.length ?? 0) > 0
}

// --- Password ---------------------------------------------------------------

export const MIN_PASSWORD_LENGTH = 12
const MAX_PASSWORD_LENGTH = 256
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 32 }

/** A message the wizard can show, or null when the password is acceptable. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters`
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters`
  return null
}

function derive(password: string, salt: Buffer, options: ScryptOptions & { keylen: number }): Promise<Buffer> {
  const { keylen, ...rest } = options
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFC'), salt, keylen, { ...rest, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

/** `scrypt$N$r$p$salt$hash`, salt and hash in base64url. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, SCRYPT)
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, N, r, p, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !N || !r || !p || !salt || !hash) return false
  if (password.length > MAX_PASSWORD_LENGTH) return false
  const expected = Buffer.from(hash, 'base64url')
  const key = await derive(password, Buffer.from(salt, 'base64url'), { N: Number(N), r: Number(r), p: Number(p), keylen: expected.length })
  return key.length === expected.length && timingSafeEqual(key, expected)
}

export type PasswordChange =
  | { ok: true, settings: AuthSettings }
  | { ok: false, statusCode: 400 | 401, message: string }

/**
 * Sets a new password. The current one is required when there is one: the hash, or else the
 * plain password from an older `.env`. An admin who signs in with GitHub only may add one freely.
 * Every other browser is signed out.
 */
export async function changePassword(
  settings: AuthSettings,
  input: { current: string, password: string },
  legacyPassword: string,
): Promise<PasswordChange> {
  const problem = passwordProblem(input.password)
  if (problem) return { ok: false, statusCode: 400, message: problem }
  const currentValid = settings.passwordHash
    ? await verifyPassword(input.current, settings.passwordHash)
    : legacyPassword ? safeEqual(input.current, legacyPassword) : true
  if (!currentValid) return { ok: false, statusCode: 401, message: 'The current password is wrong' }
  return {
    ok: true,
    settings: { ...settings, passwordHash: await hashPassword(input.password), sessionGeneration: settings.sessionGeneration + 1 },
  }
}

// --- Setup code -------------------------------------------------------------

/** No 0/O, 1/I/L: the code is read from logs and typed by hand. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** One-time code that unlocks the first-run wizard. Printed in the app logs, never stored. */
export class SetupGate {
  private code: string | null = null

  /** Uses `preset` (from `.env`, written by init.sh) when given, otherwise a random code. */
  open(preset?: string): string {
    if (preset) this.code ??= preset
    this.code ??= Array.from({ length: 3 }, () =>
      Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''),
    ).join('-')
    return this.code
  }

  get isOpen(): boolean {
    return this.code !== null
  }

  /** Accepts the code typed with or without dashes, in any case. */
  check(typed: string): boolean {
    if (!this.code) return false
    const clean = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, '')
    return safeEqual(clean(typed), clean(this.code))
  }

  close(): void {
    this.code = null
  }
}

// --- GitHub OAuth -----------------------------------------------------------

const GITHUB = 'https://github.com'
const GITHUB_API = 'https://api.github.com'

/** Rough shape checks: GitHub's own answer is the real test. */
export function githubClientProblem(clientId: string, clientSecret: string): string | null {
  if (!/^[A-Za-z0-9._-]{8,64}$/.test(clientId)) return 'This does not look like a GitHub client ID'
  if (!/^[A-Za-z0-9_]{20,128}$/.test(clientSecret)) return 'This does not look like a GitHub client secret'
  return null
}

/** Random value for `state` and the PKCE verifier (43 characters, base64url). */
export const randomToken = (): string => randomBytes(32).toString('base64url')

export const pkceChallenge = (verifier: string): string => createHash('sha256').update(verifier).digest('base64url')

export function githubAuthorizeUrl(options: { clientId: string, callbackUrl: string, state: string, verifier: string }): string {
  const url = new URL('/login/oauth/authorize', GITHUB)
  url.search = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.callbackUrl,
    // No scope: the public profile is enough to read the user id.
    scope: '',
    state: options.state,
    code_challenge: pkceChallenge(options.verifier),
    code_challenge_method: 'S256',
    allow_signup: 'false',
  }).toString()
  return url.toString()
}

export type GithubFailure = 'credentials' | 'callback' | 'unreachable' | 'failed'

export class GithubError extends Error {
  constructor(readonly reason: GithubFailure, message: string) {
    super(message)
  }
}

/** Messages for the reasons, shown on the sign-in and setup pages. */
export const GITHUB_FAILURES: Record<GithubFailure, string> = {
  credentials: 'GitHub refused the client ID or secret',
  callback: 'The callback URL does not match the one in the GitHub OAuth App',
  unreachable: 'GitHub could not be reached. Try again.',
  failed: 'GitHub did not confirm the sign-in. Try again.',
}

const fail = (reason: GithubFailure): GithubError => new GithubError(reason, GITHUB_FAILURES[reason])

type Fetch = (url: string, init: { method?: string, headers: Record<string, string>, body?: string, signal?: AbortSignal }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>

const HEADERS = { 'accept': 'application/json', 'user-agent': 'ownroot' }
const TIMEOUT_MS = 10_000

/** Trades the callback `code` for the GitHub user it belongs to. */
export async function githubUserFromCode(
  fetcher: Fetch,
  options: { clientId: string, clientSecret: string, callbackUrl: string, code: string, verifier: string },
): Promise<GithubAccount> {
  let tokenAnswer: unknown
  try {
    const response = await fetcher(`${GITHUB}/login/oauth/access_token`, {
      method: 'POST',
      headers: { ...HEADERS, 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: options.clientId,
        client_secret: options.clientSecret,
        code: options.code,
        redirect_uri: options.callbackUrl,
        code_verifier: options.verifier,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    tokenAnswer = await response.json()
  }
  catch {
    throw fail('unreachable')
  }
  const token = (tokenAnswer as { access_token?: unknown }).access_token
  if (typeof token !== 'string' || !token) {
    const code = (tokenAnswer as { error?: unknown }).error
    throw fail(code === 'incorrect_client_credentials' ? 'credentials' : code === 'redirect_uri_mismatch' ? 'callback' : 'failed')
  }

  let user: unknown
  try {
    const response = await fetcher(`${GITHUB_API}/user`, {
      headers: { ...HEADERS, authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(String(response.status))
    user = await response.json()
  }
  catch {
    throw fail('unreachable')
  }
  const { id, login } = (user ?? {}) as { id?: unknown, login?: unknown }
  if (typeof id !== 'number' || typeof login !== 'string') throw fail('failed')
  return { id, login }
}

// --- GitHub App from a manifest ---------------------------------------------
// The wizard posts a manifest to github.com/settings/apps/new; the admin clicks
// "Create", GitHub sends back a code, and the server trades it for the app's
// client ID and secret. Nothing to copy by hand.

const APP_NAME_MAX = 34

/** "ownroot dns.example.com", cut to GitHub's 34 characters. GitHub lets the admin edit it. */
export function githubAppName(host: string): string {
  return `ownroot ${host}`.slice(0, APP_NAME_MAX).trim()
}

export function githubAppManifest(options: { name: string, homepageUrl: string, callbackUrl: string, redirectUrl: string }) {
  return {
    name: options.name,
    url: options.homepageUrl,
    description: 'Sign-in to an ownroot DNS resolver dashboard.',
    // Webhooks off: the app is only used to sign in.
    hook_attributes: { url: options.homepageUrl, active: false },
    redirect_url: options.redirectUrl,
    callback_urls: [options.callbackUrl],
    request_oauth_on_install: false,
    public: false,
    // No permission: signing in only reads the public profile.
    default_permissions: {},
    default_events: [],
  }
}

export interface CreatedGithubApp {
  clientId: string
  clientSecret: string
  name: string
  htmlUrl: string
}

/** Trades the manifest `code` (valid one hour) for the new app's credentials. */
export async function githubAppFromManifestCode(fetcher: Fetch, code: string): Promise<CreatedGithubApp> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(code)) throw fail('failed')
  let answer: unknown
  try {
    const response = await fetcher(`${GITHUB_API}/app-manifests/${code}/conversions`, {
      method: 'POST',
      headers: { ...HEADERS, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    answer = await response.json()
    if (!response.ok) throw fail('failed')
  }
  catch (error) {
    if (error instanceof GithubError) throw error
    throw fail('unreachable')
  }
  const { client_id: clientId, client_secret: clientSecret, name, html_url: htmlUrl } = (answer ?? {}) as Record<string, unknown>
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string' || typeof name !== 'string' || typeof htmlUrl !== 'string') {
    throw fail('failed')
  }
  return { clientId, clientSecret, name, htmlUrl }
}

/** Matches by id only; the stored login is just for display. */
export function findGithubAccount(settings: AuthSettings, id: number): GithubAccount | null {
  return settings.github?.accounts.find(account => account.id === id) ?? null
}

// --- Storage ----------------------------------------------------------------

export class AuthStore {
  constructor(private readonly path: string) {}

  async read(): Promise<AuthSettings> {
    let raw: string
    try {
      raw = await readFile(this.path, 'utf8')
    }
    catch (error) {
      // Only a missing file means "not set up yet". Any other failure (permissions,
      // disk) must not reopen the wizard on a server that has an admin.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return emptyAuthSettings()
    }
    const parsed = JSON.parse(raw) as Partial<AuthSettings>
    if (parsed.version !== 1) throw new Error(`Unknown auth settings format in ${this.path}`)
    return { ...emptyAuthSettings(), ...parsed }
  }

  /** Atomic write, readable by the app user only: it holds the GitHub client secret. */
  async write(settings: AuthSettings): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    await writeFile(`${this.path}.tmp`, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
    await rename(`${this.path}.tmp`, this.path)
  }
}
