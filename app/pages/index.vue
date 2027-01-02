<script setup lang="ts">
import type { Overview } from '#shared/types/api'

const REFRESH_INTERVAL_MS = 10_000
const api = useApi()
const overview = ref<Overview | null>(null)
const loadError = ref('')
const loading = ref(false)
const confirming = ref(false)
const flushing = ref(false)
const flushError = ref('')
const flushMessage = ref('')
const domain = ref('')
const includeSubdomains = ref(false)
let feedbackTimer: ReturnType<typeof setTimeout> | undefined
const summary = computed(() => overview.value?.resolver.reachable ? overview.value.resolver.summary : null)

const answers = computed(() => {
  const s = summary.value
  if (!s) return []
  const blocked = overview.value?.blockedAnswers
  return [
    ...(blocked == null ? [] : [{ label: 'Blocked: ads, trackers and bad sites', count: blocked }]),
    { label: 'Verified by DNSSEC', count: s.dnssecSecure },
    { label: 'Rejected by DNSSEC', count: s.dnssecBogus },
    { label: 'Name not found', count: s.nxdomain },
    { label: 'Failed lookups', count: s.servfail },
  ]
})

const timings = computed(() => {
  const s = summary.value
  if (!s) return []
  return [
    { label: 'Average', value: s.averageRecursionMs },
    { label: 'Median', value: s.medianRecursionMs },
    { label: '95th percentile', value: s.p95RecursionMs },
  ]
})

async function load() {
  if (loading.value) return
  loading.value = true
  try {
    overview.value = await api<Overview>('/api/overview')
    loadError.value = ''
  }
  catch (failure) {
    loadError.value = errorMessage(failure)
  }
  finally {
    loading.value = false
  }
}

async function flushCache(scope: 'domain' | 'all') {
  if (flushing.value) return
  flushing.value = true
  flushError.value = ''
  flushMessage.value = ''
  clearTimeout(feedbackTimer)
  try {
    if (scope === 'domain') {
      const result = await api<{ domain: string, includeSubdomains: boolean }>('/api/cache/flush-domain', {
        method: 'POST',
        body: { domain: domain.value, includeSubdomains: includeSubdomains.value },
      })
      flushMessage.value = `Cache cleared for ${result.domain}${result.includeSubdomains ? ' and its subdomains' : ''}`
    }
    else {
      await api('/api/cache/flush', { method: 'POST' })
      confirming.value = false
      flushMessage.value = 'Cache emptied'
    }
    domain.value = ''
    includeSubdomains.value = false
    feedbackTimer = setTimeout(() => (flushMessage.value = ''), 4000)
    await load()
  }
  catch (failure) {
    flushError.value = errorMessage(failure)
  }
  finally {
    flushing.value = false
  }
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  timer = setInterval(() => {
    if (!document.hidden && !confirming.value) void load()
  }, REFRESH_INTERVAL_MS)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(feedbackTimer)
})
</script>

<template>
  <div class="space-y-5">
    <div class="mb-6 flex items-center justify-between gap-2">
      <h1>Overview</h1>
      <div class="flex items-center gap-4">
        <span class="hidden text-sm text-slate sm:inline">Updates every 10 seconds</span>
        <button type="button" class="button button-quiet" :disabled="loading" @click="load">
          <AppIcon name="refresh" :class="{ 'animate-spin': loading }" />
          Refresh
        </button>
      </div>
    </div>

    <LoadState v-if="loadError || !overview" :error="loadError" @retry="load" />

    <template v-else>
      <section class="sheet overflow-hidden">
        <div class="resolver panel">
          <p class="mb-3 inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-sm font-semibold shadow-xs" :class="summary ? 'text-ok' : 'text-danger'" role="status">
            <span class="size-2 rounded-full bg-current" />
            {{ summary ? 'Resolver running' : 'Resolver unreachable' }}
          </p>
          <h2 class="max-w-[65%] text-2xl wrap-anywhere sm:text-3xl">
            {{ overview.domain || (overview.mode === 'lan' ? 'Local network' : 'DNS resolver') }}
          </h2>
          <p v-if="summary" class="mt-3 flex items-center gap-2 text-sm font-medium">
            <AppIcon name="clock" class="size-4" />
            Up for {{ formatUptime(summary.uptimeSeconds) }}
          </p>
          <p v-else class="mt-2 text-[15px]">
            The dashboard can’t reach Unbound.
          </p>
        </div>

        <div class="grid divide-x divide-line text-sm sm:grid-cols-2 max-sm:divide-x-0 max-sm:divide-y">
          <NuxtLink to="/devices" class="shortcut">
            <AppIcon name="devices" />
            {{ overview.domain ? 'Devices' : 'Network setup' }}
            <span v-if="overview.domain" class="count">{{ formatCount(overview.counts.devices) }}</span>
            <AppIcon name="chevron" class="ml-auto -rotate-90 text-slate" />
          </NuxtLink>
          <NuxtLink to="/rules" class="shortcut">
            <AppIcon name="rules" />
            Rules
            <span class="count">{{ formatCount(overview.counts.blocked + overview.counts.records) }}</span>
            <AppIcon name="chevron" class="ml-auto -rotate-90 text-slate" />
          </NuxtLink>
        </div>
      </section>

      <template v-if="summary">
        <div class="grid gap-5 md:grid-cols-2">
          <section class="sheet panel">
            <h2 class="section-title">
              <AppIcon name="activity" /> DNS queries
            </h2>
            <div class="mt-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p class="font-display text-[2.5rem] leading-tight font-semibold tracking-tight tabular-nums">
                  {{ formatCount(summary.queries) }}
                </p>
                <p class="text-sm text-slate">
                  Since startup
                </p>
              </div>
              <div v-if="summary.cacheHitRatio !== null" class="ring-chart" :style="{ '--ratio': summary.cacheHitRatio }">
                <div class="flex size-full flex-col items-center justify-center rounded-full bg-white">
                  <strong class="font-display text-2xl leading-tight tracking-tight tabular-nums">{{ formatPercent(summary.cacheHitRatio) }}</strong>
                  <span class="text-xs text-slate">Cache hits</span>
                </div>
              </div>
            </div>
            <dl v-if="summary.cacheHitRatio !== null" class="mt-5 space-y-3">
              <div class="metric">
                <dt><span class="mr-2 inline-block size-2.5 rounded-full bg-cobalt" />From cache or rules</dt>
                <dd>{{ formatCount(summary.cacheHits) }}</dd>
              </div>
              <div class="metric">
                <dt><span class="mr-2 inline-block size-2.5 rounded-full bg-[#70d2c2]" />Looked up at the source</dt>
                <dd>{{ formatCount(summary.cacheMisses) }}</dd>
              </div>
            </dl>
            <p v-else class="description mt-6">
              No queries yet. <NuxtLink to="/devices" class="font-semibold text-cobalt underline underline-offset-4">Connect a device</NuxtLink> to see where answers come from.
            </p>
          </section>

          <section class="sheet panel">
            <h2 class="section-title">
              <AppIcon name="shield" /> DNS responses
            </h2>
            <dl class="mt-5 divide-y divide-line">
              <div v-for="item in answers" :key="item.label" class="metric py-3 last:pb-0">
                <dt>{{ item.label }}</dt>
                <dd>{{ formatCount(item.count) }}</dd>
              </div>
            </dl>
          </section>
        </div>

        <section class="sheet panel">
          <div class="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            <div>
              <h2 class="section-title">
                <AppIcon name="clock" /> Lookup time
              </h2>
              <p class="description">
                Time to fetch answers outside the cache.
              </p>
            </div>
            <dl class="grid grid-cols-3 gap-3 lg:w-1/2">
              <div v-for="item in timings" :key="item.label">
                <dt class="text-[13px] text-slate max-[390px]:min-h-10 sm:text-sm">
                  {{ item.label }}
                </dt>
                <dd class="mt-1 font-display text-xl font-semibold wrap-anywhere tabular-nums sm:text-2xl">
                  {{ summary.cacheMisses && item.value != null ? formatCount(item.value) + ' ms' : '—' }}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section class="sheet panel">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 class="section-title">
                <AppIcon name="database" /> Resolver cache
              </h2>
              <p class="description">
                {{ formatCount(summary.cachedMessages) }} cached answers
              </p>
            </div>
            <button type="button" class="button button-quiet" :disabled="flushing" @click="confirming = true; flushError = ''; flushMessage = ''">
              Empty entire cache
            </button>
          </div>
          <form class="mt-5" @submit.prevent="flushCache('domain')">
            <label class="field-label" for="cache-domain">Domain</label>
            <div class="flex flex-col gap-3 md:flex-row md:gap-5">
              <input
                id="cache-domain"
                v-model="domain"
                class="field font-mono"
                placeholder="example.com"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                required
                :readonly="flushing"
                :aria-invalid="!!flushError && !confirming"
                @input="flushError = ''; flushMessage = ''"
              >
              <label class="flex shrink-0 items-center gap-2 text-sm font-medium">
                <input v-model="includeSubdomains" type="checkbox" class="size-4 accent-cobalt" :disabled="flushing">
                Include subdomains
              </label>
              <button type="submit" class="button button-primary" :disabled="flushing">
                {{ flushing && !confirming ? 'Clearing…' : 'Clear domain cache' }}
              </button>
            </div>
            <p v-if="flushError && !confirming" role="alert" class="feedback">
              {{ flushError }}
            </p>
            <p v-if="flushMessage" role="status" class="mt-3 text-sm font-medium wrap-anywhere text-ok">
              {{ flushMessage }}
            </p>
          </form>
          <details class="mt-4 border-t border-line pt-3">
            <summary class="disclosure min-h-9 justify-between text-slate hover:text-cobalt">
              Cache details <AppIcon name="chevron" />
            </summary>
            <dl class="mt-4 space-y-3">
              <div class="metric">
                <dt>Cached record sets</dt>
                <dd>{{ formatCount(summary.cachedRecords) }}</dd>
              </div>
              <div class="metric">
                <dt>Refreshed before expiry</dt>
                <dd>{{ formatCount(summary.prefetches) }}</dd>
              </div>
              <div class="metric">
                <dt>Stale answers served during refresh</dt>
                <dd>{{ formatCount(summary.staleAnswers) }}</dd>
              </div>
            </dl>
          </details>
        </section>
        <p class="flex items-start justify-center gap-2 text-sm text-slate">
          <AppIcon name="lock" class="size-4" />
          Only totals are counted. No domain names or device activity are logged.
        </p>
      </template>

      <section v-else class="sheet panel">
        <h2 class="section-title">
          <AppIcon name="activity" /> Check the resolver
        </h2>
        <p class="description">
          Check the container status and logs on the server running ownroot.
        </p>
        <pre class="mt-5 overflow-x-auto rounded-xl bg-ink px-5 py-4 font-mono text-sm leading-7 text-white"><code>docker compose ps
docker compose logs unbound</code></pre>
        <p class="description mt-4">
          Retrying every 10 seconds. Your saved rules will apply when the resolver reconnects.
        </p>
      </section>
    </template>

    <ConfirmAction
      v-if="confirming"
      title="Empty the resolver cache?"
      label="Empty entire cache"
      :pending="flushing"
      :error="flushError"
      @confirm="flushCache('all')"
      @dismiss="confirming = false; flushError = ''"
    >
      This clears cached answers for all devices. The next lookup for each site may take longer.
    </ConfirmAction>
  </div>
</template>

<style scoped>
.resolver {
  background: linear-gradient(90deg, #eff4ff 21%, #eff4ffec 32%, transparent 78%),
    url('/ranges.webp') right 62% / 80% auto no-repeat;
  padding-block: 2rem;
}
.shortcut {
  display: flex;
  align-items: center;
  gap: .75rem;
  padding: 1rem 1.75rem;
  font-weight: 600;
  outline-offset: -4px;
}
.shortcut:hover {
  background: var(--color-paper);
  color: var(--color-cobalt);
}
.ring-chart {
  width: 7.5rem;
  aspect-ratio: 1;
  padding: .7rem;
  background: conic-gradient(var(--color-cobalt) calc(var(--ratio) * 100%), #70d2c2 0);
  border-radius: 50%;
}
.metric {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  font-size: .9375rem;
  color: var(--color-slate);
}
.metric dd {
  font-weight: 600;
  color: var(--color-ink);
  font-variant-numeric: tabular-nums;
}
@media (max-width: 40rem) {
  .resolver {
    padding-block: 1.5rem 5rem;
    background: linear-gradient(#edf3ff 5%, #edf3ffed 42%, transparent 85%),
      url('/ranges.webp') center 70% / cover;
  }
  .resolver h2 { max-width: 100%; }
  .shortcut { padding: .875rem 1.25rem; }
  .ring-chart { width: 6rem; padding: .5rem; }
}
</style>
