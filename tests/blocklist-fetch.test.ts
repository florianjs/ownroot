import { describe, expect, it } from 'vitest'
import { ListFetchError, fetchList, normalizeListUrl } from '../server/lib/blocklist-fetch'

const noCache = { etag: null, lastModified: null }

/** Fake fetch that records the request and answers with the given response. */
function fakeFetch(respond: () => Response) {
  const requests: { url: string, headers: Record<string, string> }[] = []
  const fetch = (async (url: string, init?: RequestInit) => {
    requests.push({ url, headers: (init?.headers ?? {}) as Record<string, string> })
    return respond()
  }) as typeof globalThis.fetch
  return { fetch, requests }
}

function withUrl(response: Response, url: string): Response {
  Object.defineProperty(response, 'url', { value: url })
  return response
}

describe('normalizeListUrl', () => {
  it('accepts HTTPS addresses and drops the fragment', () => {
    expect(normalizeListUrl(' https://lists.example/ads.txt#top ')).toBe('https://lists.example/ads.txt')
  })

  it('refuses other schemes, credentials and garbage', () => {
    expect(normalizeListUrl('http://lists.example/ads.txt')).toBeNull()
    expect(normalizeListUrl('file:///etc/passwd')).toBeNull()
    expect(normalizeListUrl('https://user:secret@lists.example/ads.txt')).toBeNull()
    expect(normalizeListUrl('not a url')).toBeNull()
    expect(normalizeListUrl(`https://lists.example/${'a'.repeat(2100)}`)).toBeNull()
  })
})

describe('fetchList', () => {
  it('returns the text and the cache headers', async () => {
    const { fetch } = fakeFetch(() => new Response('ads.example.com\n', { headers: { etag: '"v1"', 'last-modified': 'Tue, 15 Dec 2026 11:00:00 GMT' } }))
    await expect(fetchList('https://lists.example/a.txt', noCache, { fetch })).resolves.toEqual({
      status: 'ok',
      text: 'ads.example.com\n',
      etag: '"v1"',
      lastModified: 'Tue, 15 Dec 2026 11:00:00 GMT',
    })
  })

  it('sends conditional headers and understands 304', async () => {
    const { fetch, requests } = fakeFetch(() => new Response(null, { status: 304 }))
    const result = await fetchList('https://lists.example/a.txt', { etag: '"v1"', lastModified: 'yesterday' }, { fetch })
    expect(result).toEqual({ status: 'not-modified' })
    expect(requests[0]?.headers).toMatchObject({ 'if-none-match': '"v1"', 'if-modified-since': 'yesterday', 'user-agent': 'ownroot' })
  })

  it('reports HTTP errors and network failures with a readable message', async () => {
    const notFound = fakeFetch(() => new Response('nope', { status: 404 }))
    await expect(fetchList('https://lists.example/a.txt', noCache, notFound)).rejects.toThrow('The list server answered 404')

    const down = { fetch: (async () => { throw new TypeError('fetch failed') }) as typeof globalThis.fetch }
    await expect(fetchList('https://lists.example/a.txt', noCache, down)).rejects.toThrow('Could not reach the list server')
  })

  it('stops a download that is too big, declared or not', async () => {
    const declared = fakeFetch(() => new Response('x', { headers: { 'content-length': '999999999' } }))
    await expect(fetchList('https://lists.example/a.txt', noCache, { ...declared, maxBytes: 1000 })).rejects.toThrow('too big')

    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('a.example.com\n'.repeat(100)))
      },
    })
    const undeclared = fakeFetch(() => new Response(stream))
    await expect(fetchList('https://lists.example/a.txt', noCache, { ...undeclared, maxBytes: 10_000 })).rejects.toThrow(ListFetchError)
  })

  it('refuses a redirect to plain HTTP', async () => {
    const { fetch } = fakeFetch(() => withUrl(new Response('a.example.com'), 'http://lists.example/a.txt'))
    await expect(fetchList('https://lists.example/a.txt', noCache, { fetch })).rejects.toThrow('non-HTTPS')
  })
})
