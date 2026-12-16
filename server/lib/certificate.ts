import { X509Certificate } from 'node:crypto'

/**
 * Certificate for DNS over TLS: the domain and every name under it, so each
 * device hostname is covered. A wildcard needs the ACME DNS-01 challenge,
 * answered with a TXT record created through the DNS host's API.
 */

const RENEW_BEFORE_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export const certificateNames = (domain: string): string[] => [domain, `*.${domain}`]

export interface CertificateFacts {
  notAfter: Date
  names: string[]
}

/** Expiry and DNS names of a PEM certificate (the first one of a chain). Null when unreadable. */
export function readCertificate(pem: string): CertificateFacts | null {
  try {
    const certificate = new X509Certificate(pem)
    const names = (certificate.subjectAltName ?? '')
      .split(',')
      .map(entry => entry.trim())
      .filter(entry => entry.startsWith('DNS:'))
      .map(entry => entry.slice(4).toLowerCase())
    return { notAfter: new Date(certificate.validTo), names }
  }
  catch {
    return null
  }
}

/** True when there is no certificate, it misses a name, or it expires within 30 days. */
export function needsRenewal(facts: CertificateFacts | null, wanted: string[], now: number = Date.now()): boolean {
  if (!facts) return true
  if (!wanted.every(name => facts.names.includes(name.toLowerCase()))) return true
  return facts.notAfter.getTime() - now < RENEW_BEFORE_DAYS * DAY_MS
}

/** True when the certificate covers every name and has not expired: good enough while a renewal fails. */
export function isUsable(facts: CertificateFacts | null, wanted: string[], now: number = Date.now()): boolean {
  return facts !== null && wanted.every(name => facts.names.includes(name.toLowerCase())) && facts.notAfter.getTime() > now
}

/** Zones that may hold `name`, longest first: a.b.example.com → a.b.example.com, b.example.com, example.com. */
export function zoneCandidates(name: string): string[] {
  const labels = name.toLowerCase().replace(/^\*\./, '').split('.')
  const zones: string[] = []
  for (let i = 0; i <= labels.length - 2; i++) zones.push(labels.slice(i).join('.'))
  return zones
}

export class DnsApiError extends Error {}

type Fetch = (url: string, init: { method: string, headers: Record<string, string>, body?: string }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>

interface CloudflareEnvelope<T> {
  success: boolean
  errors?: { message?: string }[]
  result: T
}

/** The few Cloudflare DNS API calls the DNS-01 challenge needs. The token needs Zone.DNS:Edit. */
export class CloudflareDns {
  /** Zone id by record name. */
  private readonly zoneIds = new Map<string, string>()

  constructor(
    private readonly token: string,
    private readonly fetcher: Fetch = fetch,
    private readonly api = 'https://api.cloudflare.com/client/v4',
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.fetcher(`${this.api}${path}`, {
      method,
      headers: { 'authorization': `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const envelope = await response.json().catch(() => null) as CloudflareEnvelope<T> | null
    if (!response.ok || !envelope?.success) {
      const reason = envelope?.errors?.[0]?.message ?? `HTTP ${response.status}`
      throw new DnsApiError(`Cloudflare refused the request: ${reason}`)
    }
    return envelope.result
  }

  /** Finds the Cloudflare zone that holds `name`. */
  async zoneFor(name: string): Promise<string> {
    const cached = this.zoneIds.get(name)
    if (cached) return cached
    for (const zone of zoneCandidates(name)) {
      const found = await this.call<{ id: string }[]>('GET', `/zones?name=${encodeURIComponent(zone)}`)
      if (found[0]) {
        this.zoneIds.set(name, found[0].id)
        return found[0].id
      }
    }
    throw new DnsApiError(`No Cloudflare zone holds ${name}. Check that the token can see it.`)
  }

  /** Creates a TXT record and returns its id, to delete it afterwards. */
  async createTxt(name: string, value: string): Promise<string> {
    const zone = await this.zoneFor(name)
    const record = await this.call<{ id: string }>('POST', `/zones/${zone}/dns_records`, { type: 'TXT', name, content: `"${value}"`, ttl: 60 })
    return record.id
  }

  async deleteRecord(name: string, id: string): Promise<void> {
    const zone = await this.zoneFor(name)
    await this.call<unknown>('DELETE', `/zones/${zone}/dns_records/${id}`)
  }
}
