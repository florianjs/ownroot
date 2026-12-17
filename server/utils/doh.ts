import type { H3Event } from 'h3'
import { DNS_MAX_MESSAGE_LENGTH, decodeBase64Url, isBlockedAnswer, isPlausibleQuery, minTtl, refusedAnswer } from '../lib/dns-wire'
import { ClientBuckets, judgePublicQuery } from '../lib/public-resolver'
import type { State } from '../lib/store'
import { resolveWire } from '../lib/upstream'

const DNS_MESSAGE = 'application/dns-message'

/** Reads the DNS query of a DoH request (RFC 8484, GET or POST). Throws the HTTP error to send. */
export async function readDohQuery(event: H3Event, maxLength: number = DNS_MAX_MESSAGE_LENGTH): Promise<Uint8Array> {
  let query: Uint8Array | null
  if (event.method === 'GET') {
    const encoded = getQuery(event).dns
    query = typeof encoded === 'string' && encoded.length <= Math.ceil(maxLength * 4 / 3) ? decodeBase64Url(encoded) : null
  }
  else if (event.method === 'POST') {
    if (getHeader(event, 'content-type') !== DNS_MESSAGE) throw createError({ statusCode: 415 })
    if (Number(getHeader(event, 'content-length') ?? 0) > maxLength) throw createError({ statusCode: 413 })
    const body = await readRawBody(event, false)
    query = body ? Uint8Array.from(body) : null
  }
  else {
    throw createError({ statusCode: 405 })
  }
  if (!query || query.length > maxLength || !isPlausibleQuery(query)) throw createError({ statusCode: 400 })
  return query
}

/**
 * Answers stopped by a block or a list since the app started, over DoH and DoT.
 * A single number: never the name, the device or the time of a query (invariant 1).
 * Queries sent to Unbound on port 53 (LAN mode) do not pass through the app and are not counted.
 */
export const blockedAnswers = { count: 0 }

/** Sends the query to Unbound and returns its answer. Rejects when Unbound does not answer. */
export async function askUnbound(query: Uint8Array): Promise<Uint8Array> {
  const { unboundHost, unboundPort } = useRuntimeConfig()
  const answer = await resolveWire(query, { host: unboundHost, port: Number(unboundPort) })
  if (isBlockedAnswer(answer)) blockedAnswers.count += 1
  return answer
}

/** Same as `askUnbound`, with a 502 for DoH when Unbound does not answer. */
export async function askResolver(query: Uint8Array): Promise<Uint8Array> {
  try {
    return await askUnbound(query)
  }
  catch {
    throw createError({ statusCode: 502 })
  }
}

/** Writes a DNS answer as the DoH response, cached for its smallest TTL. */
export function sendDnsAnswer(event: H3Event, answer: Uint8Array): Buffer {
  const ttl = minTtl(answer)
  setHeader(event, 'content-type', DNS_MESSAGE)
  setHeader(event, 'cache-control', ttl === null ? 'no-store' : `private, max-age=${ttl}`)
  return Buffer.from(answer)
}

/** Public resolver counters since the app started (DoH and DoT). Aggregate only: no name, no address. */
export const publicTraffic = { answered: 0, refused: 0, limited: 0 }

/** Burst of 100 queries, then 20 per second, per client address, shared by DoH and DoT. */
const publicBuckets = new ClientBuckets(100, 20, 10_000)

/**
 * Per device, DoH and DoT together. A phone loading a heavy page stays far below this;
 * a leaked device address cannot carry real traffic.
 */
const deviceBuckets = new ClientBuckets(500, 50, 10_000)

export const takeDeviceAllowance = (deviceId: string): boolean => deviceBuckets.take(deviceId)

/** True when the public resolver is open and can be: public mode with a domain. */
export function isPublicResolverOpen(state: State): boolean {
  return state.openResolver && useMode() === 'public' && useRuntimeConfig().domain.length > 0
}

/** Spends one query of this client's allowance; false (and counted) when it is used up. */
export function takePublicAllowance(address: string): boolean {
  if (publicBuckets.take(address)) return true
  publicTraffic.limited += 1
  return false
}

/**
 * Answers a query from a stranger: REFUSED for what the public resolver does
 * not answer (see `judgePublicQuery`), Unbound's answer otherwise.
 * Null when the question cannot even be read for a REFUSED answer.
 */
export async function answerPublicQuery(query: Uint8Array, state: State): Promise<Uint8Array | null> {
  const localNames = new Set(state.records.map(record => record.name))
  if (judgePublicQuery(query, localNames) === 'refuse') {
    const refused = refusedAnswer(query)
    if (refused) publicTraffic.refused += 1
    return refused
  }
  const answer = await askUnbound(query)
  publicTraffic.answered += 1
  return answer
}
