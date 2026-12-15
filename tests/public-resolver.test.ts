import { describe, expect, it } from 'vitest'
import { RCODE_SERVFAIL, errorAnswer, questionCount, readQuestion, refusedAnswer } from '../server/lib/dns-wire'
import { ClientBuckets, judgePublicQuery } from '../server/lib/public-resolver'

/** Query for `name` of `type`, ID 0x1234, recursion desired. */
function query(name: string, type = 1, questions = 1): Uint8Array {
  const labels = name ? name.split('.').flatMap(label => [label.length, ...Buffer.from(label)]) : []
  return Uint8Array.from([
    0x12, 0x34, 0x01, 0x00, 0x00, questions, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ...labels, 0,
    type >> 8, type & 0xff, 0x00, 0x01,
  ])
}

const NO_LOCAL = new Set<string>()

describe('readQuestion', () => {
  it('reads the name in lowercase and the type', () => {
    expect(readQuestion(query('NAS.Home.arpa', 28))).toEqual({ name: 'nas.home.arpa', type: 28, end: 31 })
    expect(readQuestion(query('', 2))?.name).toBe('')
  })

  it('rejects truncated and compressed names', () => {
    expect(readQuestion(query('example.com').subarray(0, 20))).toBeNull()
    const compressed = Uint8Array.from([...query('').subarray(0, 12), 0xc0, 0x0c, 0, 1, 0, 1])
    expect(readQuestion(compressed)).toBeNull()
    expect(readQuestion(query('example.com').subarray(0, 26))).toBeNull()
  })
})

describe('refusedAnswer', () => {
  it('keeps ID, RD and question, sets QR, RA and REFUSED, drops other sections', () => {
    const withExtra = Uint8Array.from([...query('example.com'), 0, 0, 41, 4, 0xd0, 0, 0, 0, 0, 0, 0])
    withExtra[11] = 1
    const answer = refusedAnswer(withExtra)!
    expect(Array.from(answer.subarray(0, 12))).toEqual([0x12, 0x34, 0x81, 0x85, 0, 1, 0, 0, 0, 0, 0, 0])
    expect(Array.from(answer.subarray(12))).toEqual(Array.from(query('example.com').subarray(12)))
    expect(questionCount(answer)).toBe(1)
  })

  it('returns null when the question is unreadable', () => {
    expect(refusedAnswer(query('example.com').subarray(0, 14))).toBeNull()
  })
})

describe('judgePublicQuery', () => {
  it('answers ordinary questions', () => {
    expect(judgePublicQuery(query('example.com'), NO_LOCAL)).toBe('answer')
    expect(judgePublicQuery(query('example.com', 65), NO_LOCAL)).toBe('answer')
  })

  it('refuses ANY, zone transfers and several questions', () => {
    for (const type of [255, 252, 251]) expect(judgePublicQuery(query('example.com', type), NO_LOCAL)).toBe('refuse')
    expect(judgePublicQuery(query('example.com', 1, 2), NO_LOCAL)).toBe('refuse')
    expect(judgePublicQuery(query('example.com', 1, 0), NO_LOCAL)).toBe('refuse')
  })

  it('refuses the names of local records, whatever the case', () => {
    const local = new Set(['nas.home.arpa'])
    expect(judgePublicQuery(query('NAS.home.arpa'), local)).toBe('refuse')
    expect(judgePublicQuery(query('nas.home.arpa', 28), local)).toBe('refuse')
    expect(judgePublicQuery(query('other.home.arpa'), local)).toBe('answer')
  })

  it('refuses malformed questions', () => {
    expect(judgePublicQuery(query('example.com').subarray(0, 20), NO_LOCAL)).toBe('refuse')
  })
})

describe('ClientBuckets', () => {
  it('allows a burst, then refills over time', () => {
    const buckets = new ClientBuckets(3, 1, 10)
    expect([1, 2, 3, 4].map(() => buckets.take('a', 0))).toEqual([true, true, true, false])
    expect(buckets.take('b', 0)).toBe(true)
    expect(buckets.take('a', 500)).toBe(false)
    expect(buckets.take('a', 1000)).toBe(true)
    expect(buckets.take('a', 1000)).toBe(false)
  })

  it('forgets clients once their bucket is full again', () => {
    const buckets = new ClientBuckets(2, 1, 10)
    buckets.take('a', 0)
    buckets.take('b', 1500)
    buckets.prune(2000)
    expect(buckets.size).toBe(1)
    buckets.prune(3500)
    expect(buckets.size).toBe(0)
  })

  it('prunes on its own after a minute', () => {
    const buckets = new ClientBuckets(2, 1, 10)
    buckets.take('a', 0)
    buckets.take('b', 59_000)
    expect(buckets.size).toBe(2)
    buckets.take('b', 61_000)
    expect(buckets.size).toBe(1)
  })

  it('refuses new clients when full, until old ones expire', () => {
    const buckets = new ClientBuckets(2, 1, 2)
    expect(buckets.take('a', 0)).toBe(true)
    expect(buckets.take('b', 0)).toBe(true)
    expect(buckets.take('c', 1000)).toBe(false)
    expect(buckets.take('c', 2000)).toBe(true)
  })
})

describe('errorAnswer', () => {
  it('sets the given RCODE', () => {
    expect(errorAnswer(query('example.com'), RCODE_SERVFAIL)![3]).toBe(0x82)
  })
})
