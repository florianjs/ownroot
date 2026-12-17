/**
 * Minimal helpers for DNS wire-format messages (RFC 1035).
 * The app never interprets queries: it only checks that a message is
 * plausible, relays it to Unbound, and reads TTLs to set HTTP caching.
 */

export const DNS_HEADER_LENGTH = 12
export const DNS_MAX_MESSAGE_LENGTH = 65535

const TYPE_OPT = 41

/** True when the buffer looks like a DNS query worth forwarding. */
export function isPlausibleQuery(message: Uint8Array): boolean {
  if (message.length < DNS_HEADER_LENGTH || message.length > DNS_MAX_MESSAGE_LENGTH) return false
  const isResponse = (message[2]! & 0x80) !== 0
  const questionCount = (message[4]! << 8) | message[5]!
  return !isResponse && questionCount >= 1
}

/** True when the TC bit is set: the answer did not fit in UDP. */
export function isTruncated(message: Uint8Array): boolean {
  return message.length >= DNS_HEADER_LENGTH && (message[2]! & 0x02) !== 0
}

export function readId(message: Uint8Array): number {
  return (message[0]! << 8) | message[1]!
}

/** Returns a copy of the message with its 16-bit ID replaced. */
export function withId(message: Uint8Array, id: number): Uint8Array {
  const copy = Uint8Array.from(message)
  copy[0] = (id >> 8) & 0xff
  copy[1] = id & 0xff
  return copy
}

/** Decodes the `dns` parameter of a DoH GET request (base64url, no padding). */
export function decodeBase64Url(value: string): Uint8Array | null {
  if (value.length === 0 || !/^[A-Za-z0-9_-]+$/.test(value)) return null
  return Uint8Array.from(Buffer.from(value, 'base64url'))
}

function skipName(message: Uint8Array, start: number): number | null {
  let offset = start
  while (offset < message.length) {
    const length = message[offset]!
    if (length === 0) return offset + 1
    if ((length & 0xc0) === 0xc0) return offset + 2
    if ((length & 0xc0) !== 0) return null
    offset += 1 + length
  }
  return null
}

export interface Question {
  /** Lowercase, without the trailing dot ('' for the root). */
  name: string
  type: number
  /** Offset just after the question (name, type, class). */
  end: number
}

/** Reads the first question of a query. Null when malformed or compressed (queries never are). */
export function readQuestion(message: Uint8Array): Question | null {
  if (message.length < DNS_HEADER_LENGTH) return null
  const labels: string[] = []
  let offset = DNS_HEADER_LENGTH
  while (offset < message.length) {
    const length = message[offset]!
    if (length === 0) {
      if (offset + 5 > message.length) return null
      const type = (message[offset + 1]! << 8) | message[offset + 2]!
      return { name: labels.join('.').toLowerCase(), type, end: offset + 5 }
    }
    if ((length & 0xc0) !== 0 || offset + 1 + length > message.length) return null
    labels.push(Buffer.from(message.subarray(offset + 1, offset + 1 + length)).toString('latin1'))
    offset += 1 + length
  }
  return null
}

/** Number of questions in the message header. */
export function questionCount(message: Uint8Array): number {
  return message.length < DNS_HEADER_LENGTH ? 0 : (message[4]! << 8) | message[5]!
}

export const RCODE_SERVFAIL = 2
export const RCODE_NXDOMAIN = 3
export const RCODE_REFUSED = 5

/**
 * True for the answer Unbound gives a name a block or a list stops: an
 * `always_nxdomain` local zone answers NXDOMAIN with the AA flag and no record
 * at all. A real "not found" from the internet has no AA flag and carries the
 * zone's SOA; Unbound's built-in zones (`.invalid`, `.onion`, private reverse
 * zones) carry a SOA too. Only reads the header, never the name.
 */
export function isBlockedAnswer(message: Uint8Array): boolean {
  if (message.length < DNS_HEADER_LENGTH) return false
  const isResponse = (message[2]! & 0x80) !== 0
  const authoritative = (message[2]! & 0x04) !== 0
  const rcode = message[3]! & 0x0f
  const records = (message[6]! << 8 | message[7]!) + (message[8]! << 8 | message[9]!)
  return isResponse && authoritative && rcode === RCODE_NXDOMAIN && records === 0
}

/**
 * An error answer to the query (REFUSED, SERVFAIL): same ID and question,
 * no records. Null when the question cannot be read.
 */
export function errorAnswer(query: Uint8Array, rcode: number): Uint8Array | null {
  const question = readQuestion(query)
  if (!question) return null
  const answer = Uint8Array.from(query.subarray(0, question.end))
  // QR=1, opcode and RD kept from the query; RA=1, RCODE as given.
  answer[2] = 0x80 | (query[2]! & 0x79)
  answer[3] = 0x80 | (rcode & 0x0f)
  answer.set([0, 1, 0, 0, 0, 0, 0, 0], 4)
  return answer
}

export const refusedAnswer = (query: Uint8Array): Uint8Array | null => errorAnswer(query, RCODE_REFUSED)

/**
 * Smallest TTL across the answer and authority sections, in seconds.
 * Used for `Cache-Control: max-age` as RFC 8484 §5.1 recommends.
 * Returns null when the message has no usable record or is malformed.
 */
export function minTtl(message: Uint8Array): number | null {
  if (message.length < DNS_HEADER_LENGTH) return null
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength)
  const questionCount = view.getUint16(4)
  const recordCount = view.getUint16(6) + view.getUint16(8)

  let offset: number | null = DNS_HEADER_LENGTH
  for (let i = 0; i < questionCount; i++) {
    offset = skipName(message, offset)
    if (offset === null) return null
    offset += 4
  }

  let lowest: number | null = null
  for (let i = 0; i < recordCount; i++) {
    offset = skipName(message, offset)
    if (offset === null || offset + 10 > message.length) return null
    const type = view.getUint16(offset)
    const ttl = view.getUint32(offset + 4)
    const dataLength = view.getUint16(offset + 8)
    offset += 10 + dataLength
    if (offset > message.length) return null
    if (type !== TYPE_OPT && (lowest === null || ttl < lowest)) lowest = ttl
  }
  return lowest
}
