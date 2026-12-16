import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (value: string): Buffer => createHash('sha256').update(value).digest()

/** Constant-time string comparison (hashing first hides the length too). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b))
}

/** Finds the entry whose secret matches, checking every entry each time. */
export function findBySecret<T>(entries: T[], secret: string, read: (entry: T) => string): T | null {
  let match: T | null = null
  for (const entry of entries) {
    if (safeEqual(read(entry), secret)) match = entry
  }
  return match
}

/** Fixed-window limiter for login attempts, kept in memory. */
export class RateLimiter {
  private readonly attempts = new Map<string, { count: number, resetAt: number }>()
  private prunedAt = 0

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  /** Records one attempt and returns false once the key is over the limit. */
  allow(key: string, now: number = Date.now()): boolean {
    if (now - this.prunedAt >= this.windowMs) this.prune(now)
    const entry = this.attempts.get(key)
    if (!entry || entry.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs })
      return true
    }
    entry.count += 1
    return entry.count <= this.limit
  }

  /** Keys held in memory. */
  get size(): number {
    return this.attempts.size
  }

  /** Forgets keys whose window is over, so addresses do not stay in memory. */
  private prune(now: number): void {
    this.prunedAt = now
    for (const [key, entry] of this.attempts) if (entry.resetAt <= now) this.attempts.delete(key)
  }

  reset(key: string): void {
    this.attempts.delete(key)
  }
}
