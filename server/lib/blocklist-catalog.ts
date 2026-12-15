/**
 * Well-known public blocklists offered in the dashboard. Sizes are rough and
 * only help choosing; the real count is shown after the first download.
 */

export type Strictness = 'light' | 'balanced' | 'strict'

export interface CatalogEntry {
  id: string
  name: string
  description: string
  strictness: Strictness
  url: string
  approxDomains: number
}

export const BLOCKLIST_CATALOG: readonly CatalogEntry[] = [
  {
    id: 'hagezi-light',
    name: 'HaGeZi Light',
    description: 'Ads, trackers and known bad sites. Almost never breaks a website.',
    strictness: 'light',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/light.txt',
    approxDomains: 90_000,
  },
  {
    id: 'hagezi-normal',
    name: 'HaGeZi Normal',
    description: 'A good default: ads, trackers, telemetry, phishing and malware.',
    strictness: 'balanced',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/multi.txt',
    approxDomains: 170_000,
  },
  {
    id: 'hagezi-pro',
    name: 'HaGeZi Pro',
    description: 'Stricter than Normal. Some sites or apps may need an allowlist entry.',
    strictness: 'strict',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt',
    approxDomains: 240_000,
  },
  {
    id: 'hagezi-pro-plus',
    name: 'HaGeZi Pro++',
    description: 'Most aggressive HaGeZi list. Expect to allowlist a few domains.',
    strictness: 'strict',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.plus.txt',
    approxDomains: 250_000,
  },
  {
    id: 'hagezi-tif',
    name: 'HaGeZi Threat Intelligence',
    description: 'Malware, phishing, scams and crypto mining. No ads. Works well next to an ad list.',
    strictness: 'balanced',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.txt',
    approxDomains: 850_000,
  },
  {
    id: 'oisd-small',
    name: 'OISD small',
    description: 'Ads and trackers only, tuned to avoid breaking anything.',
    strictness: 'light',
    url: 'https://small.oisd.nl/domainswild2',
    approxDomains: 60_000,
  },
  {
    id: 'oisd-big',
    name: 'OISD big',
    description: 'Ads, trackers, malware and phishing, still careful about breakage.',
    strictness: 'balanced',
    url: 'https://big.oisd.nl/domainswild2',
    approxDomains: 220_000,
  },
  {
    id: 'stevenblack',
    name: 'StevenBlack hosts',
    description: 'Classic hosts file: ads and malware.',
    strictness: 'balanced',
    url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
    approxDomains: 50_000,
  },
  {
    id: 'adguard-dns',
    name: 'AdGuard DNS filter',
    description: 'The list behind AdGuard DNS: ads and trackers.',
    strictness: 'balanced',
    url: 'https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt',
    approxDomains: 200_000,
  },
]

export function findCatalogEntry(id: string): CatalogEntry | null {
  return BLOCKLIST_CATALOG.find(entry => entry.id === id) ?? null
}
