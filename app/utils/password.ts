/**
 * Password generator and strength estimate for the setup wizard.
 * Runs in the browser with the Web Crypto API: the password never leaves
 * the page until the admin saves it.
 */

export const CHARSETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  // No quotes, backslash or space: safe to paste in a shell or a .env file.
  symbols: '!#$%&*+-.:=?@^_~',
} as const

/** Characters easy to confuse when read aloud or copied by hand. */
const LOOKALIKES = new Set('Il1O0o')

export type CharsetName = keyof typeof CHARSETS

export interface GeneratorOptions {
  length: number
  upper: boolean
  digits: boolean
  symbols: boolean
  avoidLookalikes: boolean
}

export const MIN_GENERATED_LENGTH = 16
export const MAX_GENERATED_LENGTH = 64

export const defaultGeneratorOptions = (): GeneratorOptions => ({
  length: 24, upper: true, digits: true, symbols: true, avoidLookalikes: true,
})

/** Uniform integer in [0, max), from a source of random 32-bit values. Rejection sampling: no modulo bias. */
export function uniformInt(max: number, random32: () => number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError('max out of range')
  const limit = 2 ** 32 - (2 ** 32 % max)
  for (;;) {
    const value = random32()
    if (value < limit) return value % max
  }
}

export function cryptoRandom32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!
}

/** The character sets the options turn on; lowercase is always used. */
export function selectedSets(options: GeneratorOptions): string[] {
  const names: CharsetName[] = ['lower']
  if (options.upper) names.push('upper')
  if (options.digits) names.push('digits')
  if (options.symbols) names.push('symbols')
  return names.map(name => [...CHARSETS[name]].filter(c => !(options.avoidLookalikes && LOOKALIKES.has(c))).join(''))
}

/**
 * A random password with at least one character of each chosen set,
 * the rest drawn from all of them, then shuffled (Fisher-Yates).
 */
export function generatePassword(options: GeneratorOptions, random32: () => number = cryptoRandom32): string {
  const length = Math.min(MAX_GENERATED_LENGTH, Math.max(MIN_GENERATED_LENGTH, Math.round(options.length)))
  const sets = selectedSets(options)
  const pool = sets.join('')
  const pick = (from: string): string => from[uniformInt(from.length, random32)]!
  const chars = sets.map(pick)
  while (chars.length < length) chars.push(pick(pool))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = uniformInt(i + 1, random32)
    ;[chars[i], chars[j]] = [chars[j]!, chars[i]!]
  }
  return chars.join('')
}

/** Entropy of a generated password, in bits. */
export function generatedEntropyBits(options: GeneratorOptions): number {
  return Math.round(options.length * Math.log2(selectedSets(options).join('').length))
}

/**
 * Rough entropy of a typed password: length times the size of the character
 * classes it uses. Repeats and common patterns lower it; it never claims
 * more than a random password of the same shape would have.
 */
export function typedEntropyBits(password: string): number {
  if (!password) return 0
  let pool = 0
  if (/[a-z]/.test(password)) pool += 26
  if (/[A-Z]/.test(password)) pool += 26
  if (/\d/.test(password)) pool += 10
  if (/[^a-zA-Z\d]/.test(password)) pool += 33
  const chars = [...password]
  // Each character repeated from the one before, or a run like "abc" / "123", counts for little.
  let effective = 0
  chars.forEach((c, i) => {
    const prev = chars[i - 1]
    const step = prev ? c.charCodeAt(0) - prev.charCodeAt(0) : null
    effective += step === 0 || step === 1 || step === -1 ? 0.25 : 1
  })
  const distinct = new Set(chars).size
  return Math.round(Math.min(effective, distinct * 2) * Math.log2(Math.max(pool, 2)))
}

export type Strength = 'weak' | 'fair' | 'strong' | 'excellent'

export function strengthOf(bits: number): Strength {
  if (bits < 50) return 'weak'
  if (bits < 75) return 'fair'
  if (bits < 110) return 'strong'
  return 'excellent'
}
