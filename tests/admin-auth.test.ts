import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AuthStore, GithubError, SetupGate, changePassword, emptyAuthSettings, findGithubAccount, githubAuthorizeUrl, githubClientProblem,
  githubAppFromManifestCode, githubAppManifest, githubAppName, githubUserFromCode, hasSignInMethod, hashPassword, passwordProblem, pkceChallenge, randomToken, verifyPassword,
} from '../server/lib/admin-auth'

describe('passwords', () => {
  it('verifies the right password only', async () => {
    const hash = await hashPassword('correct horse battery')
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/)
    expect(await verifyPassword('correct horse battery', hash)).toBe(true)
    expect(await verifyPassword('correct horse batterY', hash)).toBe(false)
    expect(await verifyPassword('', hash)).toBe(false)
  })

  it('salts every hash', async () => {
    expect(await hashPassword('same password here')).not.toBe(await hashPassword('same password here'))
  })

  it('refuses a malformed stored hash', async () => {
    expect(await verifyPassword('anything long', 'plain-text')).toBe(false)
    expect(await verifyPassword('anything long', 'bcrypt$1$2$3$4$5')).toBe(false)
  })

  it('asks for a long enough password', () => {
    expect(passwordProblem('short')).toMatch(/at least 12/)
    expect(passwordProblem('twelve chars')).toBeNull()
    expect(passwordProblem('x'.repeat(257))).toMatch(/at most/)
  })
})

describe('changePassword', () => {
  const next = 'a brand new password'

  it('needs the current password when a hash exists, and bumps the session generation', async () => {
    const settings = { ...emptyAuthSettings(), passwordHash: await hashPassword('the old password'), sessionGeneration: 2 }
    expect(await changePassword(settings, { current: 'wrong password!', password: next }, '')).toMatchObject({ ok: false, statusCode: 401 })
    const result = await changePassword(settings, { current: 'the old password', password: next }, '')
    if (!result.ok) throw new Error(result.message)
    expect(result.settings.sessionGeneration).toBe(3)
    expect(await verifyPassword(next, result.settings.passwordHash ?? '')).toBe(true)
    expect(await verifyPassword('the old password', result.settings.passwordHash ?? '')).toBe(false)
  })

  it('checks the plain .env password of older installs', async () => {
    const settings = emptyAuthSettings()
    expect(await changePassword(settings, { current: 'nope', password: next }, 'legacy password')).toMatchObject({ ok: false, statusCode: 401 })
    expect((await changePassword(settings, { current: 'legacy password', password: next }, 'legacy password')).ok).toBe(true)
  })

  it('lets a GitHub-only admin add a password without a current one', async () => {
    expect((await changePassword(emptyAuthSettings(), { current: '', password: next }, '')).ok).toBe(true)
  })

  it('refuses a short password before checking anything', async () => {
    expect(await changePassword(emptyAuthSettings(), { current: '', password: 'short' }, '')).toMatchObject({ ok: false, statusCode: 400 })
  })
})

describe('SetupGate', () => {
  it('accepts its code once open, in any case and without dashes', () => {
    const gate = new SetupGate()
    expect(gate.check('anything')).toBe(false)
    const code = gate.open()
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    expect(gate.open()).toBe(code)
    expect(gate.check(code)).toBe(true)
    expect(gate.check(code.toLowerCase().replaceAll('-', ''))).toBe(true)
    expect(gate.check('AAAA-AAAA-AAAA')).toBe(false)
  })

  it('refuses everything once closed', () => {
    const gate = new SetupGate()
    const code = gate.open()
    gate.close()
    expect(gate.isOpen).toBe(false)
    expect(gate.check(code)).toBe(false)
  })
})

describe('sign-in methods', () => {
  it('needs a password or a connected GitHub account', () => {
    expect(hasSignInMethod(emptyAuthSettings())).toBe(false)
    expect(hasSignInMethod({ ...emptyAuthSettings(), passwordHash: 'scrypt$x' })).toBe(true)
    const github = { clientId: 'Ov23liabcdef', clientSecret: 's'.repeat(40), callbackUrl: 'https://d/cb', accounts: [] }
    expect(hasSignInMethod({ ...emptyAuthSettings(), github })).toBe(false)
    expect(hasSignInMethod({ ...emptyAuthSettings(), github: { ...github, accounts: [{ id: 1, login: 'a' }] } })).toBe(true)
  })

  it('matches GitHub accounts by id, not by login', () => {
    const settings = { ...emptyAuthSettings(), github: { clientId: 'x', clientSecret: 'y', callbackUrl: 'z', accounts: [{ id: 42, login: 'florian' }] } }
    expect(findGithubAccount(settings, 42)?.login).toBe('florian')
    expect(findGithubAccount(settings, 43)).toBeNull()
    expect(findGithubAccount(emptyAuthSettings(), 42)).toBeNull()
  })
})

describe('GitHub OAuth', () => {
  it('checks the shape of the client credentials', () => {
    expect(githubClientProblem('Ov23liAbCdEf1234', 'a'.repeat(40))).toBeNull()
    expect(githubClientProblem('bad id!', 'a'.repeat(40))).toMatch(/client ID/)
    expect(githubClientProblem('Ov23liAbCdEf1234', 'short')).toMatch(/secret/)
  })

  it('builds an authorize URL with state and an S256 challenge', () => {
    const verifier = randomToken()
    expect(verifier).toHaveLength(43)
    const url = new URL(githubAuthorizeUrl({ clientId: 'Ov23li', callbackUrl: 'https://dns.example.com/api/auth/github/callback', state: 'st', verifier }))
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize')
    expect(url.searchParams.get('redirect_uri')).toBe('https://dns.example.com/api/auth/github/callback')
    expect(url.searchParams.get('state')).toBe('st')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toBe(pkceChallenge(verifier))
    expect(url.searchParams.get('code_challenge')).not.toBe(verifier)
  })

  it('is base64url SHA-256 without padding (value from openssl)', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFXjrSAYI')).toBe('r1FpyopDNLBsuRl-f2O2sK8sdAmvYPENpbcLeqqCFns')
  })

  const options = { clientId: 'id', clientSecret: 'secret', callbackUrl: 'https://d/cb', code: 'code', verifier: 'v' }
  const reply = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) })

  it('trades the code for the user and sends the verifier', async () => {
    const calls: { url: string, body?: string, auth?: string }[] = []
    const user = await githubUserFromCode((url, init) => {
      calls.push({ url, body: init.body, auth: init.headers.authorization })
      return url.endsWith('/access_token') ? reply({ access_token: 'gho_x' }) : reply({ id: 42, login: 'florian' })
    }, options)
    expect(user).toEqual({ id: 42, login: 'florian' })
    expect(JSON.parse(calls[0]!.body!)).toMatchObject({ code: 'code', code_verifier: 'v', redirect_uri: 'https://d/cb' })
    expect(calls[1]).toMatchObject({ url: 'https://api.github.com/user', auth: 'Bearer gho_x' })
  })

  it('explains GitHub refusals', async () => {
    await expect(githubUserFromCode(() => reply({ error: 'incorrect_client_credentials' }), options)).rejects.toThrow(/client ID or secret/)
    await expect(githubUserFromCode(() => reply({ error: 'redirect_uri_mismatch' }), options)).rejects.toThrow(/callback URL/)
    await expect(githubUserFromCode(() => reply({ error: 'bad_verification_code' }), options)).rejects.toBeInstanceOf(GithubError)
    await expect(githubUserFromCode(() => Promise.reject(new Error('offline')), options)).rejects.toThrow(/could not be reached/)
    await expect(githubUserFromCode(url => url.endsWith('/access_token') ? reply({ access_token: 't' }) : reply({ id: '42' }), options)).rejects.toMatchObject({ reason: 'failed' })
  })
})

describe('GitHub App from a manifest', () => {
  const reply = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 201 : 404, json: () => Promise.resolve(body) })

  it('names the app after the server, within 34 characters', () => {
    expect(githubAppName('dns.example.com')).toBe('ownroot dns.example.com')
    expect(githubAppName('a-very-long-subdomain.example-domain.com').length).toBeLessThanOrEqual(34)
  })

  it('asks for no permission, no webhook, and our callback', () => {
    const manifest = githubAppManifest({ name: 'ownroot d', homepageUrl: 'https://d/', callbackUrl: 'https://d/api/auth/github/callback', redirectUrl: 'https://d/api/setup/github-app' })
    expect(manifest).toMatchObject({
      public: false,
      default_permissions: {},
      hook_attributes: { active: false },
      callback_urls: ['https://d/api/auth/github/callback'],
      redirect_url: 'https://d/api/setup/github-app',
    })
  })

  it('trades the code for the app credentials', async () => {
    let called = ''
    const app = await githubAppFromManifestCode((url) => {
      called = url
      return reply({ client_id: 'Iv23abc', client_secret: 'sec', name: 'ownroot d', html_url: 'https://github.com/apps/ownroot-d', pem: 'not kept' })
    }, 'abc123')
    expect(called).toBe('https://api.github.com/app-manifests/abc123/conversions')
    expect(app).toEqual({ clientId: 'Iv23abc', clientSecret: 'sec', name: 'ownroot d', htmlUrl: 'https://github.com/apps/ownroot-d' })
  })

  it('refuses odd codes and failed conversions', async () => {
    await expect(githubAppFromManifestCode(() => reply({}), '../etc')).rejects.toMatchObject({ reason: 'failed' })
    await expect(githubAppFromManifestCode(() => reply({ message: 'Not Found' }, false), 'abc')).rejects.toMatchObject({ reason: 'failed' })
    await expect(githubAppFromManifestCode(() => Promise.reject(new Error('down')), 'abc')).rejects.toMatchObject({ reason: 'unreachable' })
  })
})

describe('AuthStore', () => {
  it('starts empty, saves privately and reads back', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'ownroot-auth-')), 'auth.json')
    const store = new AuthStore(path)
    expect(await store.read()).toEqual(emptyAuthSettings())
    await store.write({ ...emptyAuthSettings(), passwordHash: 'scrypt$1' })
    expect((await store.read()).passwordHash).toBe('scrypt$1')
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect(await readFile(path, 'utf8')).toContain('"version": 1')
  })

  it('reads files written before sessions had a generation as generation 0', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'ownroot-auth-')), 'auth.json')
    await writeFile(path, '{"version": 1, "passwordHash": "scrypt$1", "github": null}')
    expect((await new AuthStore(path).read()).sessionGeneration).toBe(0)
  })

  it('refuses an unreadable file instead of reopening the wizard', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'ownroot-auth-')), 'auth.json')
    await writeFile(path, '{"version": 7}')
    await expect(new AuthStore(path).read()).rejects.toThrow(/Unknown/)
    await writeFile(path, 'not json')
    await expect(new AuthStore(path).read()).rejects.toThrow()
    // A failure other than "no such file": the path is a folder.
    await expect(new AuthStore(tmpdir()).read()).rejects.toThrow(/EISDIR/)
  })
})
