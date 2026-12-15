import { describe, expect, it } from 'vitest'
import type { Subscription } from '../server/lib/store'
import { isDue, refreshSubscription } from '../server/lib/subscriptions'

const now = new Date('2026-12-15T12:00:00Z')
const hoursAgo = (hours: number): string => new Date(now.getTime() - hours * 3_600_000).toISOString()

const base: Subscription = {
  id: 'id-1',
  catalogId: null,
  name: 'Test list',
  url: 'https://lists.example/a.txt',
  addedAt: hoursAgo(100),
  updatedAt: null,
  checkedAt: null,
  domainCount: 0,
  skipped: 0,
  etag: null,
  lastModified: null,
  error: null,
}

const answering = (response: () => Response) => ({ fetch: (async () => response()) as typeof globalThis.fetch })

describe('isDue', () => {
  it('is due when never checked, after 24 h, or 1 h after a failure', () => {
    expect(isDue(base, now)).toBe(true)
    expect(isDue({ ...base, checkedAt: hoursAgo(23) }, now)).toBe(false)
    expect(isDue({ ...base, checkedAt: hoursAgo(24) }, now)).toBe(true)
    expect(isDue({ ...base, checkedAt: hoursAgo(1), error: 'The list server answered 500' }, now)).toBe(true)
    expect(isDue({ ...base, checkedAt: hoursAgo(0.5), error: 'The list server answered 500' }, now)).toBe(false)
  })
})

describe('refreshSubscription', () => {
  it('parses a new copy and records its counts and cache headers', async () => {
    const outcome = await refreshSubscription(base, now, false, answering(() =>
      new Response('||ads.example.com^\n||1.2.3.4^\n', { headers: { etag: '"v2"' } })))
    expect(outcome.domains).toEqual(['ads.example.com'])
    expect(outcome.patch).toEqual({
      checkedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      domainCount: 1,
      skipped: 1,
      etag: '"v2"',
      lastModified: null,
      error: null,
    })
  })

  it('keeps the last copy when the list did not change', async () => {
    const outcome = await refreshSubscription({ ...base, etag: '"v1"', error: 'old error' }, now, false, answering(() => new Response(null, { status: 304 })))
    expect(outcome).toEqual({ patch: { checkedAt: now.toISOString(), error: null }, domains: null })
  })

  it('keeps the last copy and records the error when the download fails', async () => {
    const outcome = await refreshSubscription(base, now, false, answering(() => new Response('', { status: 503 })))
    expect(outcome).toEqual({ patch: { checkedAt: now.toISOString(), error: 'The list server answered 503' }, domains: null })
  })

  it('refuses a list with nothing DNS can block', async () => {
    const outcome = await refreshSubscription(base, now, false, answering(() => new Response('<html>Not a list</html>\n')))
    expect(outcome.domains).toBeNull()
    expect(outcome.patch.error).toBe('This list has no domain that DNS can block')
  })

  it('ignores cache headers when forced', async () => {
    const seen: unknown[] = []
    const fetch = (async (_url: string, init?: RequestInit) => {
      seen.push(init?.headers)
      return new Response('a.example.com\n')
    }) as typeof globalThis.fetch
    await refreshSubscription({ ...base, etag: '"v1"' }, now, true, { fetch })
    expect(seen[0]).not.toHaveProperty('if-none-match')
  })
})
