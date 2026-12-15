import { describe, expect, it } from 'vitest'
import { formatCompact, niceTicks, segments, timeTicks } from '../app/utils/chart'

describe('niceTicks', () => {
  it('rounds the top up to a readable step', () => {
    expect(niceTicks(87)).toEqual([0, 25, 50, 75, 100])
    expect(niceTicks(1)).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(niceTicks(1234)).toEqual([0, 500, 1000, 1500])
  })

  it('has a usable scale with no data', () => {
    expect(niceTicks(0)).toEqual([0, 1])
    expect(niceTicks(Number.NaN)).toEqual([0, 1])
  })

  it('always reaches the maximum', () => {
    for (const max of [3, 17, 99, 101, 4321, 0.07]) expect(niceTicks(max).at(-1)).toBeGreaterThanOrEqual(max)
  })
})

describe('segments', () => {
  it('splits where a period is missing', () => {
    expect(segments([0, 60, 120, 300, 360, 600], 60)).toEqual([[0, 1, 2], [3, 4], [5]])
  })

  it('handles no points', () => {
    expect(segments([], 60)).toEqual([])
  })
})

describe('timeTicks', () => {
  it('picks round times inside the range', () => {
    const from = Date.UTC(2026, 11, 15, 10, 7) / 1000
    const ticks = timeTicks(from, from + 3600)
    expect(ticks.length).toBeGreaterThanOrEqual(3)
    expect(ticks.length).toBeLessThanOrEqual(5)
    for (const t of ticks) {
      expect(t % 900).toBe(0)
      expect(t).toBeGreaterThanOrEqual(from)
    }
  })

  it('uses days for a month', () => {
    const from = Date.UTC(2026, 10, 15) / 1000
    const ticks = timeTicks(from, from + 30 * 86400)
    expect(ticks.every(t => t % 86400 === 0)).toBe(true)
    expect(ticks.length).toBeLessThanOrEqual(5)
  })
})

describe('formatCompact', () => {
  it('shortens big numbers', () => {
    expect(formatCompact(950)).toBe('950')
    expect(formatCompact(1234)).toBe('1.2K')
    expect(formatCompact(3_400_000)).toBe('3.4M')
  })
})
