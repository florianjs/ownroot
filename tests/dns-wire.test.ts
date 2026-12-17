import { describe, expect, it } from 'vitest'
import { decodeBase64Url, isBlockedAnswer, isPlausibleQuery, isTruncated, minTtl, readId, withId } from '../server/lib/dns-wire'

/** Query for `example.com A`, ID 0x1234, recursion desired. */
const QUERY = Uint8Array.from([
  0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  7, ...Buffer.from('example'), 3, ...Buffer.from('com'), 0,
  0x00, 0x01, 0x00, 0x01,
])

function answer(ttls: number[], flags = 0x8180): Uint8Array {
  const header = [0x12, 0x34, flags >> 8, flags & 0xff, 0, 1, 0, ttls.length, 0, 0, 0, 0]
  const question = Array.from(QUERY.subarray(12))
  const records = ttls.flatMap(ttl => [
    0xc0, 0x0c, 0, 1, 0, 1,
    (ttl >>> 24) & 0xff, (ttl >>> 16) & 0xff, (ttl >>> 8) & 0xff, ttl & 0xff,
    0, 4, 93, 184, 216, 34,
  ])
  return Uint8Array.from([...header, ...question, ...records])
}

describe('isPlausibleQuery', () => {
  it('accepts a well-formed query', () => {
    expect(isPlausibleQuery(QUERY)).toBe(true)
  })

  it('rejects responses, short messages and empty question sections', () => {
    expect(isPlausibleQuery(answer([60]))).toBe(false)
    expect(isPlausibleQuery(QUERY.subarray(0, 8))).toBe(false)
    const noQuestion = Uint8Array.from(QUERY)
    noQuestion[5] = 0
    expect(isPlausibleQuery(noQuestion)).toBe(false)
  })
})

describe('message ID', () => {
  it('replaces the ID without touching the original', () => {
    const changed = withId(QUERY, 0xbeef)
    expect(readId(changed)).toBe(0xbeef)
    expect(readId(QUERY)).toBe(0x1234)
    expect(changed.subarray(2)).toEqual(QUERY.subarray(2))
  })
})

describe('isTruncated', () => {
  it('reads the TC bit', () => {
    expect(isTruncated(answer([60]))).toBe(false)
    expect(isTruncated(answer([60], 0x8380))).toBe(true)
  })
})

describe('minTtl', () => {
  it('returns the smallest TTL of the answer', () => {
    expect(minTtl(answer([300, 42, 86400]))).toBe(42)
  })

  it('returns null without records or on malformed input', () => {
    expect(minTtl(answer([]))).toBeNull()
    expect(minTtl(answer([300]).subarray(0, 40))).toBeNull()
    expect(minTtl(Uint8Array.from([1, 2, 3]))).toBeNull()
  })
})

describe('decodeBase64Url', () => {
  it('round-trips a query', () => {
    expect(decodeBase64Url(Buffer.from(QUERY).toString('base64url'))).toEqual(QUERY)
  })

  it('rejects padding, standard base64 characters and empty input', () => {
    expect(decodeBase64Url('AAAA==')).toBeNull()
    expect(decodeBase64Url('ab+/')).toBeNull()
    expect(decodeBase64Url('')).toBeNull()
  })
})

describe('isBlockedAnswer', () => {
  // Flags: QR, AA, RD, RA, NXDOMAIN, as Unbound answers an always_nxdomain zone.
  const BLOCKED_FLAGS = 0x8583

  it('spots the answer of a blocked name', () => {
    expect(isBlockedAnswer(answer([], BLOCKED_FLAGS))).toBe(true)
  })

  it('ignores a real not found, which carries the zone SOA and no AA flag', () => {
    const notFound = answer([900], 0x8183)
    notFound.set([0, 0, 0, 1], 6) // the record is in the authority section
    expect(isBlockedAnswer(notFound)).toBe(false)
    const withAa = answer([900], BLOCKED_FLAGS)
    withAa.set([0, 0, 0, 1], 6) // built-in zones such as .invalid: AA, but a SOA
    expect(isBlockedAnswer(withAa)).toBe(false)
  })

  it('ignores normal answers, queries and short messages', () => {
    expect(isBlockedAnswer(answer([60]))).toBe(false)
    expect(isBlockedAnswer(answer([], 0x8580))).toBe(false)
    expect(isBlockedAnswer(QUERY)).toBe(false)
    expect(isBlockedAnswer(QUERY.subarray(0, 8))).toBe(false)
  })
})
