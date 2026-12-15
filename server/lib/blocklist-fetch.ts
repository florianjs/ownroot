/**
 * Downloads a blocklist. Runs on the server, never in the browser.
 * HTTPS only, with a time limit and a size limit, and conditional requests
 * so an unchanged list is not downloaded again.
 */

export const MAX_LIST_BYTES = 64 * 1024 * 1024
export const FETCH_TIMEOUT_MS = 60_000
const MAX_URL_LENGTH = 2048

export class ListFetchError extends Error {}

/** Returns a clean HTTPS URL without credentials, or null. */
export function normalizeListUrl(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  }
  catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null
  url.hash = ''
  return url.href.length > MAX_URL_LENGTH ? null : url.href
}

export interface CacheHeaders {
  etag: string | null
  lastModified: string | null
}

export type FetchResult = { status: 'not-modified' } | ({ status: 'ok', text: string } & CacheHeaders)

export interface FetchOptions {
  fetch?: typeof fetch
  timeoutMs?: number
  maxBytes?: number
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) throw new ListFetchError('This list is too big to download')
  if (!response.body) return ''

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new ListFetchError('This list is too big to download')
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

export async function fetchList(url: string, cache: CacheHeaders, options: FetchOptions = {}): Promise<FetchResult> {
  const headers: Record<string, string> = { 'user-agent': 'ownroot' }
  if (cache.etag) headers['if-none-match'] = cache.etag
  if (cache.lastModified) headers['if-modified-since'] = cache.lastModified

  let response: Response
  try {
    response = await (options.fetch ?? fetch)(url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeoutMs ?? FETCH_TIMEOUT_MS),
    })
  }
  catch {
    throw new ListFetchError('Could not reach the list server')
  }

  if (response.url && !response.url.startsWith('https://')) throw new ListFetchError('The list server redirected to a non-HTTPS address')
  if (response.status === 304) return { status: 'not-modified' }
  if (!response.ok) throw new ListFetchError(`The list server answered ${response.status}`)

  let text: string
  try {
    text = await readLimited(response, options.maxBytes ?? MAX_LIST_BYTES)
  }
  catch (error) {
    if (error instanceof ListFetchError) throw error
    throw new ListFetchError('The download was interrupted')
  }
  return {
    status: 'ok',
    text,
    etag: response.headers.get('etag'),
    lastModified: response.headers.get('last-modified'),
  }
}
