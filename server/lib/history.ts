import { bucketPercentileMs, histogramBuckets, type HistogramBucket, type UnboundStats } from './unbound-control'

/**
 * History of Unbound's counters for the stats page. Unbound only gives
 * totals since it started; a sample is taken every minute and the difference
 * with the previous one becomes a point. Aggregate counters only, never a
 * name or a client (invariant 1).
 *
 * Kept: one point a minute for 24 hours, one point an hour for 30 days.
 */

export const COUNTER_KEYS = {
  queries: 'total.num.queries',
  cacheHits: 'total.num.cachehits',
  cacheMisses: 'total.num.cachemiss',
  stale: 'total.num.expired',
  prefetches: 'total.num.prefetch',
  recursions: 'total.num.recursivereplies',
  nxdomain: 'num.answer.rcode.NXDOMAIN',
  servfail: 'num.answer.rcode.SERVFAIL',
  secure: 'num.answer.secure',
  bogus: 'num.answer.bogus',
} as const

type UnboundCounterName = keyof typeof COUNTER_KEYS
/**
 * `blocked` comes from the app, not from Unbound: answers stopped by a block or
 * a list over DoH and DoT (Unbound has no counter for them). It restarts with
 * the app, separately from Unbound's counters.
 */
export type CounterName = UnboundCounterName | 'blocked'
export type Counters = Record<CounterName, number>
const UNBOUND_COUNTER_NAMES = Object.keys(COUNTER_KEYS) as UnboundCounterName[]
const COUNTER_NAMES: CounterName[] = [...UNBOUND_COUNTER_NAMES, 'blocked']

function emptyCounters(): Counters {
  return { queries: 0, cacheHits: 0, cacheMisses: 0, stale: 0, prefetches: 0, recursions: 0, nxdomain: 0, servfail: 0, secure: 0, bogus: 0, blocked: 0 }
}

export const MINUTE = 60
export const HOUR = 3600
const MINUTES_KEPT_SECONDS = 24 * HOUR
const HOURS_KEPT_SECONDS = 30 * 24 * HOUR
/** A longer gap between two samples (app or resolver down) is left empty instead of drawn as one spike. */
const MAX_SAMPLE_GAP_SECONDS = 3 * MINUTE

/** Cumulative values read from Unbound at one moment. */
export interface Sample {
  /** Unix time of the sample, in seconds. */
  at: number
  uptimeSeconds: number
  counters: Counters
  /** Total recursion time since start, in milliseconds. */
  recursionMs: number
  histogram: HistogramBucket[]
}

export interface HistoryPoint extends Counters {
  /** Start of the period, Unix seconds. */
  t: number
  /** Total recursion time in the period, in milliseconds. */
  recursionMs: number
  medianMs: number | null
  p95Ms: number | null
}

/** A period still being filled: keeps its histogram so its percentiles stay exact. */
interface OpenPeriod extends Counters {
  t: number
  recursionMs: number
  histogram: HistogramBucket[]
}

export interface HistoryState {
  version: 1
  minutes: HistoryPoint[]
  hours: HistoryPoint[]
  openHour: OpenPeriod | null
  last: Sample | null
}

export type HistoryRange = '1h' | '24h' | '7d' | '30d'

export function isHistoryRange(value: unknown): value is HistoryRange {
  return value === '1h' || value === '24h' || value === '7d' || value === '30d'
}

/** Point width and source for each range: about 60 to 300 points per chart. */
const RANGES: Record<HistoryRange, { seconds: number, step: number, source: 'minutes' | 'hours' }> = {
  '1h': { seconds: HOUR, step: MINUTE, source: 'minutes' },
  '24h': { seconds: 24 * HOUR, step: 5 * MINUTE, source: 'minutes' },
  '7d': { seconds: 7 * 24 * HOUR, step: HOUR, source: 'hours' },
  '30d': { seconds: 30 * 24 * HOUR, step: 4 * HOUR, source: 'hours' },
}

/** `blocked` is the app's own total of blocked answers since it started. */
export function sampleFromStats(stats: UnboundStats, at: number, blocked = 0): Sample {
  const counters = emptyCounters()
  for (const name of UNBOUND_COUNTER_NAMES) counters[name] = stats[COUNTER_KEYS[name]] ?? 0
  counters.blocked = blocked
  const average = stats['total.recursion.time.avg'] ?? 0
  return {
    at,
    uptimeSeconds: stats['time.up'] ?? 0,
    counters,
    recursionMs: average * counters.recursions * 1000,
    histogram: histogramBuckets(stats),
  }
}


function openPeriod(t: number): OpenPeriod {
  return { t, ...emptyCounters(), recursionMs: 0, histogram: [] }
}

function addHistogram(into: HistogramBucket[], add: readonly HistogramBucket[]): void {
  for (const bucket of add) {
    const existing = into.find(b => b.upperSeconds === bucket.upperSeconds)
    if (existing) existing.count += bucket.count
    else into.push({ ...bucket })
  }
  into.sort((a, b) => a.upperSeconds - b.upperSeconds)
}

function addInto(period: OpenPeriod, delta: OpenPeriod): void {
  for (const name of COUNTER_NAMES) period[name] += delta[name]
  period.recursionMs += delta.recursionMs
  addHistogram(period.histogram, delta.histogram)
}

function close(period: OpenPeriod): HistoryPoint {
  const { histogram, ...rest } = period
  return { ...rest, medianMs: bucketPercentileMs(histogram, 0.5), p95Ms: bucketPercentileMs(histogram, 0.95) }
}

/**
 * Difference between two samples. After a restart (uptime or a counter went
 * down), the new sample already counts everything since the restart. The app's
 * `blocked` counter restarts with the app, so it is judged on its own.
 */
export function deltaBetween(previous: Sample, current: Sample, t: number): OpenPeriod {
  const restarted = current.uptimeSeconds < previous.uptimeSeconds
    || UNBOUND_COUNTER_NAMES.some(name => current.counters[name] < previous.counters[name])
  const delta = openPeriod(t)
  for (const name of UNBOUND_COUNTER_NAMES) delta[name] = restarted ? current.counters[name] : current.counters[name] - previous.counters[name]
  const blockedBefore = previous.counters.blocked ?? 0
  delta.blocked = current.counters.blocked < blockedBefore ? current.counters.blocked : current.counters.blocked - blockedBefore
  delta.recursionMs = Math.max(0, restarted ? current.recursionMs : current.recursionMs - previous.recursionMs)
  delta.histogram = current.histogram.map((bucket) => {
    const before = restarted ? 0 : previous.histogram.find(b => b.upperSeconds === bucket.upperSeconds)?.count ?? 0
    return { upperSeconds: bucket.upperSeconds, count: Math.max(0, bucket.count - before) }
  })
  return delta
}

/** Sums points into periods of `step` seconds. Percentiles of merged points are approximations. */
export function regroup(points: readonly HistoryPoint[], step: number): HistoryPoint[] {
  const groups = new Map<number, HistoryPoint[]>()
  for (const point of points) {
    const t = Math.floor(point.t / step) * step
    const group = groups.get(t)
    if (group) group.push(point)
    else groups.set(t, [point])
  }
  return [...groups].sort(([a], [b]) => a - b).map(([t, group]) => {
    if (group.length === 1) return { ...group[0]!, t }
    const merged: HistoryPoint = { t, ...emptyCounters(), recursionMs: 0, medianMs: null, p95Ms: null }
    for (const point of group) {
      for (const name of COUNTER_NAMES) merged[name] += point[name]
      merged.recursionMs += point.recursionMs
    }
    // No histogram per point: the median is weighted by recursions, the 95th percentile is the highest one.
    const timed = group.filter(point => point.medianMs !== null && point.recursions > 0)
    const weight = timed.reduce((sum, point) => sum + point.recursions, 0)
    merged.medianMs = weight > 0 ? Math.round(timed.reduce((sum, point) => sum + point.medianMs! * point.recursions, 0) / weight) : null
    const highs = group.map(point => point.p95Ms).filter((value): value is number => value !== null)
    merged.p95Ms = highs.length > 0 ? Math.max(...highs) : null
    return merged
  })
}

export class History {
  private state: HistoryState

  constructor(state?: HistoryState | null) {
    this.state = state?.version === 1 ? state : { version: 1, minutes: [], hours: [], openHour: null, last: null }
    // History saved before the blocked counter existed: count 0 for those periods.
    for (const counters of [...this.state.minutes, ...this.state.hours, this.state.openHour, this.state.last?.counters]) {
      if (counters) counters.blocked ??= 0
    }
  }

  toJSON(): HistoryState {
    return this.state
  }

  /** Adds one sample. The first one, or one after a long gap, only sets the baseline. */
  record(sample: Sample): void {
    const previous = this.state.last
    this.state.last = sample
    if (!previous || sample.at <= previous.at || sample.at - previous.at > MAX_SAMPLE_GAP_SECONDS) return

    const minute = Math.floor(sample.at / MINUTE) * MINUTE
    const delta = deltaBetween(previous, sample, minute)

    const minutes = this.state.minutes
    const lastMinute = minutes.at(-1)
    if (lastMinute?.t === minute) {
      // Two samples in the same minute (timer drift): merge them.
      for (const name of COUNTER_NAMES) lastMinute[name] += delta[name]
      lastMinute.recursionMs += delta.recursionMs
    }
    else {
      minutes.push(close(delta))
    }

    const hour = Math.floor(sample.at / HOUR) * HOUR
    if (this.state.openHour && this.state.openHour.t !== hour) {
      this.state.hours.push(close(this.state.openHour))
      this.state.openHour = null
    }
    this.state.openHour ??= openPeriod(hour)
    addInto(this.state.openHour, delta)

    this.state.minutes = minutes.filter(point => point.t > sample.at - MINUTES_KEPT_SECONDS)
    this.state.hours = this.state.hours.filter(point => point.t > sample.at - HOURS_KEPT_SECONDS)
  }

  /** Points of one range, oldest first. Periods without data are absent. */
  points(range: HistoryRange, now: number): { step: number, from: number, points: HistoryPoint[] } {
    const { seconds, step, source } = RANGES[range]
    const from = Math.floor((now - seconds) / step) * step + step
    const all = source === 'minutes'
      ? this.state.minutes
      : [...this.state.hours, ...(this.state.openHour ? [close(this.state.openHour)] : [])]
    const inRange = all.filter(point => point.t >= from)
    return { step, from, points: step === (source === 'minutes' ? MINUTE : HOUR) ? inRange : regroup(inRange, step) }
  }
}
