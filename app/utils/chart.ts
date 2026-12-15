/** Pure helpers for the in-house SVG charts (no chart library: invariant 4). */

/** Rounded upper bound and evenly spaced ticks from 0, about `count` of them. */
export function niceTicks(max: number, count = 4): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0, 1]
  const raw = max / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(f => f * magnitude).find(s => s >= raw) ?? 10 * magnitude
  const ticks: number[] = []
  for (let value = 0; value < max + step / 2 && ticks.length <= count + 1; value += step) ticks.push(Number(value.toPrecision(12)))
  if (ticks.at(-1)! < max) ticks.push(Number((ticks.at(-1)! + step).toPrecision(12)))
  return ticks
}

/**
 * Indexes of consecutive points, split where a period is missing (app or
 * resolver down), so lines show a gap instead of bridging it.
 */
export function segments(times: readonly number[], step: number): number[][] {
  const result: number[][] = []
  times.forEach((t, index) => {
    const current = result.at(-1)
    const previous = index > 0 ? times[index - 1]! : null
    if (current && previous !== null && t - previous <= step * 1.5) current.push(index)
    else result.push([index])
  })
  return result
}

/** Time labels for the x axis: aligned to round hours or days, about `count` of them. */
export function timeTicks(from: number, to: number, count = 5): number[] {
  const span = to - from
  const steps = [900, 1800, 3600, 3 * 3600, 6 * 3600, 12 * 3600, 86400, 2 * 86400, 7 * 86400]
  const step = steps.find(s => span / s <= count) ?? steps.at(-1)!
  const ticks: number[] = []
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) ticks.push(t)
  return ticks
}

/** "14:05" within a day, "Dec 15" beyond. Shown in the viewer's time zone. */
export function formatTick(t: number, span: number): string {
  const date = new Date(t * 1000)
  return span <= 2 * 86400
    ? date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en', { month: 'short', day: 'numeric' })
}

/** "Dec 15, 14:05" for tooltips and tables. */
export function formatMoment(t: number): string {
  return new Date(t * 1000).toLocaleString('en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Compact counts for axes: 950, 1.2k, 3.4M. */
export function formatCompact(value: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}
