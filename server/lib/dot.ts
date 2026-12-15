import { randomBytes } from 'node:crypto'

/**
 * DNS over TLS (RFC 7858) helpers. Each device connects to its own hostname,
 * `<dot label>.<domain>`: the label is the device's secret, read from the
 * TLS server name (SNI). The bare domain is the public resolver.
 */

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'
const LABEL_LENGTH = 26

/** 128 random bits as 26 lowercase base32 characters: a valid, case-insensitive DNS label. */
export function createDotLabel(): string {
  const bytes = randomBytes(17)
  let bits = 0
  let value = 0
  let label = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5 && label.length < LABEL_LENGTH) {
      label += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
    value &= (1 << bits) - 1
  }
  return label
}

export type ServerNameKind = { kind: 'device', label: string } | { kind: 'public' } | { kind: 'unknown' }

/**
 * Reads what a client asked for in SNI. No SNI or the bare domain means the
 * public resolver; one extra label is a device; anything else is unknown.
 */
export function classifyServerName(serverName: string | false | null | undefined, domain: string): ServerNameKind {
  if (!serverName) return { kind: 'public' }
  const name = serverName.toLowerCase().replace(/\.$/, '')
  const base = domain.toLowerCase()
  if (name === base) return { kind: 'public' }
  if (!name.endsWith(`.${base}`)) return { kind: 'unknown' }
  const label = name.slice(0, -base.length - 1)
  return label.length === LABEL_LENGTH && /^[a-z2-7]+$/.test(label) ? { kind: 'device', label } : { kind: 'unknown' }
}

/** Hostname to enter in Android's private DNS setting. */
export const dotHostFor = (label: string, domain: string): string => `${label}.${domain}`

/** Prefixes a DNS message with its 2-byte length, as on any DNS-over-TCP stream. */
export function frame(message: Uint8Array): Buffer {
  const prefix = Buffer.alloc(2)
  prefix.writeUInt16BE(message.length)
  return Buffer.concat([prefix, message])
}

/** Splits a DNS-over-TCP byte stream into messages, whatever the chunk boundaries. */
export class FrameReader {
  private pending: Buffer = Buffer.alloc(0)

  /** Bytes received but not yet part of a whole message. */
  get buffered(): number {
    return this.pending.length
  }

  push(chunk: Uint8Array): Uint8Array[] {
    this.pending = this.pending.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.pending, chunk])
    const messages: Uint8Array[] = []
    while (this.pending.length >= 2) {
      const length = this.pending.readUInt16BE(0)
      if (this.pending.length < 2 + length) break
      messages.push(Uint8Array.from(this.pending.subarray(2, 2 + length)))
      this.pending = this.pending.subarray(2 + length)
    }
    return messages
  }
}
