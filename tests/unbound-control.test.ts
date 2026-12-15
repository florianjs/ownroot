import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UnboundControlError, control, parseStats, recursionPercentileMs, summarize, timeoutFor } from '../server/lib/unbound-control'

describe('parseStats', () => {
  it('reads key=value lines and ignores the rest', () => {
    expect(parseStats('total.num.queries=42\ntime.up=12.5\nnot a stat\nbroken=abc\n')).toEqual({
      'total.num.queries': 42,
      'time.up': 12.5,
    })
  })
})

describe('summarize', () => {
  it('computes the cache hit ratio and converts seconds to milliseconds', () => {
    const summary = summarize({
      'time.up': 3600.9,
      'total.num.queries': 100,
      'total.num.cachehits': 75,
      'total.num.cachemiss': 25,
      'total.recursion.time.avg': 0.0421,
      'num.answer.bogus': 2,
    })
    expect(summary.uptimeSeconds).toBe(3600)
    expect(summary.cacheHitRatio).toBe(0.75)
    expect(summary.averageRecursionMs).toBe(42)
    expect(summary.dnssecBogus).toBe(2)
    expect(summary.servfail).toBe(0)
  })

  it('has no ratio before the first query', () => {
    expect(summarize({}).cacheHitRatio).toBeNull()
  })

  it('reports stale answers, prefetches and recursion times', () => {
    const summary = summarize({
      'total.num.expired': 7,
      'total.num.prefetch': 3,
      'total.recursion.time.median': 0.0306,
      'histogram.000000.016384.to.000000.032768': 9,
      'histogram.000000.131072.to.000000.262144': 1,
    })
    expect(summary.staleAnswers).toBe(7)
    expect(summary.prefetches).toBe(3)
    expect(summary.medianRecursionMs).toBe(31)
    expect(summary.p95RecursionMs).toBe(262)
  })
})

describe('recursionPercentileMs', () => {
  const histogram = {
    'histogram.000000.000000.to.000000.000001': 0,
    'histogram.000000.032768.to.000000.065536': 50,
    'histogram.000000.065536.to.000000.131072': 45,
    'histogram.000001.000000.to.000002.000000': 5,
    'total.num.queries': 1000,
  }

  it('returns the upper bound of the bucket holding the percentile', () => {
    expect(recursionPercentileMs(histogram, 0.5)).toBe(66)
    expect(recursionPercentileMs(histogram, 0.95)).toBe(131)
    expect(recursionPercentileMs(histogram, 0.99)).toBe(2000)
  })

  it('does not depend on key order', () => {
    const reversed = Object.fromEntries(Object.entries(histogram).reverse())
    expect(recursionPercentileMs(reversed, 0.95)).toBe(131)
  })

  it('is null before the first recursion', () => {
    expect(recursionPercentileMs({ 'histogram.000000.000000.to.000000.000001': 0 }, 0.95)).toBeNull()
    expect(recursionPercentileMs({}, 0.95)).toBeNull()
  })
})

describe('timeoutFor', () => {
  it('gives bulk and listing commands more time', () => {
    expect(timeoutFor('status')).toBe(5000)
    expect(timeoutFor('local_zones', new Array(50_000).fill('a.test. always_nxdomain'))).toBe(10_000)
    expect(timeoutFor('list_local_zones')).toBe(60_000)
  })
})

describe('control', () => {
  let directory: string
  let socketPath: string
  let server: Server
  let received: string
  let reply: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'ownroot-'))
    socketPath = join(directory, 'control.sock')
    received = ''
    reply = 'ok\n'
    // Fake Unbound: answer once the command line (and bulk terminator) arrived.
    server = createServer((socket) => {
      socket.on('data', (chunk) => {
        received += chunk.toString()
        const bulk = /^UBCT1 local_(zones|datas)\n/.test(received)
        if (bulk ? received.endsWith('\x04\n') : received.endsWith('\n')) socket.end(reply)
      })
    })
    await new Promise<void>(resolve => server.listen(socketPath, resolve))
  })

  afterEach(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(directory, { recursive: true })
  })

  it('sends the protocol header and returns the reply', async () => {
    await expect(control('local_zone ads.example. always_nxdomain', { socketPath })).resolves.toBe('ok\n')
    expect(received).toBe('UBCT1 local_zone ads.example. always_nxdomain\n')
  })

  it('streams bulk input and terminates it', async () => {
    await control('local_zones', { socketPath, input: ['a.test. always_nxdomain', 'b.test. always_nxdomain'] })
    expect(received).toBe('UBCT1 local_zones\na.test. always_nxdomain\nb.test. always_nxdomain\n\x04\n')
  })

  it('throws when Unbound reports an error', async () => {
    reply = 'error not a zone type. nope\n'
    await expect(control('local_zone x. nope', { socketPath })).rejects.toThrow(UnboundControlError)
  })

  it('refuses multi-line commands and input', async () => {
    expect(() => control('flush_zone .\nstop', { socketPath })).toThrow(UnboundControlError)
    expect(() => control('local_zones', { socketPath, input: ['a.\nstop'] })).toThrow(UnboundControlError)
    expect(received).toBe('')
  })

  it('rejects when the socket does not exist', async () => {
    await expect(control('status', { socketPath: join(directory, 'missing.sock') })).rejects.toThrow(UnboundControlError)
  })
})
