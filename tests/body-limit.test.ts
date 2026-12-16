import { IncomingMessage, createServer, request, type Server } from 'node:http'
import { Socket, type AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { BodyTooLargeError, hasBody, readLimitedBody } from '../server/lib/body-limit'

let server: Server | null = null
afterEach(() => {
  server?.closeAllConnections()
  server?.close()
  server = null
})

/** Sends `chunks` to a server that reads them with the limit, and returns what it got. */
async function send(chunks: Buffer[], maxBytes: number, headers: Record<string, string | number> = {}): Promise<Buffer | Error> {
  return new Promise((resolve) => {
    server = createServer((incoming: IncomingMessage) => {
      readLimitedBody(incoming, maxBytes).then(resolve, resolve)
    })
    server.listen(0, '127.0.0.1', () => {
      const { port } = server!.address() as AddressInfo
      const outgoing = request({ port, host: '127.0.0.1', method: 'POST', headers })
      outgoing.on('error', () => undefined)
      for (const chunk of chunks) outgoing.write(chunk)
      outgoing.end()
    })
  })
}

describe('readLimitedBody', () => {
  it('returns a body within the limit, chunk by chunk', async () => {
    const body = await send([Buffer.from('hello '), Buffer.from('world')], 11)
    expect(body.toString()).toBe('hello world')
  })

  it('refuses a body announced as too big', async () => {
    expect(await send([Buffer.alloc(20)], 10, { 'content-length': 20 })).toBeInstanceOf(BodyTooLargeError)
  })

  it('refuses a chunked body that grows past the limit', async () => {
    const chunks = Array.from({ length: 50 }, () => Buffer.alloc(1024))
    expect(await send(chunks, 10 * 1024)).toBeInstanceOf(BodyTooLargeError)
  })
})

describe('hasBody', () => {
  const received = (headers: IncomingMessage['headers']): IncomingMessage => Object.assign(new IncomingMessage(new Socket()), { headers })

  it('reads the length or the transfer encoding', () => {
    expect(hasBody(received({}))).toBe(false)
    expect(hasBody(received({ 'content-length': '0' }))).toBe(false)
    expect(hasBody(received({ 'content-length': '5' }))).toBe(true)
    expect(hasBody(received({ 'transfer-encoding': 'chunked' }))).toBe(true)
  })

  it('expects nothing from a call the app makes to itself with copied headers', () => {
    expect(hasBody({ headers: { 'content-length': '29' } })).toBe(false)
  })
})
