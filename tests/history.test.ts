import { describe, expect, it } from 'vitest'
import { History, deltaBetween, isHistoryRange, regroup, sampleFromStats, type HistoryPoint, type HistoryState, type Sample } from '../server/lib/history'

const T0 = 1_797_336_000 // 2026-12-15 10:00:00 UTC, start of an hour

/** A sample with the given counters; histogram buckets 16-32 ms and 128-256 ms. */
function sample(at: number, values: { up: number, queries: number, hits?: number, recursions?: number, fast?: number, slow?: number, avg?: number }): Sample {
  return sampleFromStats({
    'time.up': values.up,
    'total.num.queries': values.queries,
    'total.num.cachehits': values.hits ?? 0,
    'total.num.cachemiss': values.queries - (values.hits ?? 0),
    'total.num.recursivereplies': values.recursions ?? 0,
    'total.recursion.time.avg': values.avg ?? 0,
    'histogram.000000.016384.to.000000.032768': values.fast ?? 0,
    'histogram.000000.131072.to.000000.262144': values.slow ?? 0,
  }, at)
}

describe('sampleFromStats', () => {
  it('reads counters and turns the average recursion time into a total', () => {
    const s = sample(T0, { up: 100, queries: 50, hits: 40, recursions: 10, avg: 0.05 })
    expect(s.counters).toMatchObject({ queries: 50, cacheHits: 40, cacheMisses: 10, recursions: 10, nxdomain: 0 })
    expect(s.recursionMs).toBeCloseTo(500)
    expect(s.histogram).toHaveLength(2)
  })
})

describe('deltaBetween', () => {
  it('subtracts the previous sample', () => {
    const delta = deltaBetween(sample(T0, { up: 100, queries: 50, fast: 3 }), sample(T0 + 60, { up: 160, queries: 80, fast: 5 }), T0)
    expect(delta.queries).toBe(30)
    expect(delta.histogram.find(b => b.count > 0)?.count).toBe(2)
  })

  it('counts from zero after a resolver restart', () => {
    const delta = deltaBetween(sample(T0, { up: 5000, queries: 900 }), sample(T0 + 60, { up: 30, queries: 12 }), T0)
    expect(delta.queries).toBe(12)
  })
})

describe('blocked answers', () => {
  it('takes the app counter as is and subtracts the previous sample', () => {
    const before = sampleFromStats({ 'time.up': 100, 'total.num.queries': 10 }, T0, 4)
    const after = sampleFromStats({ 'time.up': 160, 'total.num.queries': 30 }, T0 + 60, 9)
    expect(before.counters.blocked).toBe(4)
    expect(deltaBetween(before, after, T0).blocked).toBe(5)
  })

  it('restarts with the app without resetting Unbound counters', () => {
    const before = sampleFromStats({ 'time.up': 100, 'total.num.queries': 10 }, T0, 40)
    const after = sampleFromStats({ 'time.up': 160, 'total.num.queries': 30 }, T0 + 60, 3)
    const delta = deltaBetween(before, after, T0)
    expect(delta.blocked).toBe(3)
    expect(delta.queries).toBe(20)
  })

  it('reads history saved before the counter existed as zero', () => {
    const history = new History()
    history.record(sample(T0, { up: 100, queries: 0 }))
    history.record(sample(T0 + 60, { up: 160, queries: 20 }))
    const saved = JSON.parse(JSON.stringify(history)) as HistoryState
    for (const point of saved.minutes) delete (point as Partial<HistoryPoint>).blocked
    delete (saved.last!.counters as Partial<Sample['counters']>).blocked
    delete (saved.openHour as Partial<HistoryPoint> | null)?.blocked

    const loaded = new History(saved)
    loaded.record(sampleFromStats({ 'time.up': 220, 'total.num.queries': 30 }, T0 + 120, 2))
    expect(loaded.points('1h', T0 + 180).points.map(p => p.blocked)).toEqual([0, 2])
    expect(loaded.points('7d', T0 + 180).points.map(p => p.blocked)).toEqual([2])
  })
})

describe('History', () => {
  it('needs a baseline, then adds one point a minute with exact percentiles', () => {
    const history = new History()
    history.record(sample(T0, { up: 100, queries: 0 }))
    expect(history.points('1h', T0 + 60).points).toEqual([])

    history.record(sample(T0 + 60, { up: 160, queries: 20, hits: 15, recursions: 5, fast: 4, slow: 1, avg: 0.04 }))
    const [point] = history.points('1h', T0 + 120).points
    expect(point).toMatchObject({ t: T0 + 60, queries: 20, cacheHits: 15, cacheMisses: 5, recursions: 5, medianMs: 33, p95Ms: 262 })
    expect(point!.recursionMs).toBeCloseTo(200)
  })

  it('leaves a gap instead of a spike after a long pause', () => {
    const history = new History()
    history.record(sample(T0, { up: 100, queries: 0 }))
    history.record(sample(T0 + 3600, { up: 3700, queries: 5000 }))
    expect(history.points('24h', T0 + 3660).points).toEqual([])
    history.record(sample(T0 + 3660, { up: 3760, queries: 5010 }))
    expect(history.points('24h', T0 + 3720).points.map(p => p.queries)).toEqual([10])
  })

  it('closes hours and keeps the open one visible', () => {
    const history = new History()
    let queries = 0
    for (let minute = 0; minute <= 90; minute++) {
      history.record(sample(T0 + minute * 60, { up: 100 + minute * 60, queries, recursions: queries, fast: queries }))
      queries += 10
    }
    const { points, step } = history.points('7d', T0 + 91 * 60)
    expect(step).toBe(3600)
    expect(points.map(p => [p.t, p.queries])).toEqual([[T0, 590], [T0 + 3600, 310]])
    expect(points[0]!.medianMs).toBe(33)
  })

  it('groups minutes into 5-minute points for 24 hours', () => {
    const history = new History()
    for (let minute = 0; minute <= 10; minute++) history.record(sample(T0 + minute * 60, { up: 100 + minute * 60, queries: minute * 2 }))
    const { points, step } = history.points('24h', T0 + 11 * 60)
    expect(step).toBe(300)
    expect(points.map(p => [p.t, p.queries])).toEqual([[T0, 8], [T0 + 300, 10], [T0 + 600, 2]])
  })

  it('drops minutes older than 24 hours', () => {
    const history = new History()
    for (let minute = 0; minute <= 25 * 60; minute += 2) history.record(sample(T0 + minute * 60, { up: 100 + minute * 60, queries: minute }))
    const oldest = history.toJSON().minutes[0]!.t
    expect(T0 + 25 * 3600 - oldest).toBeLessThanOrEqual(24 * 3600)
  })

  it('survives a JSON round trip and ignores an unknown format', () => {
    const history = new History()
    history.record(sample(T0, { up: 100, queries: 0 }))
    history.record(sample(T0 + 60, { up: 160, queries: 7 }))
    const restored = new History(JSON.parse(JSON.stringify(history)))
    expect(restored.points('1h', T0 + 120).points.map(p => p.queries)).toEqual([7])
    expect(new History(JSON.parse('{"version":9}')).points('1h', T0).points).toEqual([])
  })
})

describe('regroup', () => {
  const point = (t: number, recursions: number, medianMs: number | null, p95Ms: number | null): HistoryPoint => ({
    t, queries: recursions, cacheHits: 0, cacheMisses: recursions, stale: 0, prefetches: 0, recursions,
    nxdomain: 0, servfail: 0, secure: 0, bogus: 0, recursionMs: recursions * 10, medianMs, p95Ms,
  })

  it('sums counters, weights the median and keeps the highest 95th percentile', () => {
    const [merged] = regroup([point(T0, 1, 10, 40), point(T0 + 60, 3, 30, 200), point(T0 + 120, 0, null, null)], 300)
    expect(merged).toMatchObject({ t: T0, recursions: 4, recursionMs: 40, medianMs: 25, p95Ms: 200 })
  })
})

describe('isHistoryRange', () => {
  it('accepts the four ranges only', () => {
    expect(['1h', '24h', '7d', '30d'].every(isHistoryRange)).toBe(true)
    expect(isHistoryRange('1y')).toBe(false)
    expect(isHistoryRange(undefined)).toBe(false)
  })
})
