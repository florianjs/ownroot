import { describe, expect, it } from 'vitest'
import { formatCount, formatPercent, formatRelative, formatUptime } from '../app/utils/format'

describe('formatUptime', () => {
  it('shows the two largest units', () => {
    expect(formatUptime(30)).toBe('less than a minute')
    expect(formatUptime(60)).toBe('1 minute')
    expect(formatUptime(3 * 3600 + 5 * 60 + 9)).toBe('3 hours, 5 minutes')
    expect(formatUptime(2 * 86400 + 3600 + 120)).toBe('2 days, 1 hour')
    expect(formatUptime(86400)).toBe('1 day')
  })
})

describe('numbers', () => {
  it('groups thousands and rounds percentages', () => {
    expect(formatCount(1234567)).toBe('1,234,567')
    expect(formatPercent(0.746)).toBe('75%')
  })
})

describe('formatRelative', () => {
  const now = new Date('2026-12-15T12:00:00Z')
  const ago = (seconds: number): string => new Date(now.getTime() - seconds * 1000).toISOString()

  it('uses the largest whole unit', () => {
    expect(formatRelative(ago(20), now)).toBe('just now')
    expect(formatRelative(ago(60), now)).toBe('1 minute ago')
    expect(formatRelative(ago(5 * 3600 + 120), now)).toBe('5 hours ago')
    expect(formatRelative(ago(2 * 86400), now)).toBe('2 days ago')
  })

  it('never shows a time in the future', () => {
    expect(formatRelative(ago(-300), now)).toBe('just now')
  })
})
