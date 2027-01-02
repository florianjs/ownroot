import { describe, expect, it } from 'vitest'
import { normalizeAddress, normalizeCacheDomain, normalizeDeviceName, normalizeDomain, normalizeListName } from '../server/lib/validation'

describe('normalizeDomain', () => {
  it('normalizes case, trailing dot, wildcards and pasted URLs', () => {
    expect(normalizeDomain(' Ads.Example.COM. ')).toBe('ads.example.com')
    expect(normalizeDomain('*.tracker.example')).toBe('tracker.example')
    expect(normalizeDomain('https://ads.example.com/path?x=1')).toBe('ads.example.com')
    expect(normalizeDomain('_dmarc.example.com')).toBe('_dmarc.example.com')
  })

  it('rejects anything that could alter a resolver command', () => {
    for (const input of ['', '.', 'a b.com', 'evil.com\nlocal_zone . refuse', 'a..b', '-a.com', 'a-.com', 'ex ample', 'a.com always_refuse', 'x'.repeat(64) + '.com']) {
      expect(normalizeDomain(input), input).toBeNull()
    }
  })

  it('rejects names longer than 253 characters', () => {
    expect(normalizeDomain(Array(64).fill('abc').join('.'))).toBeNull()
  })
})

describe('normalizeCacheDomain', () => {
  it('keeps the full name and normalizes case and the final dot', () => {
    expect(normalizeCacheDomain(' WWW.Example.COM. ')).toBe('www.example.com')
    expect(normalizeCacheDomain('_dmarc.example.com')).toBe('_dmarc.example.com')
  })

  it('refuses broad targets, malformed names and extra commands', () => {
    for (const input of ['', ' ', '.', 'com.', '*.example.com', 'https://example.com', 'a..b', 'example.com\nflush_zone .', 'a.com b.com', 'x'.repeat(64) + '.com']) {
      expect(normalizeCacheDomain(input), input).toBeNull()
    }
  })
})

describe('normalizeAddress', () => {
  it('matches the address family to the record type', () => {
    expect(normalizeAddress('A', ' 192.168.1.10 ')).toBe('192.168.1.10')
    expect(normalizeAddress('AAAA', 'FD00::10')).toBe('fd00::10')
    expect(normalizeAddress('A', 'fd00::10')).toBeNull()
    expect(normalizeAddress('AAAA', '192.168.1.10')).toBeNull()
    expect(normalizeAddress('A', '192.168.1.10\nflush_zone .')).toBeNull()
  })

  it('rejects an IPv6 address tied to a network interface, which DNS cannot hold', () => {
    expect(normalizeAddress('AAAA', 'fe80::1%eth0')).toBeNull()
    expect(normalizeAddress('AAAA', 'fe80::1')).toBe('fe80::1')
  })
})

describe('normalizeDeviceName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeDeviceName("  Florian's   iPhone ")).toBe("Florian's iPhone")
  })

  it('rejects empty names, long names and control characters', () => {
    expect(normalizeDeviceName('   ')).toBeNull()
    expect(normalizeDeviceName('x'.repeat(41))).toBeNull()
    expect(normalizeDeviceName('a\x00b')).toBeNull()
  })
})

describe('normalizeListName', () => {
  it('accepts up to 60 characters and refuses control characters', () => {
    expect(normalizeListName('  My   school list ')).toBe('My school list')
    expect(normalizeListName('x'.repeat(60))).toBe('x'.repeat(60))
    expect(normalizeListName('x'.repeat(61))).toBeNull()
    expect(normalizeListName('a\nb')).toBe('a b')
    expect(normalizeListName('a\x7fb')).toBeNull()
  })
})
