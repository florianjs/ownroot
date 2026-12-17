<script setup lang="ts">
import type { StatsHistory, StatsPoint, StatsRange } from '#shared/types/api'
import type { ChartSeries } from '~/components/TimeChart.vue'

const api = useApi()
const ranges: { value: StatsRange, label: string }[] = [
  { value: '1h', label: '1 hour' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
]
const range = ref<StatsRange>('24h')
const history = ref<StatsHistory | null>(null)
const loadError = ref('')
const REFRESH_MS = 60_000

/** Mark colors: brand cobalt, then the reference palette (validated together for color vision deficiencies). */
const COLORS = { first: '#2855e5', second: '#f47230', third: '#00b894' }

async function load() {
  loadError.value = ''
  try {
    history.value = await api<StatsHistory>(`/api/stats/history?range=${range.value}`)
  }
  catch (failure) {
    loadError.value = errorMessage(failure)
  }
}

watch(range, () => void load())
let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  void load()
  timer = setInterval(() => void load(), REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const points = computed(() => history.value?.points ?? [])
const times = computed(() => points.value.map(p => p.t))
/** Counts are per period; charts show them per minute so ranges compare. */
const perMinute = (value: number): number => value / ((history.value?.step ?? 60) / 60)
const series = (pick: (p: StatsPoint) => number | null): (number | null)[] => points.value.map(pick)

const totals = computed(() => {
  const sum = (key: 'queries' | 'cacheHits' | 'stale' | 'servfail' | 'recursions' | 'recursionMs' | 'blocked'): number => points.value.reduce((total, p) => total + p[key], 0)
  const queries = sum('queries')
  const recursions = sum('recursions')
  return {
    queries,
    cacheRatio: queries > 0 ? sum('cacheHits') / queries : null,
    averageMs: recursions > 0 ? Math.round(sum('recursionMs') / recursions) : null,
    stale: sum('stale'),
    servfail: sum('servfail'),
    blocked: sum('blocked'),
  }
})

const traffic = computed<ChartSeries[]>(() => [
  { key: 'cache', label: 'From cache or rules', color: COLORS.first, values: series(p => perMinute(p.cacheHits)) },
  { key: 'lookup', label: 'Looked up', color: COLORS.second, values: series(p => perMinute(p.cacheMisses)) },
])
const cacheRate = computed<ChartSeries[]>(() => [
  { key: 'rate', label: 'From cache or rules', color: COLORS.first, values: series(p => p.queries > 0 ? (p.cacheHits / p.queries) * 100 : null) },
])
const lookupTime = computed<ChartSeries[]>(() => [
  { key: 'median', label: 'Median', color: COLORS.first, values: series(p => p.medianMs) },
  { key: 'p95', label: '95% under', color: COLORS.second, values: series(p => p.p95Ms) },
])
const blocked = computed<ChartSeries[]>(() => [
  { key: 'blocked', label: 'Blocked', color: COLORS.first, values: series(p => perMinute(p.blocked)) },
])
const problems = computed<ChartSeries[]>(() => [
  { key: 'nxdomain', label: 'Name not found or blocked', color: COLORS.first, values: series(p => perMinute(p.nxdomain)) },
  { key: 'servfail', label: 'Failed lookups', color: COLORS.second, values: series(p => perMinute(p.servfail)) },
  { key: 'bogus', label: 'Rejected by DNSSEC', color: COLORS.third, values: series(p => perMinute(p.bogus)) },
])

const rate = (value: number): string => value >= 10 ? formatCount(Math.round(value)) : value.toFixed(1)
const percent = (value: number): string => `${Math.round(value)}%`
const ms = (value: number): string => `${formatCount(value)} ms`
</script>

<template>
  <div class="space-y-5">
    <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Stats</h1>
        <p class="description">
          How your resolver has been doing. Only totals per minute are kept, never the names your devices look up.
        </p>
      </div>
      <div role="radiogroup" aria-label="Period" class="flex rounded-xl border border-line bg-white p-1 shadow-xs">
        <button
          v-for="option in ranges"
          :key="option.value"
          type="button"
          role="radio"
          :aria-checked="range === option.value"
          class="min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors"
          :class="range === option.value ? 'bg-[#ecf1ff] text-cobalt' : 'text-slate hover:text-ink'"
          @click="range = option.value"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <LoadState v-if="!history" :error="loadError" @retry="load" />

    <template v-else>
      <p v-if="loadError" role="alert" class="feedback">
        Could not refresh: {{ loadError }}
      </p>

      <dl class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="sheet panel">
          <dt class="text-sm text-slate">
            Queries
          </dt>
          <dd class="mt-1 font-display text-3xl font-semibold tracking-tight tabular-nums">
            {{ formatCount(totals.queries) }}
          </dd>
        </div>
        <div class="sheet panel">
          <dt class="text-sm text-slate">
            From cache or rules
          </dt>
          <dd class="mt-1 font-display text-3xl font-semibold tracking-tight tabular-nums">
            {{ totals.cacheRatio === null ? '–' : formatPercent(totals.cacheRatio) }}
          </dd>
        </div>
        <div class="sheet panel">
          <dt class="text-sm text-slate">
            Average lookup
          </dt>
          <dd class="mt-1 font-display text-3xl font-semibold tracking-tight tabular-nums">
            {{ totals.averageMs === null ? '–' : ms(totals.averageMs) }}
          </dd>
        </div>
        <div class="sheet panel">
          <dt class="text-sm text-slate">
            Failed lookups
          </dt>
          <dd class="mt-1 font-display text-3xl font-semibold tracking-tight tabular-nums">
            {{ formatCount(totals.servfail) }}
          </dd>
        </div>
      </dl>

      <p v-if="!points.length" class="sheet panel text-sm text-slate">
        No history yet. The first point appears about a minute after the resolver starts answering, then one every minute.
      </p>

      <section class="sheet panel" aria-labelledby="traffic-title">
        <h2 id="traffic-title" class="section-title">
          <AppIcon name="activity" /> Queries per minute
        </h2>
        <p class="description mb-5">
          Answers from the cache, or from your blocks and lists, take no time. The rest is looked up on the internet.
        </p>
        <TimeChart label="Queries per minute, from cache or rules and looked up" :times="times" :from="history.from" :to="history.now" :step="history.step" :series="traffic" stacked :format="rate" :axis-format="formatCompact" />
      </section>

      <div class="grid gap-5 lg:grid-cols-2">
        <section class="sheet panel" aria-labelledby="rate-title">
          <h2 id="rate-title" class="section-title">
            <AppIcon name="database" /> Answered from cache or rules
          </h2>
          <p class="description mb-5">
            Share of queries answered without asking the internet.
            <template v-if="totals.stale">
              {{ formatCount(totals.stale) }} came from an expired copy refreshed in the background.
            </template>
          </p>
          <TimeChart label="Share of queries answered from cache or rules, in percent" :times="times" :from="history.from" :to="history.now" :step="history.step" :series="cacheRate" :max="100" :format="percent" />
        </section>

        <section class="sheet panel" aria-labelledby="time-title">
          <h2 id="time-title" class="section-title">
            <AppIcon name="clock" /> Lookup time
          </h2>
          <p class="description mb-5">
            Time to find a name that was not in the cache. Half of the lookups are faster than the median.
          </p>
          <TimeChart label="Lookup time in milliseconds, median and 95th percentile" :times="times" :from="history.from" :to="history.now" :step="history.step" :series="lookupTime" :format="ms" :axis-format="value => formatCount(value)" />
        </section>
      </div>

      <section v-if="history.blockedCounted" class="sheet panel" aria-labelledby="blocked-title">
        <h2 id="blocked-title" class="section-title">
          <AppIcon name="shield" /> Blocked: ads, trackers and bad sites
        </h2>
        <p class="description mb-5">
          {{ formatCount(totals.blocked) }} answers stopped by your blocks and lists in this period, counted on queries over DNS over HTTPS and DNS over TLS.
        </p>
        <TimeChart label="Blocked answers per minute" :times="times" :from="history.from" :to="history.now" :step="history.step" :series="blocked" :format="rate" :axis-format="formatCompact" />
      </section>

      <section class="sheet panel" aria-labelledby="problems-title">
        <h2 id="problems-title" class="section-title">
          <AppIcon name="shield" /> Not found, failed and rejected
        </h2>
        <p class="description mb-5">
          "Not found" includes names your blocks and lists stop. A failed lookup means the site's DNS servers did not answer.
          DNSSEC rejects answers whose signature does not check out.
        </p>
        <TimeChart label="Per minute: names not found or blocked, failed lookups, answers rejected by DNSSEC" :times="times" :from="history.from" :to="history.now" :step="history.step" :series="problems" :format="rate" :axis-format="formatCompact" />
      </section>
    </template>
  </div>
</template>
