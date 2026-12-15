<script setup lang="ts">
export interface ChartSeries {
  key: string
  label: string
  /** Mark color only: text always uses the text inks. */
  color: string
  values: (number | null)[]
}

const props = withDefaults(defineProps<{
  /** Accessible name of the chart. */
  label: string
  /** Start of each period, Unix seconds, oldest first. */
  times: number[]
  from: number
  to: number
  /** Width of one period, in seconds. */
  step: number
  series: ChartSeries[]
  stacked?: boolean
  /** Fixed top of the scale, for percentages. */
  max?: number
  format: (value: number) => string
  axisFormat?: (value: number) => string
}>(), { stacked: false, max: undefined, axisFormat: undefined })

const HEIGHT = 210
const PAD = { top: 10, right: 14, bottom: 28, left: 52 }

const root = ref<HTMLElement | null>(null)
const width = ref(640)
let observer: ResizeObserver | null = null
onMounted(() => {
  if (!root.value) return
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = Math.max(280, Math.round(entry.contentRect.width))
  })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

const innerWidth = computed(() => width.value - PAD.left - PAD.right)
const innerHeight = HEIGHT - PAD.top - PAD.bottom

/** Top edge of each series: its value, plus the ones below it when stacked. */
const tops = computed(() => {
  const running = props.times.map(() => 0)
  return props.series.map(s => s.values.map((value, i) => {
    if (value === null) return null
    if (!props.stacked) return value
    running[i]! += value
    return running[i]!
  }))
})

const ticks = computed(() => {
  const highest = Math.max(0, ...tops.value.flat().filter((v): v is number => v !== null))
  return niceTicks(props.max ?? highest)
})
const scaleTop = computed(() => ticks.value.at(-1) ?? 1)

const x = (t: number): number => PAD.left + ((t + props.step / 2 - props.from) / (props.to - props.from)) * innerWidth.value
const y = (value: number): number => PAD.top + innerHeight - (value / scaleTop.value) * innerHeight

/** Runs of consecutive periods that all have a value for this series. */
function runs(values: (number | null)[]): number[][] {
  return segments(props.times, props.step).flatMap((segment) => {
    const result: number[][] = [[]]
    for (const index of segment) {
      if (values[index] === null) result.push([])
      else result.at(-1)!.push(index)
    }
    return result.filter(run => run.length > 0)
  })
}

const shapes = computed(() => props.series.map((s, seriesIndex) => {
  const top = tops.value[seriesIndex]!
  const below = seriesIndex > 0 && props.stacked ? tops.value[seriesIndex - 1]! : null
  return runs(top).map((run) => {
    const line = run.map((i, n) => `${n === 0 ? 'M' : 'L'}${x(props.times[i]!).toFixed(1)},${y(top[i]!).toFixed(1)}`).join('')
    let area = ''
    if (props.stacked) {
      const base = [...run].reverse().map(i => `L${x(props.times[i]!).toFixed(1)},${y(below?.[i] ?? 0).toFixed(1)}`).join('')
      area = `${line}${base}Z`
    }
    return { line, area, single: run.length === 1 ? run[0]! : null }
  })
}))

const xTicks = computed(() => timeTicks(props.from, props.to))
const span = computed(() => props.to - props.from)

const hovered = ref<number | null>(null)

function pick(event: PointerEvent) {
  if (!props.times.length) return
  const svg = event.currentTarget as SVGElement
  const box = svg.getBoundingClientRect()
  const px = ((event.clientX - box.left) / box.width) * width.value
  let best = 0
  for (let i = 1; i < props.times.length; i++) {
    if (Math.abs(x(props.times[i]!) - px) < Math.abs(x(props.times[best]!) - px)) best = i
  }
  hovered.value = best
}

function move(event: KeyboardEvent) {
  if (!props.times.length) return
  const last = props.times.length - 1
  if (event.key === 'ArrowLeft') hovered.value = Math.max(0, (hovered.value ?? last + 1) - 1)
  else if (event.key === 'ArrowRight') hovered.value = Math.min(last, (hovered.value ?? -1) + 1)
  else if (event.key === 'Escape') hovered.value = null
  else return
  event.preventDefault()
}

const tooltip = computed(() => {
  const i = hovered.value
  if (i === null || i >= props.times.length) return null
  const left = x(props.times[i]!)
  return {
    left,
    alignRight: left > width.value * 0.6,
    time: formatMoment(props.times[i]!),
    rows: props.series.map((s, seriesIndex) => ({
      key: s.key,
      label: s.label,
      color: s.color,
      value: s.values[i] === null ? 'No data' : props.format(s.values[i]!),
      y: tops.value[seriesIndex]![i] ?? null,
    })),
  }
})
</script>

<template>
  <figure class="m-0">
    <ul v-if="series.length > 1" class="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate">
      <li v-for="s in series" :key="s.key" class="flex items-center gap-2">
        <span class="h-[3px] w-4 rounded-full" :style="{ background: s.color }" aria-hidden="true" />
        {{ s.label }}
      </li>
    </ul>

    <div ref="root" class="relative">
      <svg
        :viewBox="`0 0 ${width} ${HEIGHT}`"
        :height="HEIGHT"
        class="block w-full touch-pan-y select-none focus-visible:rounded-lg"
        role="img"
        :aria-label="label + '. Use the arrow keys to read values.'"
        tabindex="0"
        @pointermove="pick"
        @pointerdown="pick"
        @pointerleave="hovered = null"
        @keydown="move"
        @blur="hovered = null"
      >
        <g class="text-[11px]" fill="var(--color-slate)">
          <g v-for="tick in ticks" :key="'y' + tick">
            <line :x1="PAD.left" :x2="width - PAD.right" :y1="y(tick)" :y2="y(tick)" :stroke="tick === 0 ? '#c9d2e1' : '#edf1f7'" stroke-width="1" />
            <text :x="PAD.left - 8" :y="y(tick)" text-anchor="end" dominant-baseline="middle" class="tabular-nums">
              {{ (axisFormat ?? format)(tick) }}
            </text>
          </g>
          <text v-for="t in xTicks" :key="'x' + t" :x="PAD.left + ((t - from) / (to - from)) * innerWidth" :y="HEIGHT - 8" text-anchor="middle" class="tabular-nums">
            {{ formatTick(t, span) }}
          </text>
        </g>

        <g v-for="(seriesShapes, seriesIndex) in shapes" :key="series[seriesIndex]!.key">
          <template v-for="(shape, n) in seriesShapes" :key="n">
            <path v-if="stacked" :d="shape.area" :fill="series[seriesIndex]!.color" fill-opacity="0.82" />
            <path :d="shape.line" fill="none" :stroke="stacked ? '#ffffff' : series[seriesIndex]!.color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
            <circle v-if="shape.single !== null" :cx="x(times[shape.single]!)" :cy="y(tops[seriesIndex]![shape.single]!)" r="4" :fill="series[seriesIndex]!.color" stroke="#ffffff" stroke-width="2" />
          </template>
        </g>

        <g v-if="tooltip" pointer-events="none">
          <line :x1="tooltip.left" :x2="tooltip.left" :y1="PAD.top" :y2="PAD.top + innerHeight" stroke="#8a97ad" stroke-width="1" />
          <template v-for="row in tooltip.rows" :key="row.key">
            <circle v-if="row.y !== null" :cx="tooltip.left" :cy="y(row.y)" r="4.5" :fill="row.color" stroke="#ffffff" stroke-width="2" />
          </template>
        </g>
      </svg>

      <div
        v-if="tooltip"
        class="pointer-events-none absolute top-2 z-10 min-w-40 rounded-xl border border-line bg-white px-3 py-2.5 text-sm shadow-lg"
        :style="tooltip.alignRight ? { right: `${width - tooltip.left + 12}px` } : { left: `${tooltip.left + 12}px` }"
        aria-hidden="true"
      >
        <p class="mb-1.5 text-xs font-semibold text-slate">
          {{ tooltip.time }}
        </p>
        <p v-for="row in tooltip.rows" :key="row.key" class="flex items-center justify-between gap-4">
          <span class="flex items-center gap-2 text-slate">
            <span class="size-2.5 rounded-full" :style="{ background: row.color }" />{{ row.label }}
          </span>
          <strong class="font-semibold text-ink tabular-nums">{{ row.value }}</strong>
        </p>
      </div>

      <p v-if="!times.length" class="absolute inset-0 flex items-center justify-center pb-6 text-sm text-slate">
        No data for this period yet.
      </p>
    </div>

    <details v-if="times.length" class="mt-2">
      <summary class="disclosure inline-flex py-2 text-sm text-slate hover:text-cobalt">
        See the numbers <AppIcon name="chevron" />
      </summary>
      <div class="mt-2 max-h-72 overflow-auto rounded-xl border border-line">
        <table class="w-full text-left text-sm tabular-nums">
          <caption class="sr-only">
            {{ label }}
          </caption>
          <thead class="sticky top-0 bg-paper text-slate">
            <tr>
              <th scope="col" class="px-3 py-2 font-semibold">
                Period start
              </th>
              <th v-for="s in series" :key="s.key" scope="col" class="px-3 py-2 text-right font-semibold">
                {{ s.label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(t, i) in [...times].reverse()" :key="t" class="border-t border-line">
              <td class="px-3 py-1.5 text-slate">
                {{ formatMoment(t) }}
              </td>
              <td v-for="s in series" :key="s.key" class="px-3 py-1.5 text-right">
                {{ s.values[times.length - 1 - i] === null ? '·' : format(s.values[times.length - 1 - i]!) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </figure>
</template>
