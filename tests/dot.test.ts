import { describe, expect, it } from 'vitest'
import { FrameReader, classifyServerName, createDotLabel, dotHostFor, frame } from '../server/lib/dot'

const DOMAIN = 'dns.example.com'

describe('createDotLabel', () => {
  it('makes 26 lowercase base32 characters, different each time', () => {
    const labels = new Set(Array.from({ length: 200 }, createDotLabel))
    expect(labels.size).toBe(200)
    for (const label of labels) expect(label).toMatch(/^[a-z2-7]{26}$/)
  })

  it('uses the whole alphabet', () => {
    const seen = new Set(Array.from({ length: 200 }, createDotLabel).join(''))
    expect(seen.size).toBe(32)
  })
})

describe('classifyServerName', () => {
  const label = createDotLabel()

  it('reads a device label, whatever the case or a trailing dot', () => {
    expect(classifyServerName(dotHostFor(label, DOMAIN), DOMAIN)).toEqual({ kind: 'device', label })
    expect(classifyServerName(`${label.toUpperCase()}.DNS.example.com.`, DOMAIN)).toEqual({ kind: 'device', label })
  })

  it('treats no SNI and the bare domain as the public resolver', () => {
    expect(classifyServerName(undefined, DOMAIN)).toEqual({ kind: 'public' })
    expect(classifyServerName(false, DOMAIN)).toEqual({ kind: 'public' })
    expect(classifyServerName('DNS.example.com', DOMAIN)).toEqual({ kind: 'public' })
  })

  it('refuses other names', () => {
    for (const name of ['example.com', `${label}.other.com`, `a.${label}.${DOMAIN}`, `short.${DOMAIN}`, `${label.slice(0, 25)}1.${DOMAIN}`, `x${DOMAIN}`]) {
      expect(classifyServerName(name, DOMAIN)).toEqual({ kind: 'unknown' })
    }
  })
})

describe('FrameReader', () => {
  it('splits messages across and within chunks', () => {
    const one = Uint8Array.from([1, 2, 3])
    const two = Uint8Array.from([4, 5])
    const stream = Buffer.concat([frame(one), frame(two), frame(Uint8Array.from([9]))])
    const reader = new FrameReader()
    expect(reader.push(stream.subarray(0, 1))).toEqual([])
    expect(reader.push(stream.subarray(1, 7))).toEqual([one])
    expect(reader.buffered).toBe(2)
    expect(reader.push(stream.subarray(7))).toEqual([two, Uint8Array.from([9])])
    expect(reader.buffered).toBe(0)
  })

  it('accepts an empty message', () => {
    expect(new FrameReader().push(frame(new Uint8Array(0)))).toEqual([new Uint8Array(0)])
  })
})
