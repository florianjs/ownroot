import { isIP } from 'node:net'
import { normalizeDomain } from './validation'

/**
 * Reads public blocklists. One parser handles the three common formats line
 * by line, since some lists mix them:
 * - hosts files: `0.0.0.0 ads.example.com`
 * - plain domain lists: `ads.example.com`, `*.ads.example.com`
 * - AdBlock-style DNS rules: `||ads.example.com^`
 * Every domain goes through `normalizeDomain`; anything else is skipped and counted.
 */

export interface ParsedBlocklist {
  /** Valid domains, deduplicated, without subdomains of another entry, sorted. */
  domains: string[]
  /** Lines that looked like rules but were refused. */
  skipped: number
}

/** Names hosts files map on purpose; never treat them as blocks. */
const HOSTS_BUILTINS = new Set([
  'localhost',
  'localhost.localdomain',
  'local',
  'broadcasthost',
  'ip6-localhost',
  'ip6-loopback',
  'ip6-localnet',
  'ip6-mcastprefix',
  'ip6-allnodes',
  'ip6-allrouters',
  'ip6-allhosts',
])

const HOSTS_ADDRESS = /^(0\.0\.0\.0|127\.0\.0\.1|::1?|0)$/
/** `||domain^`, optionally followed by `$important` or other options. */
const ADBLOCK_RULE = /^\|\|([^/^$*|]+)\^(\$.*)?$/
/** AdBlock options that still mean "block the whole domain for everyone". */
const ADBLOCK_SAFE_OPTIONS = /^\$(important|all|document)?(,(important|all|document))*$/

/** Returns a domain fit for blocking, or null. */
function toBlockableDomain(raw: string): string | null {
  if (isIP(raw.replace(/^\[|\]$/g, '')) !== 0) return null
  const domain = normalizeDomain(raw)
  if (domain === null || HOSTS_BUILTINS.has(domain)) return null
  // A single label would block a whole top-level domain.
  if (!domain.includes('.')) return null
  return domain
}

/** Domains named by one line: an empty array for comments, null for a refused rule. */
function parseLine(line: string): string[] | null {
  const text = line.replace(/\s#.*$/, '').trim()
  if (text === '' || text.startsWith('#') || text.startsWith('!') || text.startsWith('[')) return []

  if (text.startsWith('||')) {
    const match = ADBLOCK_RULE.exec(text)
    if (!match || (match[2] !== undefined && !ADBLOCK_SAFE_OPTIONS.test(match[2]))) return null
    const domain = toBlockableDomain(match[1] ?? '')
    return domain === null ? null : [domain]
  }
  // Exceptions (`@@`), cosmetic rules and URL patterns do not translate to DNS.
  if (text.startsWith('@@') || text.includes('##') || text.includes('/') || text.includes('^')) return null

  const tokens = text.split(/\s+/)
  if (tokens.length > 1) {
    const names = tokens.slice(1).filter(name => !HOSTS_BUILTINS.has(name.toLowerCase()))
    // System lines such as `ff00::0 ip6-localnet`, whatever their address.
    if (names.length === 0) return []
    if (!HOSTS_ADDRESS.test(tokens[0] ?? '')) return null
    const domains = names.map(toBlockableDomain).filter((domain): domain is string => domain !== null)
    return domains.length === names.length ? domains : null
  }

  const domain = toBlockableDomain(text)
  return domain === null ? null : [domain]
}

/**
 * Keeps only the shortest names: blocking `example.com` already blocks
 * `ads.example.com` (`always_nxdomain` covers subdomains).
 */
export function compactSet(domains: Iterable<string>): Set<string> {
  // Shortest names first, so a parent is always kept before its subdomains are checked.
  const byDepth: string[][] = []
  for (const domain of new Set(domains)) {
    const depth = domain.split('.').length
    ;(byDepth[depth] ??= []).push(domain)
  }

  const kept = new Set<string>()
  for (const group of byDepth) {
    for (const domain of group ?? []) {
      let covered = false
      let dot = domain.indexOf('.')
      while (dot !== -1 && !covered) {
        const parent = domain.slice(dot + 1)
        // Never treat a top-level domain alone as a parent.
        if (!parent.includes('.')) break
        covered = kept.has(parent)
        dot = domain.indexOf('.', dot + 1)
      }
      if (!covered) kept.add(domain)
    }
  }
  return kept
}

/** Same as `compactSet`, sorted. */
export const compactDomains = (domains: Iterable<string>): string[] => [...compactSet(domains)].sort()

export function parseBlocklist(text: string): ParsedBlocklist {
  const found: string[] = []
  let skipped = 0
  for (const line of text.split(/\r?\n/)) {
    const domains = parseLine(line)
    if (domains === null) skipped++
    else found.push(...domains)
  }
  return { domains: compactDomains(found), skipped }
}
