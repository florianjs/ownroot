import { createServer, type Server, type TLSSocket } from 'node:tls'
import { isPlausibleQuery } from './dns-wire'
import { FrameReader, classifyServerName, frame, type ServerNameKind } from './dot'

/**
 * DNS over TLS server (RFC 7858). TLS and framing live here; who may ask
 * and how a query is answered come from the caller, so this stays testable.
 * Nothing is logged: not the server name, not the address, not the query.
 */

export interface DotClient {
  name: ServerNameKind
  /** Remote address, for rate limits only. */
  address: string
}

export interface DotOptions {
  key: string
  cert: string
  domain: string
  /** Checked once the TLS handshake is done. False closes the connection. */
  accept: (client: DotClient) => boolean | Promise<boolean>
  /** Answer to one query, or null to close the connection (device removed, abuse). */
  answer: (query: Uint8Array, client: DotClient) => Promise<Uint8Array | null>
  idleTimeoutMs?: number
  maxConnections?: number
  maxInFlight?: number
}

export interface DotServer {
  server: Server
  /** Swaps in a renewed certificate for new connections. */
  setCertificate: (key: string, cert: string) => void
}

export function createDotServer(options: DotOptions): DotServer {
  const server = createServer({ key: options.key, cert: options.cert, minVersion: 'TLSv1.2' })
  server.maxConnections = options.maxConnections ?? 2000

  server.on('secureConnection', (socket: TLSSocket) => {
    const client: DotClient = {
      name: classifyServerName(socket.servername, options.domain),
      address: socket.remoteAddress ?? 'unknown',
    }
    socket.setTimeout(options.idleTimeoutMs ?? 30_000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.pause()

    void Promise.resolve(client.name.kind === 'unknown' ? false : options.accept(client)).then((accepted) => {
      if (!accepted) return void socket.destroy()
      serve(socket, client, options)
      socket.resume()
    }, () => socket.destroy())
  })
  // Failed handshakes (scanners, wrong protocol) are dropped without a trace.
  server.on('tlsClientError', () => undefined)

  return {
    server,
    setCertificate: (key, cert) => server.setSecureContext({ key, cert, minVersion: 'TLSv1.2' }),
  }
}

function serve(socket: TLSSocket, client: DotClient, options: DotOptions): void {
  const reader = new FrameReader()
  const maxInFlight = options.maxInFlight ?? 32
  let inFlight = 0

  socket.on('data', (chunk: Buffer) => {
    for (const query of reader.push(chunk)) {
      if (!isPlausibleQuery(query) || inFlight >= maxInFlight) return void socket.destroy()
      inFlight += 1
      options.answer(query, client).then((answer) => {
        inFlight -= 1
        if (answer === null) socket.destroy()
        else if (!socket.destroyed) socket.write(frame(answer))
      }, () => socket.destroy())
    }
  })
}
