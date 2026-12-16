import { IncomingMessage } from 'node:http'

/**
 * Largest request body the app reads. A DNS message is 65,535 bytes at most
 * and the dashboard sends small JSON objects. The framework has no limit of
 * its own: without this, one request could fill the server's memory.
 */
export const MAX_BODY_BYTES = 128 * 1024

export class BodyTooLargeError extends Error {}

/**
 * True when a client is sending a body. The app also calls itself without a
 * network connection (to render its error page) and copies the headers of the
 * first request: that request announces a body which never comes.
 */
export function hasBody(request: Pick<IncomingMessage, 'headers'>): boolean {
  if (!(request instanceof IncomingMessage)) return false
  return Number(request.headers['content-length'] ?? 0) > 0 || request.headers['transfer-encoding'] !== undefined
}

/**
 * Reads a request body, up to `maxBytes`. Counts what really arrives: a
 * chunked request announces no length. Nothing is kept past the limit.
 */
export function readLimitedBody(request: IncomingMessage, maxBytes: number = MAX_BODY_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (Number(request.headers['content-length'] ?? 0) > maxBytes) return reject(new BodyTooLargeError())

    let chunks: Buffer[] = []
    let total = 0
    const stop = (): void => {
      request.off('data', onData).off('end', onEnd).off('error', onError).off('close', onClose)
      chunks = []
    }
    const onData = (chunk: Buffer): void => {
      total += chunk.length
      if (total > maxBytes) {
        stop()
        request.pause()
        return reject(new BodyTooLargeError())
      }
      chunks.push(chunk)
    }
    const onEnd = (): void => {
      const body = Buffer.concat(chunks)
      stop()
      resolve(body)
    }
    const onError = (error: Error): void => {
      stop()
      reject(error)
    }
    const onClose = (): void => onError(new Error('The client closed the connection'))
    request.on('data', onData).on('end', onEnd).on('error', onError).on('close', onClose)
  })
}
