import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as acme from 'acme-client'
import { findBySecret } from '../lib/auth'
import { CloudflareDns, certificateNames, isUsable, needsRenewal, readCertificate } from '../lib/certificate'
import { RCODE_REFUSED, RCODE_SERVFAIL, errorAnswer } from '../lib/dns-wire'
import { dotHostFor } from '../lib/dot'
import type { DotClient } from '../lib/dot-server'
import { PUBLIC_MAX_QUERY_LENGTH } from '../lib/public-resolver'
import type { Device } from '../lib/store'
import type { DotStatus } from '#shared/types/api'

/** What the dashboard shows about DNS over TLS. */
export const dotStatus: DotStatus = { state: 'off', message: null, expiresAt: null }

/** DoT runs in public mode, with a domain and a DNS API token for the wildcard certificate. */
export function isDotConfigured(): boolean {
  const { domain, dotCloudflareToken } = useRuntimeConfig()
  return useMode() === 'public' && domain.length > 0 && dotCloudflareToken.length > 0
}

/** Android private DNS hostname of a device, once DoT is set up. */
export function dotHostOf(device: Device): string | null {
  return isDotConfigured() ? dotHostFor(device.dotLabel, useRuntimeConfig().domain) : null
}

export interface CertificatePair { key: string, cert: string }

const directory = () => join(useRuntimeConfig().dataDir, 'dot')

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  }
  catch {
    return null
  }
}

/** Seconds Let's Encrypt is given before it looks for the TXT records Cloudflare just published. */
const PROPAGATION_WAIT_MS = 15_000

async function orderCertificate(domain: string): Promise<CertificatePair> {
  const { dotCloudflareToken, dotAcmeEmail, dotAcmeStaging } = useRuntimeConfig()
  const dir = directory()
  await mkdir(dir, { recursive: true, mode: 0o700 })

  const accountPath = join(dir, 'account.key')
  let accountKey = await readOptional(accountPath)
  if (!accountKey) {
    accountKey = (await acme.crypto.createPrivateEcdsaKey()).toString()
    await writeFile(accountPath, accountKey, { mode: 0o600 })
  }

  const client = new acme.Client({
    directoryUrl: dotAcmeStaging ? acme.directory.letsencrypt.staging : acme.directory.letsencrypt.production,
    accountKey,
  })
  const [key, csr] = await acme.crypto.createCsr(
    { commonName: domain, altNames: certificateNames(domain) },
    await acme.crypto.createPrivateEcdsaKey(),
  )

  const dns = new CloudflareDns(dotCloudflareToken)
  const records = new Map<string, string>()
  const cert = await client.auto({
    csr,
    email: dotAcmeEmail || undefined,
    termsOfServiceAgreed: true,
    challengePriority: ['dns-01'],
    // The app's own DNS may have cached the missing record: wait instead of checking.
    skipChallengeVerification: true,
    challengeCreateFn: async (authz, _challenge, value) => {
      const name = `_acme-challenge.${authz.identifier.value}`
      records.set(value, await dns.createTxt(name, value))
      await new Promise(resolve => setTimeout(resolve, PROPAGATION_WAIT_MS))
    },
    challengeRemoveFn: async (authz, _challenge, value) => {
      const id = records.get(value)
      if (id) await dns.deleteRecord(`_acme-challenge.${authz.identifier.value}`, id)
    },
  })

  const pair = { key: key.toString(), cert }
  await writeFile(join(dir, 'cert.key'), pair.key, { mode: 0o600 })
  await writeFile(join(dir, 'cert.pem'), pair.cert, { mode: 0o600 })
  return pair
}

/**
 * The saved certificate, renewed first when it is missing, expires within
 * 30 days or does not cover the domain. When the renewal fails, a saved
 * certificate that still works is kept and `renewalError` says why.
 */
export async function ensureDotCertificate(): Promise<CertificatePair & { renewed: boolean, renewalError: string | null }> {
  const names = certificateNames(useRuntimeConfig().domain)
  const dir = directory()
  const [key, cert] = await Promise.all([readOptional(join(dir, 'cert.key')), readOptional(join(dir, 'cert.pem'))])
  const saved = key && cert ? { key, cert } : null
  const facts = saved && readCertificate(saved.cert)

  let pair = saved
  let renewalError: string | null = null
  if (!saved || needsRenewal(facts, names)) {
    try {
      pair = await orderCertificate(useRuntimeConfig().domain)
    }
    catch (error) {
      if (!isUsable(facts, names)) throw error
      renewalError = error instanceof Error ? error.message : 'unknown error'
    }
  }
  dotStatus.expiresAt = readCertificate(pair!.cert)?.notAfter.toISOString() ?? null
  return { ...pair!, renewed: pair !== saved, renewalError }
}

function findDevice(devices: Device[], label: string): Device | null {
  return findBySecret(devices, label, device => device.dotLabel)
}

/** Who may open a DoT connection: a current device, or anyone when the public resolver is open. */
export async function acceptDotClient(client: DotClient): Promise<boolean> {
  const state = await useStore().read()
  if (client.name.kind === 'device') return findDevice(state.devices, client.name.label) !== null
  return client.name.kind === 'public' && isPublicResolverOpen(state)
}

/**
 * Answers one DoT query. The device (or the open public resolver) is checked
 * again on every query, so removing a device cuts its open connections too.
 */
export async function answerDotQuery(query: Uint8Array, client: DotClient): Promise<Uint8Array | null> {
  const state = await useStore().read()
  try {
    if (client.name.kind === 'device') {
      const device = findDevice(state.devices, client.name.label)
      if (!device) return null
      if (!takeDeviceAllowance(device.id)) return errorAnswer(query, RCODE_REFUSED)
      return await askUnbound(query)
    }
    if (!isPublicResolverOpen(state) || query.length > PUBLIC_MAX_QUERY_LENGTH) return null
    if (!takePublicAllowance(client.address)) return null
    return await answerPublicQuery(query, state)
  }
  catch {
    // Unbound did not answer: tell the client instead of leaving it waiting.
    return errorAnswer(query, RCODE_SERVFAIL)
  }
}
