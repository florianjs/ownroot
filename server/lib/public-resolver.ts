import { questionCount, readQuestion } from './dns-wire'

/**
 * Checks for the open DoH endpoint (`/dns-query`, no device token).
 * Anyone can reach it, so it answers less than a device address does.
 */

/** Padded DoH queries come in 128-byte blocks; a real query never needs more than this. */
export const PUBLIC_MAX_QUERY_LENGTH = 512

const TYPE_IXFR = 251
const TYPE_AXFR = 252
const TYPE_ANY = 255
const REFUSED_TYPES = new Set([TYPE_IXFR, TYPE_AXFR, TYPE_ANY])

export type PublicVerdict = 'answer' | 'refuse'

/**
 * 'refuse' for questions a stranger should not get an answer to:
 * ANY and zone transfers (abuse), several questions at once, and the names
 * of local records (they describe the owner's own network).
 * `localNames` are record names as stored: lowercase, no trailing dot.
 */
export function judgePublicQuery(query: Uint8Array, localNames: ReadonlySet<string>): PublicVerdict {
  if (questionCount(query) !== 1) return 'refuse'
  const question = readQuestion(query)
  if (!question || REFUSED_TYPES.has(question.type)) return 'refuse'
  return localNames.has(question.name) ? 'refuse' : 'answer'
}

const PRUNE_EVERY_MS = 60_000

/**
 * Token bucket per client address, in memory only: addresses are never
 * written, logged or shown. A bucket that has refilled is forgotten.
 */
export class ClientBuckets {
  private readonly buckets = new Map<string, { tokens: number, at: number }>()
  private prunedAt = 0

  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
    private readonly maxClients: number,
  ) {}

  get size(): number {
    return this.buckets.size
  }

  /** Spends one token for this client; false when it has none left. */
  take(client: string, now: number = Date.now()): boolean {
    // Idle addresses leave memory within a minute or so of refilling.
    if (now - this.prunedAt >= PRUNE_EVERY_MS) this.prune(now)
    let bucket = this.buckets.get(client)
    if (bucket) {
      bucket.tokens = Math.min(this.burst, bucket.tokens + ((now - bucket.at) / 1000) * this.perSecond)
      bucket.at = now
    }
    else {
      if (this.buckets.size >= this.maxClients) this.prune(now)
      if (this.buckets.size >= this.maxClients) return false
      bucket = { tokens: this.burst, at: now }
      this.buckets.set(client, bucket)
    }
    if (bucket.tokens < 1) return false
    bucket.tokens -= 1
    return true
  }

  /** Forgets clients whose bucket is full again: they are back to a fresh start anyway. */
  prune(now: number = Date.now()): void {
    this.prunedAt = now
    const refillMs = (this.burst / this.perSecond) * 1000
    for (const [client, bucket] of this.buckets) {
      if (now - bucket.at >= refillMs) this.buckets.delete(client)
    }
  }
}
