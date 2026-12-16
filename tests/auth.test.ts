import { describe, expect, it } from 'vitest'
import { RateLimiter, findBySecret, safeEqual } from '../server/lib/auth'

describe('safeEqual', () => {
  it('compares strings of any length', () => {
    expect(safeEqual('secret', 'secret')).toBe(true)
    expect(safeEqual('secret', 'secreT')).toBe(false)
    expect(safeEqual('secret', 'a much longer string')).toBe(false)
    expect(safeEqual('', '')).toBe(true)
  })
})

describe('findBySecret', () => {
  const devices = [{ name: 'phone', token: 'aaa' }, { name: 'laptop', token: 'bbb' }]

  it('returns the matching entry or null', () => {
    expect(findBySecret(devices, 'bbb', d => d.token)?.name).toBe('laptop')
    expect(findBySecret(devices, 'ccc', d => d.token)).toBeNull()
    expect(findBySecret([], 'aaa', (d: { token: string }) => d.token)).toBeNull()
  })
})

describe('RateLimiter', () => {
  it('blocks after the limit and recovers when the window ends', () => {
    const limiter = new RateLimiter(2, 1000)
    expect(limiter.allow('ip', 0)).toBe(true)
    expect(limiter.allow('ip', 10)).toBe(true)
    expect(limiter.allow('ip', 20)).toBe(false)
    expect(limiter.allow('other', 20)).toBe(true)
    expect(limiter.allow('ip', 1000)).toBe(true)
  })

  it('forgets addresses whose window is over', () => {
    const limiter = new RateLimiter(2, 1000)
    for (let i = 0; i < 100; i++) limiter.allow(`ip${i}`, 5000)
    expect(limiter.size).toBe(100)
    limiter.allow('late', 6000)
    expect(limiter.size).toBe(1)
  })

  it('forgets a key on reset', () => {
    const limiter = new RateLimiter(1, 1000)
    limiter.allow('ip', 0)
    limiter.reset('ip')
    expect(limiter.allow('ip', 1)).toBe(true)
  })
})
