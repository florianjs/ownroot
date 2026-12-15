import { createSocket } from 'node:dgram'
import { connect } from 'node:net'
import { randomInt } from 'node:crypto'
import { isTruncated, readId, withId } from './dns-wire'

export interface UpstreamTarget {
  host: string
  port: number
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 5000

function queryUdp(message: Uint8Array, target: UpstreamTarget): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4')
    const timer = setTimeout(() => {
      socket.close()
      reject(new Error('upstream timeout'))
    }, target.timeoutMs ?? DEFAULT_TIMEOUT_MS)

    socket.once('error', (error) => {
      clearTimeout(timer)
      socket.close()
      reject(error)
    })
    socket.on('message', (response) => {
      if (response.length < 2 || readId(response) !== readId(message)) return
      clearTimeout(timer)
      socket.close()
      resolve(Uint8Array.from(response))
    })
    socket.send(message, target.port, target.host)
  })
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
  const clientId = readId(query)
  const outgoing = withId(query, randomInt(0, 0x10000))

  let response = await queryUdp(outgoing, target)
  if (isTruncated(response)) response = await queryTcp(outgoing, target)

  return withId(response, clientId)
}
