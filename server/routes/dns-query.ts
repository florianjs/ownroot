import { PUBLIC_MAX_QUERY_LENGTH } from '../lib/public-resolver'

/**
 * Open DNS over HTTPS (RFC 8484) for anyone, without a device token:
 *   https://<domain>/dns-query
 * Off by default (404). Public mode only: port 53 is never opened.
 * Nothing about the query or the client is logged or stored; the client
 * address lives in memory for rate limiting only.
 */
export default defineEventHandler(async (event) => {
  const state = await useStore().read()
  if (!isPublicResolverOpen(state)) throw createError({ statusCode: 404 })

  if (!takePublicAllowance(clientAddress(event))) {
    setResponseStatus(event, 429)
    setHeader(event, 'retry-after', 1)
    return ''
  }

  const query = await readDohQuery(event, PUBLIC_MAX_QUERY_LENGTH)
  let answer: Uint8Array | null
  try {
    answer = await answerPublicQuery(query, state)
  }
  catch {
    throw createError({ statusCode: 502 })
  }
  if (!answer) throw createError({ statusCode: 400 })
  return sendDnsAnswer(event, answer)
})
