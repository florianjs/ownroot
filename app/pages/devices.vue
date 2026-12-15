<script setup lang="ts">
import type { DeviceView, Overview } from '#shared/types/api'

const api = useApi()
const devices = ref<DeviceView[]>([])
const overview = ref<Overview | null>(null)
const name = ref('')
const loadError = ref('')
const formError = ref('')
const pending = ref(false)
const selected = ref<DeviceView | null>(null)
const removeError = ref('')
const notice = ref('')

const guides = [
  { title: 'iPhone, iPad and Mac', text: 'Download the Apple profile on the device, then install it in Settings. All apps will use your resolver on Wi-Fi and mobile data.' },
  { title: 'Firefox, Chrome, Edge and Brave', text: 'In the browser’s privacy settings, turn on secure DNS (DNS over HTTPS). Choose a custom provider and paste the address. This change only applies to that browser.' },
  { title: 'Windows 11', text: 'In Network settings, edit the DNS server assignment. Enter your server’s IP address, set DNS over HTTPS to manual and paste the device address as the template.' },
  { title: 'Android', text: 'Use a browser with secure DNS. Android’s system-wide Private DNS setting requires DNS over TLS, which ownroot does not yet support.' },
]

async function load() {
  loadError.value = ''
  try {
    const [list, current] = await Promise.all([api<DeviceView[]>('/api/devices'), api<Overview>('/api/overview')])
    devices.value = list.reverse()
    overview.value = current
  }
  catch (failure) {
    loadError.value = errorMessage(failure)
  }
}

async function addDevice() {
  if (pending.value) return
  pending.value = true
  formError.value = ''
  notice.value = ''
  try {
    const added = await api<DeviceView>('/api/devices', { method: 'POST', body: { name: name.value } })
    devices.value.unshift(added)
    name.value = ''
    notice.value = added.name + ' added. Copy its address or download the Apple profile to finish setup.'
  }
  catch (failure) {
    formError.value = errorMessage(failure)
  }
  finally {
    pending.value = false
  }
}

async function removeDevice() {
  if (!selected.value || pending.value) return
  pending.value = true
  removeError.value = ''
  const device = selected.value
  try {
    await api('/api/devices/' + device.id, { method: 'DELETE' })
    devices.value = devices.value.filter(item => item.id !== device.id)
    notice.value = device.name + ' removed.'
    selected.value = null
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
      <h1>Devices</h1>
      <p v-if="overview" class="description">
        {{ overview.domain ? 'Each device gets a private DNS over HTTPS address. Keep it secret.' : 'In LAN mode, devices on your local network use plain DNS on port 53.' }}
      </p>
    </div>

    <LoadState v-if="!overview" :error="loadError" @retry="load" />

    <section v-else-if="!overview.domain" class="sheet panel">
      <h2 class="section-title">
        <AppIcon name="network" /> Set up your home network
      </h2>
      <ol class="my-6 max-w-2xl space-y-5 text-[15px] leading-relaxed">
        <li>Find the local IP address of the machine running ownroot, for example <code>192.168.1.20</code>.</li>
        <li>Open your router’s DHCP settings and enter that address as the DNS server.</li>
        <li>Reconnect your devices to the network to pick up the change.</li>
      </ol>
      <p class="description border-t border-line pt-5">
        To use encrypted DNS away from home, run ownroot in public mode with a domain name.
      </p>
    </section>

    <template v-else>
      <section class="sheet">
        <form class="panel" @submit.prevent="addDevice">
          <label class="field-label" for="device-name">Device name</label>
          <div class="flex flex-col gap-3 sm:flex-row">
            <input id="device-name" v-model="name" class="field" placeholder="Living room laptop" maxlength="40" required :readonly="pending" :aria-invalid="!!formError" @input="formError = ''; notice = ''">
            <button type="submit" class="button button-primary" :disabled="pending">
              <AppIcon name="plus" /> Add device
            </button>
          </div>
          <p v-if="formError" role="alert" class="feedback">
            {{ formError }}
          </p>
          <p v-if="notice" role="status" class="mt-3 text-sm wrap-anywhere text-ok">
            {{ notice }}
          </p>
        </form>
        <h2 class="section-title border-t border-line px-5 py-5 sm:px-7">
          <AppIcon name="devices" /> Your devices <span class="count">{{ devices.length }}</span>
        </h2>
        <p v-if="!devices.length" class="px-5 pb-6 text-[15px] text-slate sm:px-7">
          Add your first device above to get its DNS address.
        </p>
        <ul v-else>
          <DeviceRow v-for="device in devices" :key="device.id" :device="device" @remove="selected = device; removeError = ''" />
        </ul>
      </section>

      <section class="sheet panel">
        <h2 class="section-title mb-4">
          <AppIcon name="help" /> Setup guides
        </h2>
        <details v-for="guide in guides" :key="guide.title" class="border-t border-line last:-mb-3">
          <summary class="disclosure justify-between py-4 text-[15px] hover:text-cobalt">
            {{ guide.title }} <AppIcon name="chevron" class="text-slate" />
          </summary>
          <p class="description mt-0 pb-5">
            {{ guide.text }}
          </p>
        </details>
      </section>
    </template>

    <ConfirmAction
      v-if="selected"
      title="Remove device?"
      label="Remove device"
      :error="removeError"
      :pending="pending"
      @confirm="removeDevice"
      @dismiss="selected = null"
    >
      The address and Apple profile for <strong>{{ selected.name }}</strong> will stop working immediately. Adding it again creates a new address.
    </ConfirmAction>
  </div>
</template>

<style scoped>
ol { counter-reset: step; }
ol li {
  position: relative;
  padding-left: 2.75rem;
  counter-increment: step;
}
ol li::before {
  content: counter(step);
  position: absolute;
  top: -.125rem;
  left: 0;
  display: grid;
  place-items: center;
  width: 1.875rem;
  height: 1.875rem;
  border-radius: 50%;
  font-weight: 600;
  color: var(--color-cobalt);
  background: #edf2ff;
}
</style>
