import { describe, expect, it } from 'vitest'
import { compactDomains, parseBlocklist } from '../server/lib/blocklist'

describe('parseBlocklist', () => {
  it('reads hosts files', () => {
    const list = [
      '# Title: StevenBlack/hosts',
      '127.0.0.1 localhost',
      '::1 localhost ip6-localhost ip6-loopback',
      '255.255.255.255 broadcasthost',
      'fe80::1%lo0 localhost',
      'ff00::0 ip6-mcastprefix',
      '0.0.0.0 0.0.0.0',
      '0.0.0.0 ads.example.com',
      '127.0.0.1\tTracker.Example.NET  # inline comment',
      '0.0.0.0 a.example.org b.example.org',
    ].join('\n')
    expect(parseBlocklist(list)).toEqual({
      domains: ['a.example.org', 'ads.example.com', 'b.example.org', 'tracker.example.net'],
      skipped: 1,
    })
  })

  it('reads plain domain lists, with wildcards and Windows line endings', () => {
    expect(parseBlocklist('# HaGeZi\r\nads.example.com\r\n*.track.example.net\r\n\r\npixel.example.org.\r\n')).toEqual({
      domains: ['ads.example.com', 'pixel.example.org', 'track.example.net'],
      skipped: 0,
    })
  })

  it('reads AdBlock-style DNS rules and refuses the ones DNS cannot express', () => {
    const list = [
      '[Adblock Plus 2.0]',
      '! Title: AdGuard DNS filter',
      '||ads.example.com^',
      '||metrics.example.net^$important',
      '@@||allowed.example.com^',
      '||example.org^$third-party',
      '||cdn.example.org/ads/*',
      '||*.wild.example.com^',
      'example.com##.banner',
      '/banner[0-9]+/',
    ].join('\n')
    expect(parseBlocklist(list)).toEqual({ domains: ['ads.example.com', 'metrics.example.net'], skipped: 6 })
  })

  it('refuses IP addresses, single labels and hostile lines', () => {
    const list = [
      '1.2.3.4',
      '2001:db8::1',
      'com',
      '0.0.0.0 com',
      '10.0.0.1 router.example.com',
      'evil.example.com\x04',
      'bad..example.com',
      '-bad.example.com',
      `${'a'.repeat(64)}.example.com`,
      'ok.example.com',
    ].join('\n')
    expect(parseBlocklist(list)).toEqual({ domains: ['ok.example.com'], skipped: 9 })
  })

  it('never returns a value that could break a control command', () => {
    const { domains } = parseBlocklist('a.example.com stop\nb.example.com\vlocal_zone x\n0.0.0.0 c.example.com d.example.com')
    for (const domain of domains) expect(domain).toMatch(/^[a-z0-9_.-]+$/)
  })

  it('handles an empty list', () => {
    expect(parseBlocklist('')).toEqual({ domains: [], skipped: 0 })
  })
})

describe('compactDomains', () => {
  it('drops duplicates and subdomains of another entry', () => {
    expect(compactDomains([
      'ads.example.com',
      'example.com',
      'a.b.example.com',
      'example.com',
      'tracker.example.net',
      'example.net.evil.org',
    ])).toEqual(['example.com', 'example.net.evil.org', 'tracker.example.net'])
  })

  it('does not treat a shared suffix as a parent', () => {
    expect(compactDomains(['badexample.com', 'example.com'])).toEqual(['badexample.com', 'example.com'])
  })
})
