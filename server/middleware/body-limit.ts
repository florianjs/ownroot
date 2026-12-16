import { BodyTooLargeError, hasBody, readLimitedBody } from '../lib/body-limit'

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
    // The rest of the body is never read: close the connection after the answer.
    setHeader(event, 'connection', 'close')
    event.node.res.once('finish', () => request.destroy())
    if (error instanceof BodyTooLargeError) throw createError({ statusCode: 413, message: 'This request is too big' })
    throw createError({ statusCode: 400, message: 'The request was interrupted' })
  }
})
