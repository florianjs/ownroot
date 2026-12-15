import { connect } from 'node:net'

/**
 * Client for Unbound's remote-control protocol over a unix socket.
 * Same wire protocol as the `unbound-control` CLI: one command per
 * connection, the server answers in plain text and closes.
 */

const PROTOCOL_HEADER = 'UBCT1 '
const END_OF_INPUT = '\x04\n'
const DEFAULT_TIMEOUT_MS = 5000
/** Bulk commands get extra time per line: Unbound adds about 100,000 zones a second. */
const TIMEOUT_PER_INPUT_LINE_MS = 0.1
/** Commands whose answer can be one line per zone (a million with big blocklists). */
const SLOW_COMMANDS = new Set(['list_local_zones', 'list_local_data'])
const SLOW_COMMAND_TIMEOUT_MS = 60_000
const FORBIDDEN_CHARACTERS = ['\r', '\n', '\x04']

export class UnboundControlError extends Error {}

export interface ControlOptions {
  socketPath: string
  /** Extra lines for bulk commands such as `local_zones` or `local_datas`. */
  input?: string[]
  timeoutMs?: number
}

/** Commands are built from validated values; refuse anything multi-line anyway. */
function assertSingleLine(value: string): void {
  if (FORBIDDEN_CHARACTERS.some(character => value.includes(character))) throw new UnboundControlError('refusing multi-line control input')
}

/** Time limit for one command, scaled to the work it asks of Unbound. */
export function timeoutFor(command: string, input?: readonly string[]): number {
  if (SLOW_COMMANDS.has(command)) return SLOW_COMMAND_TIMEOUT_MS
  return DEFAULT_TIMEOUT_MS + Math.ceil((input?.length ?? 0) * TIMEOUT_PER_INPUT_LINE_MS)
}

export function control(command: string, options: ControlOptions): Promise<string> {
  assertSingleLine(command)
  options.input?.forEach(assertSingleLine)

  return new Promise((resolve, reject) => {
    const socket = connect(options.socketPath)
    let output = ''

    socket.setEncoding('utf8')
    socket.setTimeout(options.timeoutMs ?? timeoutFor(command, options.input), () => {
      socket.destroy(new UnboundControlError('unbound control timeout'))
    })
    socket.once('error', (error) => reject(new UnboundControlError(error.message)))
    socket.once('connect', () => {
      socket.write(`${PROTOCOL_HEADER}${command}\n`)
      if (options.input) socket.write(options.input.map(line => `${line}\n`).join('') + END_OF_INPUT)
    })
    socket.on('data', (chunk: string) => {
      output += chunk
    })
    socket.once('end', () => {
      if (output.startsWith('error')) reject(new UnboundControlError(output.trim()))
      else resolve(output)
    })
  })
}

export type UnboundStats = Record<string, number>

/** Parses the `key=value` lines printed by `stats_noreset`. */
export function parseStats(text: string): UnboundStats {
  const stats: UnboundStats = {}
  for (const line of text.split('\n')) {
    const separator = line.indexOf('=')
    if (separator <= 0) continue
    const value = Number(line.slice(separator + 1))
    if (Number.isFinite(value)) stats[line.slice(0, separator)] = value
  }
  return stats
}

const HISTOGRAM_KEY = /^histogram\.(\d+)\.(\d+)\.to\.(\d+)\.(\d+)$/

export interface HistogramBucket {
  /** Upper bound of the bucket, in seconds. */
  upperSeconds: number
  count: number
}

/** Unbound's recursion time histogram (`extended-statistics`), shortest bucket first. */
export function histogramBuckets(stats: UnboundStats): HistogramBucket[] {
  const buckets: HistogramBucket[] = []
  for (const [key, count] of Object.entries(stats)) {
    const match = HISTOGRAM_KEY.exec(key)
    if (match) buckets.push({ upperSeconds: Number(match[3]) + Number(match[4]) / 1e6, count })
  }
  return buckets.sort((a, b) => a.upperSeconds - b.upperSeconds)
}

/**
 * Percentile of a histogram, in milliseconds: the upper bound of the bucket
 * the percentile falls in, so a ceiling precise to a factor of two.
 * Null when the histogram is empty.
 */
export function bucketPercentileMs(buckets: readonly HistogramBucket[], percentile: number): number | null {
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0)
  if (total === 0) return null
  const target = total * percentile
  let seen = 0
  for (const bucket of buckets) {
    seen += bucket.count
    if (seen >= target) return Math.round(bucket.upperSeconds * 1000)
  }
  return null
}

/** Recursion time percentile since Unbound started, in milliseconds; null before the first recursion. */
export function recursionPercentileMs(stats: UnboundStats, percentile: number): number | null {
  return bucketPercentileMs(histogramBuckets(stats), percentile)
}

export interface ResolverSummary {
  uptimeSeconds: number
  queries: number
  cacheHits: number
  cacheMisses: number
  /** Share of queries answered from cache, 0..1, or null before the first query. */
  cacheHitRatio: number | null
  /** Answers served from an expired cache entry while it was refreshed (serve stale). */
  staleAnswers: number
  /** Cache entries refreshed before they expired. */
  prefetches: number
  averageRecursionMs: number
  medianRecursionMs: number
  /** 95th percentile of recursion time, from the histogram; null before the first recursion. */
  p95RecursionMs: number | null
  dnssecSecure: number
  dnssecBogus: number
  nxdomain: number
  servfail: number
  cachedMessages: number
  cachedRecords: number
}

export function summarize(stats: UnboundStats): ResolverSummary {
  const read = (key: string): number => stats[key] ?? 0
  const cacheHits = read('total.num.cachehits')
  const cacheMisses = read('total.num.cachemiss')
  const answered = cacheHits + cacheMisses

  return {
    uptimeSeconds: Math.floor(read('time.up')),
    queries: read('total.num.queries'),
    cacheHits,
    cacheMisses,
    cacheHitRatio: answered > 0 ? cacheHits / answered : null,
    staleAnswers: read('total.num.expired'),
    prefetches: read('total.num.prefetch'),
    averageRecursionMs: Math.round(read('total.recursion.time.avg') * 1000),
    medianRecursionMs: Math.round(read('total.recursion.time.median') * 1000),
    p95RecursionMs: recursionPercentileMs(stats, 0.95),
    dnssecSecure: read('num.answer.secure'),
    dnssecBogus: read('num.answer.bogus'),
    nxdomain: read('num.answer.rcode.NXDOMAIN'),
    servfail: read('num.answer.rcode.SERVFAIL'),
    cachedMessages: read('msg.cache.count'),
    cachedRecords: read('rrset.cache.count'),
  }
}
