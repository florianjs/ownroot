<script setup lang="ts">
import type { DeviceView, Overview, PublicResolverView } from '#shared/types/api'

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
const publicResolver = ref<PublicResolverView | null>(null)
const confirmOpen = ref(false)
const publicError = ref('')
const publicPending = ref(false)

interface Guide {
  title: string
  intro: string
  steps: string[]
  note?: string
}

// Menu names as they appear in each system (English UI), "›" between levels.
const guides = computed<Guide[]>(() => {
  const domain = overview.value?.domain || 'your domain'
  return [
    {
      title: 'iPhone and iPad',
      intro: 'The Apple profile sets the whole device, every app, on Wi-Fi and mobile data. Do this on the iPhone or iPad itself.',
      steps: [
        `Open https://${domain} in Safari on the device and sign in.`,
        'Go to Devices, add the device if needed, then tap Apple profile and Allow.',
        'Open Settings: tap Profile Downloaded near the top (or General › VPN & Device Management).',
        'Tap Install, enter the device passcode, then Install again.',
      ],
      note: 'To stop using ownroot: Settings › General › VPN & Device Management › the ownroot profile › Remove Profile.',
    },
    {
      title: 'Mac',
      intro: 'Same Apple profile, for every app on the Mac.',
      steps: [
        'Click Apple profile next to the device: the file goes to Downloads.',
        'Double-click the file. macOS says the profile is waiting for review.',
        'Open System Settings › General and click Device Management, the last item of the list (on macOS 13 and 14: Privacy & Security › Profiles). You can also type “profile” (in your Mac’s language) in the Settings search box.',
        'Double-click the ownroot profile, click Install, then confirm with your password.',
        'Delete the downloaded file afterwards: it contains the device’s secret address.',
      ],
    },
    {
      title: 'Windows 11',
      intro: `Windows needs the server’s IP address and the device address. To find the IP, run nslookup ${domain} in a terminal, or use the IP of your VPS.`,
      steps: [
        'Click Copy next to the device.',
        'Open Settings › Network & internet › Wi-Fi (or Ethernet) › Hardware properties.',
        'Next to DNS server assignment, click Edit and choose Manual.',
        'Turn on IPv4. In Preferred DNS, enter the server’s IP address.',
        'Set DNS over HTTPS to On (manual template), paste the address as the template, and turn Fallback to plaintext off.',
        'Click Save. Repeat for each network you use (Wi-Fi, Ethernet).',
      ],
      note: 'Windows 10 has no system DNS over HTTPS setting: use the browser setting below.',
    },
    overview.value?.dot.state === 'ready'
      ? {
          title: 'Android',
          intro: 'Android’s Private DNS setting covers the whole phone, on Wi-Fi and mobile data. It needs the device’s hostname, not its address.',
          steps: [
            'Click Show address next to the device, then Copy hostname (or type it on the phone).',
            'Open Settings › Network & internet › Private DNS (Samsung: Settings › Connections › More connection settings › Private DNS).',
            'Choose Private DNS provider hostname, paste the hostname and tap Save.',
          ],
          note: 'The hostname is the device’s secret, but it travels unencrypted when the phone connects (the TLS server name): someone watching the network could see it and use your resolver as this device. Remove the device to cut it off.',
        }
      : {
          title: 'Android',
          intro: 'Android’s Private DNS setting only takes DNS over TLS, which is not set up on this server (see NUXT_DOT_CLOUDFLARE_TOKEN in the README). Two ways around it:',
          steps: [
            'Whole phone: install Intra (by Jigsaw, free) from Google Play, open Settings › Choose DNS over HTTPS server › Custom server URL, paste the device address and turn Intra on.',
            'Browser only: in Chrome, open ⋮ › Settings › Privacy and security › Use secure DNS › Custom and paste the address.',
          ],
        },
    {
      title: 'Chrome, Edge, Brave and Firefox',
      intro: 'Only that browser uses ownroot; other apps on the computer keep their DNS. Copy the device address first.',
      steps: [
        'Chrome and Brave: Settings › Privacy and security › Security › Use secure DNS › Select DNS provider › Add custom DNS service provider, then paste.',
        'Edge: Settings › Privacy, search, and services › Security › Use secure DNS › Choose a service provider, then paste.',
        'Firefox: Settings › Privacy & Security › DNS over HTTPS › Max Protection › Choose provider › Custom, then paste.',
      ],
      note: 'Firefox’s Max Protection never falls back to your provider’s DNS: if ownroot is down, pages do not load. Increased Protection falls back.',
    },
    {
      title: 'Check that it works',
      intro: 'After setup, browse a few sites on the device, then:',
      steps: [
        'Open Stats: the queries count goes up within a minute.',
        'Block a test domain in Rules (for example example.com) and open it on the device: it should fail to load. Remove the rule afterwards.',
        'Still loads in Chrome, Brave or Edge? The browser keeps recent answers and open connections for a while: open chrome://net-internals/#dns (brave:// or edge:// in those browsers), click Clear host cache, then Flush socket pools on the Sockets tab.',
      ],
      note: 'Some apps bring their own DNS and skip ownroot: a browser’s secure DNS set to another provider (Chrome and Brave can turn it on by themselves), VPN apps, iCloud Private Relay. Turn it off, or set the browser’s secure DNS to the device address.',
    },
  ]
})

async function load() {
  loadError.value = ''
  try {
    const [list, current, open] = await Promise.all([
      api<DeviceView[]>('/api/devices'),
      api<Overview>('/api/overview'),
      api<PublicResolverView>('/api/public-resolver'),
    ])
    devices.value = list.reverse()
    overview.value = current
    publicResolver.value = open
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

async function setPublicResolver(open: boolean) {
  if (publicPending.value) return
  publicPending.value = true
  publicError.value = ''
  try {
    publicResolver.value = await api<PublicResolverView>('/api/public-resolver', { method: 'POST', body: { open } })
    confirmOpen.value = false
  }
  catch (failure) {
    publicError.value = errorMessage(failure)
  }
  finally {
    publicPending.value = false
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
        <p v-if="overview.dot.state === 'error'" role="alert" class="feedback mx-5 mb-5 sm:mx-7">
          DNS over TLS is not working yet: {{ overview.dot.message }}. Android hostnames will work once this is fixed. ownroot tries again every hour.
        </p>
        <p v-else-if="overview.dot.state === 'ready' && overview.dot.message" role="alert" class="feedback mx-5 mb-5 sm:mx-7">
          {{ overview.dot.message }}. Android hostnames work until the current certificate expires{{ overview.dot.expiresAt ? ` on ${new Date(overview.dot.expiresAt).toLocaleDateString()}` : '' }}. ownroot tries again every hour.
        </p>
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

      <section v-if="publicResolver?.available" class="sheet panel" aria-labelledby="public-title">
        <h2 id="public-title" class="section-title">
          <AppIcon name="globe" /> Public resolver
          <span class="count">{{ publicResolver.open ? 'On' : 'Off' }}</span>
        </h2>
        <p class="description mt-3 max-w-2xl">
          One more address, without a secret, that anyone can use for DNS over HTTPS. Useful to share your resolver with friends or a community. Device addresses keep working as before.
        </p>
        <template v-if="publicResolver.open">
          <code class="mt-4 block rounded-xl bg-paper p-3 text-sm break-all select-all">{{ publicResolver.url }}</code>
          <p v-if="overview.dot.state === 'ready'" class="mt-3 text-sm text-slate">
            DNS over TLS (Android private DNS): <code class="select-all">{{ overview.domain }}</code>
          </p>
          <p class="mt-3 text-sm text-slate">
            Since the last restart: {{ formatCount(publicResolver.sinceStart.answered) }} answered,
            {{ formatCount(publicResolver.sinceStart.refused) }} refused,
            {{ formatCount(publicResolver.sinceStart.limited) }} slowed down for sending too many queries.
          </p>
        </template>
        <p v-if="publicError && !confirmOpen" role="alert" class="feedback">
          {{ publicError }}
        </p>
        <div class="mt-5">
          <button v-if="publicResolver.open" type="button" class="button button-quiet" :disabled="publicPending" @click="setPublicResolver(false)">
            <AppIcon name="lock" /> {{ publicPending ? 'Working…' : 'Close to the public' }}
          </button>
          <button v-else type="button" class="button button-quiet" @click="confirmOpen = true; publicError = ''">
            <AppIcon name="globe" /> Open to everyone
          </button>
        </div>
      </section>

      <section class="sheet panel">
        <h2 class="section-title mb-4">
          <AppIcon name="help" /> Setup guides
        </h2>
        <details v-for="guide in guides" :key="guide.title" class="border-t border-line last:-mb-3">
          <summary class="disclosure justify-between py-4 text-[15px] hover:text-cobalt">
            {{ guide.title }} <AppIcon name="chevron" class="text-slate" />
          </summary>
          <div class="max-w-2xl pb-6 text-[15px] leading-relaxed">
            <p class="text-slate">
              {{ guide.intro }}
            </p>
            <ol class="guide-steps mt-4 space-y-3">
              <li v-for="item in guide.steps" :key="item" class="wrap-anywhere">
                {{ item }}
              </li>
            </ol>
            <p v-if="guide.note" class="mt-4 rounded-xl bg-paper px-4 py-3 text-sm text-slate">
              {{ guide.note }}
            </p>
          </div>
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

    <ConfirmAction
      v-if="confirmOpen && publicResolver"
      title="Open the resolver to everyone?"
      label="Open to everyone"
      :error="publicError"
      :pending="publicPending"
      @confirm="setPublicResolver(true)"
      @dismiss="confirmOpen = false"
    >
      Anyone who knows {{ publicResolver.url }} can send DNS queries to your server: its load is yours to watch.
      Each address is limited to 20 queries a second. Your blocklists and rules apply to them too, but your local records stay private.
      Plain DNS on port 53 stays closed.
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
.guide-steps li {
  padding-left: 2.25rem;
}
.guide-steps li::before {
  top: .125rem;
  width: 1.5rem;
  height: 1.5rem;
  font-size: .8125rem;
}
</style>
