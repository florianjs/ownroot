import { isIPv4, isIPv6 } from 'node:net'

/**
 * Everything a user types that ends up in a resolver command goes through
 * here first. Values that pass contain only characters that are safe to
 * place on an unbound-control command line.
 */

export type RecordType = 'A' | 'AAAA'

const LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/
const MAX_DOMAIN_LENGTH = 253
const MAX_DEVICE_NAME_LENGTH = 40
const MAX_LIST_NAME_LENGTH = 60

/**
 * Lowercases, trims and strips the trailing dot. Accepts a pasted URL or a
 * leading wildcard (`*.example.com`) since blocking a zone covers subdomains.
 * Returns null when the result is not a valid hostname.
 */
export function normalizeDomain(input: string): string | null {
  let value = input.trim().toLowerCase()
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '')
  return validHostname(value.replace(/^\*\./, '').replace(/\.$/, ''))
}

/** Require a full name. A wildcard or a top-level domain could clear a much wider scope than intended. */
export function normalizeCacheDomain(input: string): string | null {
  const value = input.trim().toLowerCase().replace(/\.$/, '')
  return value.includes('.') ? validHostname(value) : null
}

function validHostname(value: string): string | null {
  if (value.length === 0 || value.length > MAX_DOMAIN_LENGTH) return null
  const labels = value.split('.')
  if (!labels.every(label => LABEL.test(label))) return null
  return value
}

export function isRecordType(value: unknown): value is RecordType {
  return value === 'A' || value === 'AAAA'
}

/** Returns the address when it matches the record type, null otherwise. */
export function normalizeAddress(type: RecordType, input: string): string | null {
  const value = input.trim().toLowerCase()
  if (type === 'A') return isIPv4(value) ? value : null
  // `fe80::1%eth0` is valid for a computer, not in DNS: Unbound refuses it.
  return isIPv6(value) && !value.includes('%') ? value : null
}

function normalizeLabel(input: string, maxLength: number): string | null {
  const value = input.trim().replace(/\s+/g, ' ')
  if (value.length === 0 || value.length > maxLength) return null
  if (/\p{Cc}/u.test(value)) return null
  return value
}

export function normalizeDeviceName(input: string): string | null {
  return normalizeLabel(input, MAX_DEVICE_NAME_LENGTH)
}

/** Display name of a custom blocklist. Never sent to Unbound. */
export function normalizeListName(input: string): string | null {
  return normalizeLabel(input, MAX_LIST_NAME_LENGTH)
}
