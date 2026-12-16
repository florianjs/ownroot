import { BodyTooLargeError, hasBody, readLimitedBody } from '../lib/body-limit'

/** How long a refused client may keep sending. */
const DRAIN_MS = 1000

/**
 * Reads every request body here, with a size limit, before any handler.
 * `readBody` and `readRawBody` then use this copy instead of reading the
 * request themselves without a limit. Runs after `auth.ts` (file order).
 */
export default defineEventHandler(async (event) => {
  const request: typeof event.node.req & { body?: Buffer } = event.node.req
  if (!hasBody(request)) return
  try {
    request.body = await readLimitedBody(request)
  }
  catch (error) {
    // Throw away what is still coming for a moment: closing while the client
    // sends would lose the answer. Then cut a client that does not stop.
    request.resume()
    const cut = setTimeout(() => request.destroy(), DRAIN_MS)
    request.once('close', () => clearTimeout(cut))
    if (error instanceof BodyTooLargeError) throw createError({ statusCode: 413, message: 'This request is too big' })
    throw createError({ statusCode: 400, message: 'The request was interrupted' })
  }
})
