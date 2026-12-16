import { createSocket, type RemoteInfo, type Socket } from 'node:dgram'
import { createServer, type Server } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { readId } from '../server/lib/dns-wire'
import { resolveWire } from '../server/lib/upstream'

/** `<name>.test A` with the given ID. */
const query = (id: number, name = 'example'): Uint8Array => Uint8Array.from([
  id >> 8, id & 0xff, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0,
  name.length, ...Buffer.from(name), 4, ...Buffer.from('test'), 0, 0, 1, 0, 1,
])
const answerTo = (message: Uint8Array, flags = 0x81): Uint8Array => {
  const answer = Uint8Array.from(message)
  answer[2] = flags
  return answer
}
const nameIn = (message: Uint8Array): string => Buffer.from(message.subarray(13, 13 + message[12]!)).toString()

const open: (Socket | Server)[] = []
afterEach(() => {
  for (const server of open.splice(0)) server.close()
})

type OnQuery = (message: Buffer, from: RemoteInfo, socket: Socket) => void

async function udpResolver(onQuery: OnQuery, port = 0): Promise<number> {
  const socket = createSocket('udp4')
  socket.on('message', (message, from) => onQuery(message, from, socket))
  await new Promise<void>(resolve => socket.bind(port, '127.0.0.1', resolve))
  open.push(socket)
  return socket.address().port
}

const echo: OnQuery = (message, from, socket) => socket.send(answerTo(message), from.port, from.address)

describe('resolveWire', () => {
  it('gives the client its own ID back', async () => {
    const port = await udpResolver(echo)
    expect(readId(await resolveWire(query(0x1234), { host: '127.0.0.1', port }))).toBe(0x1234)
  })

  it('shares a few sockets and hands each answer to the query it belongs to', async () => {
    const ports = new Set<number>()
    const held: (() => void)[] = []
    const port = await udpResolver((message, from, socket) => {
      ports.add(from.port)
      held.push(() => socket.send(answerTo(message), from.port, from.address))
      // Answers leave in reverse order, once every query has arrived.
      if (held.length === 50) for (const send of held.reverse()) send()
    })
    const names = Array.from({ length: 50 }, (_, i) => `name${i}`)
    // DoH clients all use ID 0.
    const answers = await Promise.all(names.map(name => resolveWire(query(0, name), { host: '127.0.0.1', port })))
    expect(answers.map(nameIn)).toEqual(names)
    expect(ports.size).toBe(4)
  })

  it('asks again over TCP when the answer is truncated', async () => {
    const port = await udpResolver((message, from, socket) => socket.send(answerTo(message, 0x83), from.port, from.address))
    const tcp = createServer(socket => socket.once('data', (data) => {
      const answer = Buffer.from(answerTo(data.subarray(2)))
      const prefix = Buffer.alloc(2)
      prefix.writeUInt16BE(answer.length)
      socket.end(Buffer.concat([prefix, answer]))
    }))
    await new Promise<void>(resolve => tcp.listen(port, '127.0.0.1', resolve))
    open.push(tcp)
    const answer = await resolveWire(query(7), { host: '127.0.0.1', port })
    expect(answer[2]).toBe(0x81)
    expect(readId(answer)).toBe(7)
  })

  it('uses a new socket after a timeout, and still delivers the answers in flight', async () => {
    const ports = new Set<number>()
    const port = await udpResolver((message, from, socket) => {
      ports.add(from.port)
      const name = nameIn(message)
      if (name === 'lost') return
      setTimeout(() => socket.send(answerTo(message), from.port, from.address), name === 'slow' ? 60 : 0)
    })
    const target = { host: '127.0.0.1', port, timeoutMs: 100, sockets: 1 }
    const lost = resolveWire(query(1, 'lost'), target)
    lost.catch(() => undefined)
    await new Promise(resolve => setTimeout(resolve, 70))
    const slow = resolveWire(query(2, 'slow'), target)
    await expect(lost).rejects.toThrow('upstream timeout')
    expect(nameIn(await slow)).toBe('slow')
    expect(nameIn(await resolveWire(query(3, 'next'), target))).toBe('next')
    expect(ports.size).toBe(2)
  })

  it('recovers when the resolver comes back after being down', async () => {
    const port = await udpResolver(echo)
    const target = { host: '127.0.0.1', port, timeoutMs: 200, sockets: 1 }
    await resolveWire(query(1), target)
    await new Promise<void>(resolve => (open.pop() as Socket).close(resolve))
    await expect(resolveWire(query(2), target)).rejects.toThrow()

    await udpResolver(echo, port)
    expect(readId(await resolveWire(query(3), target))).toBe(3)
  })
})
