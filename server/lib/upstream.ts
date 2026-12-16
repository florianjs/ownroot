import { createSocket, type Socket } from 'node:dgram'
import { lookup } from 'node:dns/promises'
import { connect } from 'node:net'
import { randomInt } from 'node:crypto'
import { isTruncated, readId, withId } from './dns-wire'

export interface UpstreamTarget {
  host: string
  port: number
  timeoutMs?: number
  /** Sockets the queries are spread over. */
  sockets?: number
}

const DEFAULT_TIMEOUT_MS = 5000
/**
 * Unbound ties each client socket to one of its threads, and one of them also
 * runs bulk rule changes: with a few sockets, queries do not all wait behind it.
 */
const DEFAULT_SOCKETS = 4
/** Per socket. Bounds memory, and keeps a free message ID easy to find. */
const MAX_IN_FLIGHT = 10_000

interface Waiting {
  resolve: (response: Uint8Array) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * A UDP socket connected to the resolver, shared by many queries and matched
 * by message ID. A socket per query would also look the resolver's hostname
 * up each time, on the same few threads that check passwords.
 */
class Channel {
  private readonly waiting = new Map<number, Waiting>()
  private retired = false
  private closed = false

  private constructor(
    private readonly socket: Socket,
    readonly address: string,
    private readonly timeoutMs: number,
    /** Called once the channel is unusable, or may point at an old address. */
    private readonly onStale: () => void,
  ) {
    socket.on('message', response => this.receive(response))
    socket.on('error', error => this.close(error))
  }

  static async open(target: UpstreamTarget, onStale: (channel: Channel) => void): Promise<Channel> {
    const { address } = await lookup(target.host, { family: 4 })
    const socket = createSocket('udp4')
    // Stays open between queries: it must not keep the process alive on its own.
    socket.unref()
    await new Promise<void>((resolve, reject) => {
      socket.once('error', reject)
      // Node passes a connection error to the callback, which its types leave out.
      socket.connect(target.port, address, (error?: Error) => {
        socket.off('error', reject)
        if (error) reject(error)
        else resolve()
      })
    }).catch((error: unknown) => {
      socket.close()
      throw error
    })
    const channel: Channel = new Channel(socket, address, target.timeoutMs ?? DEFAULT_TIMEOUT_MS, () => onStale(channel))
    return channel
  }

  /** Sends the message under a random free ID and resolves with the answer that carries it. */
  ask(message: Uint8Array): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error('upstream closed'))
      if (this.waiting.size >= MAX_IN_FLIGHT) return reject(new Error('too many queries in flight'))
      let id = randomInt(0, 0x10000)
      while (this.waiting.has(id)) id = randomInt(0, 0x10000)

      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error('upstream timeout'))
        // Slow name, or a resolver that came back at another address: look it up again for the next queries.
        this.retire()
      }, this.timeoutMs)
      this.waiting.set(id, { resolve, reject, timer })
      this.socket.send(withId(message, id))
    })
  }

  private receive(response: Uint8Array): void {
    if (response.length < 2) return
    const id = readId(response)
    const entry = this.waiting.get(id)
    if (!entry) return
    this.waiting.delete(id)
    clearTimeout(entry.timer)
    entry.resolve(Uint8Array.from(response))
    if (this.retired && this.waiting.size === 0) this.close(new Error('upstream closed'))
  }

  /** No new query; the ones in flight still get their answer. */
  private retire(): void {
    this.retired = true
    this.onStale()
    if (this.waiting.size === 0) this.close(new Error('upstream closed'))
  }

  private close(error: Error): void {
    if (this.closed) return
    this.closed = true
    this.retired = true
    this.onStale()
    for (const entry of this.waiting.values()) {
      clearTimeout(entry.timer)
      entry.reject(error)
    }
    this.waiting.clear()
    this.socket.close()
  }
}

const channels = new Map<string, Promise<Channel>>()
let turn = 0

function channelTo(target: UpstreamTarget): Promise<Channel> {
  turn = (turn + 1) % (target.sockets ?? DEFAULT_SOCKETS)
  const key = `${target.host} ${target.port} ${target.timeoutMs ?? DEFAULT_TIMEOUT_MS} ${turn}`
  const existing = channels.get(key)
  if (existing) return existing

  const forget = (): void => {
    if (channels.get(key) === opening) channels.delete(key)
  }
  const opening: Promise<Channel> = Channel.open(target, forget)
  channels.set(key, opening)
  opening.catch(forget)
  return opening
}

function queryTcp(message: Uint8Array, target: UpstreamTarget): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: target.host, port: target.port })
    const chunks: Buffer[] = []
    let received = 0

    socket.setTimeout(target.timeoutMs ?? DEFAULT_TIMEOUT_MS, () => {
      socket.destroy(new Error('upstream timeout'))
    })
    socket.once('error', reject)
    socket.once('connect', () => {
      const prefix = Buffer.alloc(2)
      prefix.writeUInt16BE(message.length)
      socket.write(Buffer.concat([prefix, message]))
    })
    socket.on('data', (data) => {
      const chunk = typeof data === 'string' ? Buffer.from(data) : data
      chunks.push(chunk)
      received += chunk.length
      if (received < 2) return
      const all = Buffer.concat(chunks)
      const expected = all.readUInt16BE(0)
      if (all.length >= 2 + expected) {
        socket.destroy()
        resolve(Uint8Array.from(all.subarray(2, 2 + expected)))
      }
    })
    socket.once('close', () => reject(new Error('upstream closed the connection')))
  })
}

/**
 * Relays one wire-format query to the resolver and returns its answer.
 * UDP first, TCP when the answer is truncated. The client's message ID is
 * swapped for a random one upstream (DoH clients usually send 0).
 */
export async function resolveWire(query: Uint8Array, target: UpstreamTarget): Promise<Uint8Array> {
  const channel = await channelTo(target)
  let response = await channel.ask(query)
  if (isTruncated(response)) {
    response = await queryTcp(withId(query, randomInt(0, 0x10000)), { ...target, host: channel.address })
  }
  return withId(response, readId(query))
}
