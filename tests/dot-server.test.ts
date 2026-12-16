import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, type TLSSocket } from 'node:tls'
import { connect as connectTcp, type AddressInfo, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { FrameReader, createDotLabel, frame } from '../server/lib/dot'
import { createDotServer, type DotClient, type DotServer } from '../server/lib/dot-server'

const KEY = readFileSync(join(__dirname, 'fixtures', 'dot-test.key'), 'utf8')
const CERT = readFileSync(join(__dirname, 'fixtures', 'dot-test.pem'), 'utf8')
const DOMAIN = 'dns.example.com'

/** `example.com A` with the given ID. */
const query = (id: number) => Uint8Array.from([
  id >> 8, id & 0xff, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0,
  7, ...Buffer.from('example'), 3, ...Buffer.from('com'), 0, 0, 1, 0, 1,
])
/** Fake resolver: the query sent back with QR set. */
const echo = (message: Uint8Array) => {
  const answer = Uint8Array.from(message)
  answer[2] = 0x81
  return answer
}

let running: DotServer | null = null
afterEach(() => new Promise<void>((resolve) => {
  if (!running) return resolve()
  running.server.close(() => resolve())
  running = null
}))

async function start(options: Partial<Parameters<typeof createDotServer>[0]> = {}): Promise<number> {
  running = createDotServer({
    key: KEY,
    cert: CERT,
    domain: DOMAIN,
    accept: () => true,
    answer: async message => echo(message),
    ...options,
  })
  await new Promise<void>(resolve => running!.server.listen(0, '127.0.0.1', resolve))
  return (running.server.address() as AddressInfo).port
}

function open(port: number, servername?: string): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ port, host: '127.0.0.1', servername, ca: CERT, checkServerIdentity: () => undefined }, () => resolve(socket))
    socket.once('error', reject)
  })
}

/** Sends queries and collects answers until `count` arrived or the server closed. */
function exchange(socket: TLSSocket, queries: Uint8Array[], count: number): Promise<{ answers: Uint8Array[], closed: boolean }> {
  return new Promise((resolve) => {
    const reader = new FrameReader()
    const answers: Uint8Array[] = []
    socket.on('data', (chunk: Buffer) => {
      answers.push(...reader.push(chunk))
      if (answers.length >= count) resolve({ answers, closed: false })
    })
    socket.on('close', () => resolve({ answers, closed: true }))
    socket.on('error', () => undefined)
    // Several queries in one write, split across frames: pipelining.
    socket.write(Buffer.concat(queries.map(frame)))
  })
}

describe('DNS over TLS server', () => {
  it('answers pipelined queries for a device hostname', async () => {
    const label = createDotLabel()
    const seen: DotClient[] = []
    const port = await start({ accept: (client) => { seen.push(client); return true } })
    const socket = await open(port, `${label}.${DOMAIN}`)
    const { answers } = await exchange(socket, [query(1), query(2)], 2)
    socket.destroy()
    expect(answers.map(answer => (answer[0]! << 8) | answer[1]!).sort()).toEqual([1, 2])
    expect(seen[0]!.name).toEqual({ kind: 'device', label })
  })

  it('closes connections to unknown names without asking', async () => {
    let asked = false
    const port = await start({ accept: () => { asked = true; return true } })
    const result = await exchange(await open(port, 'other.example.com'), [query(1)], 1)
    expect(result).toEqual({ answers: [], closed: true })
    expect(asked).toBe(false)
  })

  it('closes when the caller refuses the client, or stops answering it', async () => {
    let port = await start({ accept: client => client.name.kind !== 'public' })
    expect(await exchange(await open(port, DOMAIN), [query(1)], 1)).toEqual({ answers: [], closed: true })
    running!.server.close()

    port = await start({ answer: async () => null })
    expect(await exchange(await open(port, `${createDotLabel()}.${DOMAIN}`), [query(1)], 1)).toEqual({ answers: [], closed: true })
  })

  it('closes on a message that is not a query', async () => {
    const port = await start()
    const notQuery = echo(query(1))
    expect(await exchange(await open(port, DOMAIN), [notQuery], 1)).toEqual({ answers: [], closed: true })
  })

  it('refuses more connections than one address may hold, and frees the place after', async () => {
    const port = await start({ maxConnectionsPerAddress: 2 })
    const first = await open(port, DOMAIN)
    const second = await open(port, DOMAIN)
    await expect(open(port, DOMAIN)).rejects.toThrow()

    first.destroy()
    await expect.poll(() => open(port, DOMAIN).then((socket) => {
      socket.destroy()
      return 'open'
    }, () => 'refused')).toBe('open')
    second.destroy()
  })

  it('closes a connection that never starts its TLS handshake', async () => {
    const port = await start({ handshakeTimeoutMs: 50 })
    const silent: Socket = connectTcp(port, '127.0.0.1')
    silent.on('error', () => undefined)
    silent.resume()
    await new Promise<void>(resolve => silent.once('close', () => resolve()))
    expect(silent.destroyed).toBe(true)
  })
})
