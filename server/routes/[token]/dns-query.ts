import { findBySecret } from '../../lib/auth'
import { DNS_MAX_MESSAGE_LENGTH, decodeBase64Url, isPlausibleQuery, minTtl } from '../../lib/dns-wire'
import { resolveWire } from '../../lib/upstream'

const DNS_MESSAGE = 'application/dns-message'

/**
 * DNS over HTTPS (RFC 8484). Each device has its own secret URL:
 *   https://<domain>/<device token>/dns-query
 * Nothing about the query is logged or stored.
 */
export default defineEventHandler(async (event) => {
  const state = await useStore().read()
  const device = findBySecret(state.devices, getRouterParam(event, 'token') ?? '', d => d.token)
  if (!device) throw createError({ statusCode: 404 })

  let query: Uint8Array | null
  if (event.method === 'GET') {
    const encoded = getQuery(event).dns
    query = typeof encoded === 'string' ? decodeBase64Url(encoded) : null
  }
  else if (event.method === 'POST') {
    if (getHeader(event, 'content-type') !== DNS_MESSAGE) throw createError({ statusCode: 415 })
    if (Number(getHeader(event, 'content-length') ?? 0) > DNS_MAX_MESSAGE_LENGTH) throw createError({ statusCode: 413 })
    const body = await readRawBody(event, false)
    query = body ? Uint8Array.from(body) : null
  }
  else {
    throw createError({ statusCode: 405 })
  }
  if (!query || !isPlausibleQuery(query)) throw createError({ statusCode: 400 })

  const { unboundHost, unboundPort } = useRuntimeConfig()
  let answer: Uint8Array
  try {
    answer = await resolveWire(query, { host: unboundHost, port: Number(unboundPort) })
  }
  catch {
    throw createError({ statusCode: 502 })
  }

  const ttl = minTtl(answer)
  setHeader(event, 'content-type', DNS_MESSAGE)
  setHeader(event, 'cache-control', ttl === null ? 'no-store' : `private, max-age=${ttl}`)
  return Buffer.from(answer)
})
