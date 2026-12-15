import { describe, expect, it } from 'vitest'
import {
  CHARSETS, defaultGeneratorOptions, generatePassword, generatedEntropyBits, selectedSets, strengthOf,
  typedEntropyBits, uniformInt,
} from '../app/utils/password'

describe('uniformInt', () => {
  it('rejects values that would bias the result', () => {
    // max 3: 2^32 % 3 = 1, so the very top value must be skipped.
    const values = [2 ** 32 - 1, 7]
    expect(uniformInt(3, () => values.shift()!)).toBe(1)
  })

  it('stays in range and covers it', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 2000; i++) seen.add(uniformInt(10, () => Math.floor(Math.random() * 2 ** 32)))
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('refuses a bad range', () => {
    expect(() => uniformInt(0, () => 0)).toThrow(RangeError)
  })
})

describe('generatePassword', () => {
  it('has the asked length and one character of each chosen set', () => {
    for (let i = 0; i < 200; i++) {
      const password = generatePassword({ ...defaultGeneratorOptions(), length: 16 })
      expect(password).toHaveLength(16)
      expect(password).toMatch(/[a-z]/)
      expect(password).toMatch(/[A-Z]/)
      expect(password).toMatch(/\d/)
      expect(password).toMatch(/[!#$%&*+\-.:=?@^_~]/)
    }
  })

  it('leaves out look-alike characters and unsafe symbols', () => {
    const text = Array.from({ length: 100 }, () => generatePassword({ ...defaultGeneratorOptions(), length: 64 })).join('')
    expect(text).not.toMatch(/[Il1O0o"'`\\ ]/)
  })

  it('uses only lowercase when everything else is off', () => {
    expect(generatePassword({ length: 20, upper: false, digits: false, symbols: false, avoidLookalikes: false })).toMatch(/^[a-z]{20}$/)
  })

  it('clamps the length', () => {
    expect(generatePassword({ ...defaultGeneratorOptions(), length: 3 })).toHaveLength(16)
    expect(generatePassword({ ...defaultGeneratorOptions(), length: 500 })).toHaveLength(64)
  })

  it('does not repeat itself', () => {
    const passwords = new Set(Array.from({ length: 500 }, () => generatePassword(defaultGeneratorOptions())))
    expect(passwords.size).toBe(500)
  })
})

describe('strength', () => {
  it('computes the entropy of generated passwords', () => {
    const pool = selectedSets(defaultGeneratorOptions()).join('').length
    expect(pool).toBe(CHARSETS.lower.length + CHARSETS.upper.length + CHARSETS.digits.length + CHARSETS.symbols.length - 6)
    expect(generatedEntropyBits(defaultGeneratorOptions())).toBe(Math.round(24 * Math.log2(pool)))
    expect(strengthOf(generatedEntropyBits(defaultGeneratorOptions()))).toBe('excellent')
  })

  it('rates typed passwords, punishing repeats and runs', () => {
    expect(typedEntropyBits('')).toBe(0)
    expect(strengthOf(typedEntropyBits('aaaaaaaaaaaa'))).toBe('weak')
    expect(strengthOf(typedEntropyBits('abcdefghijkl'))).toBe('weak')
    expect(strengthOf(typedEntropyBits('123456789012'))).toBe('weak')
    expect(strengthOf(typedEntropyBits('correcthorse'))).toBe('weak')
    expect(strengthOf(typedEntropyBits('qmwnebrvtcyx'))).toBe('fair')
    expect(strengthOf(typedEntropyBits('Tr0ub4dor&3xKq!9'))).toBe('strong')
    expect(typedEntropyBits('aaaaaaaaaaaa')).toBeLessThan(typedEntropyBits('qmwnebrvtcyx'))
  })
})
