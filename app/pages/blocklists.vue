<script setup lang="ts">
import type { BlocklistCatalogEntry, BlocklistChange, BlocklistStrictness, BlocklistSubscriptionView, Blocklists, Rules } from '#shared/types/api'

const api = useApi()
const data = ref<Blocklists | null>(null)
const allowed = ref<string[]>([])
const loadError = ref('')
const notice = ref('')
/** Id of the catalogue entry or subscription being changed, 'custom' or 'allow'. */
const busy = ref<string | null>(null)
const rowError = ref<{ id: string, message: string } | null>(null)

const customName = ref('')
const customUrl = ref('')
const customError = ref('')
const allowDomain = ref('')
const allowError = ref('')

const removal = ref<BlocklistSubscriptionView | { allowed: string } | null>(null)
const removeError = ref('')

const strictness: Record<BlocklistStrictness, { label: string, class: string }> = {
  light: { label: 'Light', class: 'bg-emerald-50 text-ok' },
  balanced: { label: 'Balanced', class: 'bg-[#ecf1ff] text-cobalt' },
  strict: { label: 'Strict', class: 'bg-amber-50 text-amber-800' },
}

const rows = computed(() => (data.value?.subscriptions ?? []).map((subscription) => {
  const entry = data.value?.catalog.find(e => e.id === subscription.catalogId)
  return { subscription, badge: entry ? strictness[entry.strictness] : null }
}))
const totalDomains = computed(() => data.value?.subscriptions.reduce((sum, s) => sum + s.domainCount, 0) ?? 0)
const available = computed(() => data.value?.catalog.filter(entry => entry.subscriptionId === null) ?? [])

async function load() {
  loadError.value = ''
  try {
    const [lists, rules] = await Promise.all([api<Blocklists>('/api/blocklists'), api<Rules>('/api/rules')])
    data.value = lists
    allowed.value = rules.allowed
  }
  catch (failure) {
    loadError.value = errorMessage(failure)
  }
}

function report(applied: boolean) {
  notice.value = applied ? '' : 'Changes saved. They will take effect when the resolver reconnects.'
}

/** Replaces or inserts a subscription and marks its catalogue entry as used. */
function store(subscription: BlocklistSubscriptionView) {
  if (!data.value) return
  const index = data.value.subscriptions.findIndex(s => s.id === subscription.id)
  if (index === -1) data.value.subscriptions.push(subscription)
  else data.value.subscriptions[index] = subscription
  const entry = data.value.catalog.find(e => e.id === subscription.catalogId)
  if (entry) entry.subscriptionId = subscription.id
}

async function run(id: string, action: () => Promise<void>, onError: (message: string) => void) {
  if (busy.value) return
  busy.value = id
  rowError.value = null
  try {
    await action()
  }
  catch (failure) {
    onError(errorMessage(failure))
  }
  finally {
    busy.value = null
  }
}

function addFromCatalog(entry: BlocklistCatalogEntry) {
  void run(entry.id, async () => {
    const result = await api<BlocklistChange>('/api/blocklists', { method: 'POST', body: { catalogId: entry.id } })
    store(result.subscription)
    report(result.applied)
  }, message => rowError.value = { id: entry.id, message })
}

function addCustom() {
  customError.value = ''
  void run('custom', async () => {
    const result = await api<BlocklistChange>('/api/blocklists', { method: 'POST', body: { name: customName.value, url: customUrl.value } })
    store(result.subscription)
    report(result.applied)
    customName.value = ''
    customUrl.value = ''
  }, message => customError.value = message)
}

function refresh(subscription: BlocklistSubscriptionView) {
  void run(subscription.id, async () => {
    const result = await api<BlocklistChange>(`/api/blocklists/${subscription.id}/refresh`, { method: 'POST' })
    store(result.subscription)
    report(result.applied)
  }, message => rowError.value = { id: subscription.id, message })
}

function allow() {
  allowError.value = ''
  void run('allow', async () => {
    const result = await api<{ domain: string, applied: boolean }>('/api/allowed', { method: 'POST', body: { domain: allowDomain.value } })
    allowed.value = [...allowed.value, result.domain].sort()
    report(result.applied)
    allowDomain.value = ''
  }, message => allowError.value = message)
}

async function confirmRemoval() {
  const target = removal.value
  if (!target || !data.value || busy.value) return
  busy.value = 'remove'
  removeError.value = ''
  try {
    if ('allowed' in target) {
      const result = await api<{ applied: boolean }>('/api/allowed/' + encodeURIComponent(target.allowed), { method: 'DELETE' })
      allowed.value = allowed.value.filter(domain => domain !== target.allowed)
      report(result.applied)
    }
    else {
      const result = await api<{ applied: boolean }>(`/api/blocklists/${target.id}`, { method: 'DELETE' })
      data.value.subscriptions = data.value.subscriptions.filter(s => s.id !== target.id)
      const entry = data.value.catalog.find(e => e.subscriptionId === target.id)
      if (entry) entry.subscriptionId = null
      report(result.applied)
    }
    removal.value = null
  }
  catch (failure) {
    removeError.value = errorMessage(failure)
  }
  finally {
    busy.value = null
  }
}

onMounted(() => void load())
</script>

<template>
  <div class="space-y-5">
    <div class="mb-7">
      <h1>Blocklists</h1>
      <p class="description">
        Block ads, trackers and harmful sites on every device with public lists.
        Your server downloads each list and checks for updates once a day: your browser never contacts the list providers.
      </p>
    </div>

    <LoadState v-if="!data" :error="loadError" @retry="load" />

    <template v-else>
      <p v-if="notice" role="status" class="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
        <AppIcon name="alert" /> {{ notice }}
      </p>

      <section class="sheet" aria-labelledby="lists-title">
        <div class="panel">
          <h2 id="lists-title" class="section-title">
            <AppIcon name="shield" /> Lists in use <span class="count">{{ data.subscriptions.length }}</span>
          </h2>
          <p v-if="data.subscriptions.length" class="description">
            {{ formatCount(totalDomains) }} domains in total. A domain that appears in several lists is blocked once.
          </p>
          <p v-else class="description">
            No list yet. Pick one below: <strong class="font-semibold text-ink">HaGeZi Normal</strong> is a good start.
          </p>
        </div>

        <ul v-if="data.subscriptions.length">
          <li v-for="{ subscription, badge } in rows" :key="subscription.id" class="list-row items-start">
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 font-semibold">
                {{ subscription.name }}
                <span v-if="badge" class="rounded-md px-2 py-0.5 text-xs font-semibold" :class="badge.class">
                  {{ badge.label }}
                </span>
                <span v-if="!subscription.catalogId" class="rounded-md bg-paper px-2 py-0.5 text-xs font-semibold text-slate">Custom</span>
              </p>
              <p class="mt-1 text-sm text-slate">
                <template v-if="subscription.updatedAt">
                  {{ formatCount(subscription.domainCount) }} domains · updated {{ formatRelative(subscription.updatedAt) }}
                </template>
                <template v-else>
                  Not downloaded yet
                </template>
              </p>
              <p v-if="!subscription.catalogId" class="mt-1 font-mono text-xs break-all text-slate">
                {{ subscription.url }}
              </p>
              <p v-if="subscription.error" role="alert" class="feedback mt-2 flex items-start gap-2">
                <AppIcon name="alert" class="mt-px" />
                <span>
                  Last update failed: {{ subscription.error }}.
                  {{ subscription.updatedAt ? 'The previous copy is still in use. ' : '' }}Trying again within an hour.
                </span>
              </p>
              <p v-if="rowError?.id === subscription.id" role="alert" class="feedback">
                {{ rowError.message }}
              </p>
            </div>
            <div class="flex shrink-0 gap-1">
              <button
                type="button"
                class="icon-button"
                :aria-label="'Update ' + subscription.name + ' now'"
                title="Update now"
                :disabled="!!busy"
                @click="refresh(subscription)"
              >
                <AppIcon name="refresh" :class="{ 'animate-spin': busy === subscription.id }" />
              </button>
              <button
                type="button"
                class="icon-button hover:bg-red-50 hover:text-danger"
                :aria-label="'Stop using ' + subscription.name"
                title="Stop using this list"
                :disabled="!!busy"
                @click="removal = subscription; removeError = ''"
              >
                <AppIcon name="trash" />
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section class="sheet" aria-labelledby="catalog-title">
        <div class="panel">
          <h2 id="catalog-title" class="section-title">
            <AppIcon name="plus" /> Add a list
          </h2>
          <p class="description">
            Stricter lists block more, and now and then a site or app that needs one of the blocked domains.
            If that happens, add the domain to the allowlist below.
          </p>

          <ul v-if="available.length" class="mt-5 grid gap-3 md:grid-cols-2">
            <li v-for="entry in available" :key="entry.id" class="flex flex-col rounded-xl border border-line p-4">
              <p class="flex flex-wrap items-center gap-2 font-semibold">
                {{ entry.name }}
                <span class="rounded-md px-2 py-0.5 text-xs font-semibold" :class="strictness[entry.strictness].class">
                  {{ strictness[entry.strictness].label }}
                </span>
              </p>
              <p class="mt-1.5 flex-1 text-sm leading-relaxed text-slate">
                {{ entry.description }}
              </p>
              <div class="mt-3 flex items-center justify-between gap-3">
                <span class="text-sm text-slate tabular-nums">About {{ formatCount(entry.approxDomains) }} domains</span>
                <button type="button" class="button button-quiet" :disabled="!!busy" @click="addFromCatalog(entry)">
                  <template v-if="busy === entry.id">
                    <AppIcon name="download" /> Downloading…
                  </template>
                  <template v-else>
                    <AppIcon name="plus" /> Use list
                  </template>
                </button>
              </div>
              <p v-if="rowError?.id === entry.id" role="alert" class="feedback">
                {{ rowError.message }}
              </p>
            </li>
          </ul>
          <p v-else class="mt-5 text-sm text-slate">
            Every list of the catalogue is in use.
          </p>

          <details class="mt-5 border-t border-line pt-1">
            <summary class="disclosure justify-between py-4 text-[15px] hover:text-cobalt">
              Use another list by its address <AppIcon name="chevron" />
            </summary>
            <form class="grid gap-3 pb-1 sm:grid-cols-[1fr_2fr_auto] sm:items-end" @submit.prevent="addCustom">
              <div class="min-w-0">
                <label class="field-label" for="custom-name">Name</label>
                <input id="custom-name" v-model="customName" class="field" placeholder="My list" maxlength="60" :readonly="!!busy" required @input="customError = ''">
              </div>
              <div class="min-w-0">
                <label class="field-label" for="custom-url">HTTPS address</label>
                <input id="custom-url" v-model="customUrl" type="url" class="field font-mono" placeholder="https://example.com/blocklist.txt" autocapitalize="none" spellcheck="false" :readonly="!!busy" required :aria-invalid="!!customError" @input="customError = ''">
              </div>
              <button type="submit" class="button button-primary min-h-12" :disabled="!!busy">
                <template v-if="busy === 'custom'">
                  Downloading…
                </template>
                <template v-else>
                  <AppIcon name="plus" /> Use list
                </template>
              </button>
              <p class="col-span-full text-sm text-slate">
                Hosts files, plain domain lists and AdBlock-style DNS lists (<code>||example.com^</code>) work.
              </p>
              <p v-if="customError" role="alert" class="feedback col-span-full mt-0">
                {{ customError }}
              </p>
            </form>
          </details>
        </div>
      </section>

      <section class="sheet" aria-labelledby="allow-title">
        <div class="panel">
          <h2 id="allow-title" class="section-title">
            <AppIcon name="check" /> Allowlist <span class="count">{{ allowed.length }}</span>
          </h2>
          <p class="description">
            These domains and their subdomains always work, even when a list blocks them.
            Domains you block yourself on the Rules page stay blocked.
          </p>
          <form class="mt-5" @submit.prevent="allow">
            <label class="field-label" for="allow-domain">Domain</label>
            <div class="flex flex-col gap-3 sm:flex-row">
              <input id="allow-domain" v-model="allowDomain" class="field font-mono" placeholder="cdn.example.com" autocapitalize="none" spellcheck="false" :readonly="!!busy" required :aria-invalid="!!allowError" @input="allowError = ''">
              <button type="submit" class="button button-primary" :disabled="!!busy">
                <AppIcon name="check" /> Allow domain
              </button>
            </div>
            <p v-if="allowError" role="alert" class="feedback">
              {{ allowError }}
            </p>
          </form>
        </div>

        <p v-if="!allowed.length" class="list-row text-sm text-slate">
          No domain allowed.
        </p>
        <ul v-else>
          <li v-for="domain in allowed" :key="domain" class="list-row">
            <code class="text-sm break-all">{{ domain }}</code>
            <button type="button" class="button button-quiet" :disabled="!!busy" @click="removal = { allowed: domain }; removeError = ''">
              Remove
            </button>
          </li>
        </ul>
      </section>
    </template>

    <ConfirmAction
      v-if="removal"
      :title="'allowed' in removal ? 'Remove from allowlist?' : 'Stop using this list?'"
      :label="'allowed' in removal ? 'Remove' : 'Stop using list'"
      :pending="busy === 'remove'"
      :error="removeError"
      @confirm="confirmRemoval"
      @dismiss="removal = null"
    >
      <template v-if="'allowed' in removal">
        Lists will block <strong>{{ removal.allowed }}</strong> again if they name it.
      </template>
      <template v-else>
        The domains of <strong>{{ removal.name }}</strong> will no longer be blocked, unless another list or one of your rules blocks them.
      </template>
    </ConfirmAction>
  </div>
</template>
