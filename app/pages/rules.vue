<script setup lang="ts">
import type { LocalRecordView, RecordType, Rules } from '#shared/types/api'

const api = useApi()
const rules = ref<Rules | null>(null)
const loadError = ref('')
const notice = ref('')
const pending = ref(false)
const domain = ref('')
const blockError = ref('')
const recordName = ref('')
const recordType = ref<RecordType>('A')
const recordValue = ref('')
const recordError = ref('')
const removal = ref<string | LocalRecordView | null>(null)
const removeError = ref('')

async function load() {
  loadError.value = ''
  try {
    rules.value = await api<Rules>('/api/rules')
  }
  catch (failure) {
    loadError.value = errorMessage(failure)
  }
}

function report(applied: boolean) {
  notice.value = applied ? '' : 'Changes saved. They will take effect when the resolver reconnects.'
}

async function blockDomain() {
  if (pending.value || !rules.value) return
  pending.value = true
  blockError.value = ''
  try {
    const result = await api<{ domain: string, applied: boolean }>('/api/blocked', { method: 'POST', body: { domain: domain.value } })
    rules.value.blocked.unshift(result.domain)
    report(result.applied)
    domain.value = ''
  }
  catch (failure) {
    blockError.value = errorMessage(failure)
  }
  finally {
    pending.value = false
  }
}

async function addRecord() {
  if (pending.value || !rules.value) return
  pending.value = true
  recordError.value = ''
  try {
    const result = await api<{ record: LocalRecordView, applied: boolean }>('/api/records', {
      method: 'POST',
      body: { name: recordName.value, type: recordType.value, value: recordValue.value },
    })
    rules.value.records.unshift(result.record)
    report(result.applied)
    recordName.value = ''
    recordValue.value = ''
  }
  catch (failure) {
    recordError.value = errorMessage(failure)
  }
  finally {
    pending.value = false
  }
}

async function removeRule() {
  const target = removal.value
  if (pending.value || !target || !rules.value) return
  pending.value = true
  removeError.value = ''
  try {
    const path = typeof target === 'string' ? '/api/blocked/' + encodeURIComponent(target) : '/api/records/' + target.id
    const result = await api<{ applied: boolean }>(path, { method: 'DELETE' })
    if (typeof target === 'string') rules.value.blocked = rules.value.blocked.filter(item => item !== target)
    else rules.value.records = rules.value.records.filter(item => item.id !== target.id)
    report(result.applied)
    removal.value = null
  }
  catch (failure) {
    removeError.value = errorMessage(failure)
  }
  finally {
    pending.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <div class="space-y-5">
    <div class="mb-7">
      <h1>Rules</h1>
      <p class="description">
        Changes apply to all devices as soon as the resolver is online.
      </p>
    </div>

    <LoadState v-if="!rules" :error="loadError" @retry="load" />

    <template v-else>
      <p v-if="notice" role="status" class="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
        <AppIcon name="alert" /> {{ notice }}
      </p>

      <section class="sheet" aria-labelledby="blocked-title">
        <div class="panel">
          <h2 id="blocked-title" class="section-title">
            <AppIcon name="block" /> Blocked domains <span class="count">{{ rules.blocked.length }}</span>
          </h2>
          <p class="description">
            Blocking a domain also blocks all its subdomains.
          </p>
          <form class="mt-5" @submit.prevent="blockDomain">
            <label class="field-label" for="blocked-domain">Domain</label>
            <div class="flex flex-col gap-3 sm:flex-row">
              <input id="blocked-domain" v-model="domain" class="field font-mono" placeholder="ads.example.com" autocapitalize="none" spellcheck="false" :readonly="pending" required :aria-invalid="!!blockError" @input="blockError = ''">
              <button type="submit" class="button button-primary" :disabled="pending">
                <AppIcon name="plus" /> Block domain
              </button>
            </div>
            <p v-if="blockError" role="alert" class="feedback">
              {{ blockError }}
            </p>
          </form>
        </div>

        <p v-if="!rules.blocked.length" class="list-row text-sm text-slate">
          No domains blocked.
        </p>
        <ul v-else>
          <li v-for="name in rules.blocked" :key="name" class="list-row">
            <code class="text-sm break-all">{{ name }}</code>
            <button type="button" class="button button-quiet" :disabled="pending" @click="removal = name; removeError = ''">
              Unblock
            </button>
          </li>
        </ul>
      </section>

      <section class="sheet" aria-labelledby="records-title">
        <div class="panel">
          <h2 id="records-title" class="section-title">
            <AppIcon name="network" /> Local records <span class="count">{{ rules.records.length }}</span>
          </h2>
          <p class="description">
            Give a local IP address a name. Use <code>home.arpa</code> to avoid conflicts with public websites.
          </p>
          <form class="mt-5 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end lg:grid-cols-[1fr_auto_1fr_auto]" @submit.prevent="addRecord">
            <div class="min-w-0">
              <label class="field-label" for="record-name">Name</label>
              <input id="record-name" v-model="recordName" class="field font-mono" placeholder="nas.home.arpa" autocapitalize="none" spellcheck="false" :readonly="pending" required @input="recordError = ''">
            </div>
            <div>
              <label class="field-label" for="record-type">Type</label>
              <select id="record-type" v-model="recordType" class="field pr-8" :disabled="pending" @change="recordError = ''">
                <option value="A">A (IPv4)</option>
                <option value="AAAA">AAAA (IPv6)</option>
              </select>
            </div>
            <div class="min-w-0">
              <label class="field-label" for="record-value">{{ recordType === 'A' ? 'IPv4' : 'IPv6' }} address</label>
              <input id="record-value" v-model="recordValue" class="field font-mono" :placeholder="recordType === 'A' ? '192.168.1.10' : 'fd00::10'" autocapitalize="none" spellcheck="false" :readonly="pending" required @input="recordError = ''">
            </div>
            <button type="submit" class="button button-primary min-h-12" :disabled="pending">
              <AppIcon name="plus" /> Add record
            </button>
            <p v-if="recordError" role="alert" class="feedback col-span-full mt-0">
              {{ recordError }}
            </p>
          </form>
        </div>

        <p v-if="!rules.records.length" class="list-row text-sm text-slate">
          No local records yet.
        </p>
        <ul v-else>
          <li v-for="record in rules.records" :key="record.id" class="list-row">
            <div class="flex min-w-0 flex-wrap items-center gap-2 font-mono text-sm break-all">
              <span>{{ record.name }}</span>
              <span class="count">{{ record.type }}</span>
              <span class="text-slate">{{ record.value }}</span>
            </div>
            <button type="button" class="icon-button hover:bg-red-50 hover:text-danger" :aria-label="'Remove ' + record.name + ' ' + record.value" title="Remove record" :disabled="pending" @click="removal = record; removeError = ''">
              <AppIcon name="trash" />
            </button>
          </li>
        </ul>
      </section>
    </template>

    <ConfirmAction
      v-if="removal"
      :title="typeof removal === 'string' ? 'Unblock domain?' : 'Remove local record?'"
      :label="typeof removal === 'string' ? 'Unblock' : 'Remove record'"
      :pending="pending"
      :error="removeError"
      @confirm="removeRule"
      @dismiss="removal = null"
    >
      <template v-if="typeof removal === 'string'">
        This removes the block on <strong>{{ removal }}</strong> and its subdomains for all devices.
      </template>
      <template v-else>
        This removes the mapping from <strong>{{ removal.name }}</strong> to <strong>{{ removal.value }}</strong> for all devices.
      </template>
    </ConfirmAction>
  </div>
</template>
