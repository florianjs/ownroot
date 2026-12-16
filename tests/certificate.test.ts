import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CloudflareDns, DnsApiError, certificateNames, isUsable, needsRenewal, readCertificate, zoneCandidates } from '../server/lib/certificate'

const PEM = readFileSync(join(__dirname, 'fixtures', 'dot-test.pem'), 'utf8')
const DAY = 24 * 60 * 60 * 1000

describe('certificate checks', () => {
  const facts = readCertificate(PEM)!
  const wanted = certificateNames('dns.example.com')

  it('reads names and expiry', () => {
    expect(facts.names).toEqual(['dns.example.com', '*.dns.example.com'])
    expect(facts.notAfter.getUTCFullYear()).toBeGreaterThan(2030)
    expect(readCertificate('not a certificate')).toBeNull()
  })

  it('renews when missing, when a name is missing, or within 30 days of expiry', () => {
    const expiry = facts.notAfter.getTime()
    expect(needsRenewal(null, wanted)).toBe(true)
    expect(needsRenewal(facts, wanted, expiry - 31 * DAY)).toBe(false)
    expect(needsRenewal(facts, wanted, expiry - 29 * DAY)).toBe(true)
    expect(needsRenewal(facts, certificateNames('other.example.com'), expiry - 60 * DAY)).toBe(true)
  })

  it('keeps a certificate in use until it expires, when a renewal fails', () => {
    const expiry = facts.notAfter.getTime()
    expect(isUsable(facts, wanted, expiry - DAY)).toBe(true)
    expect(isUsable(facts, wanted, expiry + DAY)).toBe(false)
    expect(isUsable(facts, certificateNames('other.example.com'), expiry - DAY)).toBe(false)
    expect(isUsable(null, wanted)).toBe(false)
  })
})

describe('zoneCandidates', () => {
  it('lists parent zones, longest first, without the wildcard', () => {
    expect(zoneCandidates('_acme-challenge.dns.Example.com')).toEqual(['_acme-challenge.dns.example.com', 'dns.example.com', 'example.com'])
    expect(zoneCandidates('*.example.com')).toEqual(['example.com'])
  })
})

describe('CloudflareDns', () => {
  function fakeApi(zones: Record<string, string>) {
    const calls: { method: string, url: string, body?: string, auth: string }[] = []
    const fetcher = async (url: string, init: { method: string, headers: Record<string, string>, body?: string }) => {
      calls.push({ method: init.method, url, body: init.body, auth: init.headers.authorization! })
      const zone = new URL(url).searchParams.get('name')
      let result: unknown = { id: 'rec-1' }
      if (zone !== null) result = zones[zone] ? [{ id: zones[zone] }] : []
      if (url.includes('/fail')) return { ok: false, status: 403, json: async () => ({ success: false, errors: [{ message: 'Authentication error' }] }) }
      return { ok: true, status: 200, json: async () => ({ success: true, result }) }
    }
    return { calls, dns: new CloudflareDns('secret', fetcher, 'https://cf.test') }
  }

  it('finds the zone, creates a quoted TXT record and deletes it', async () => {
    const { calls, dns } = fakeApi({ 'example.com': 'zone-1' })
    const name = '_acme-challenge.dns.example.com'
    expect(await dns.createTxt(name, 'abc')).toBe('rec-1')
    await dns.deleteRecord(name, 'rec-1')
    expect(calls.map(call => `${call.method} ${call.url}`)).toEqual([
      'GET https://cf.test/zones?name=_acme-challenge.dns.example.com',
      'GET https://cf.test/zones?name=dns.example.com',
      'GET https://cf.test/zones?name=example.com',
      'POST https://cf.test/zones/zone-1/dns_records',
      'DELETE https://cf.test/zones/zone-1/dns_records/rec-1',
    ])
    expect(JSON.parse(calls[3]!.body!)).toEqual({ type: 'TXT', name, content: '"abc"', ttl: 60 })
    expect(calls.every(call => call.auth === 'Bearer secret')).toBe(true)
  })

  it('says when no zone matches or Cloudflare refuses', async () => {
    await expect(fakeApi({}).dns.createTxt('_acme-challenge.dns.example.com', 'x')).rejects.toThrow('No Cloudflare zone holds')
    const failing = new CloudflareDns('secret', async () => ({ ok: false, status: 403, json: async () => ({ success: false, errors: [{ message: 'Authentication error' }] }) }), 'https://cf.test')
    await expect(failing.zoneFor('example.com')).rejects.toThrow(new DnsApiError('Cloudflare refused the request: Authentication error'))
  })
})
