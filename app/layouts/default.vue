<script setup lang="ts">
import type { UpdateStatus } from '#shared/types/api'

const api = useApi()
const signingOut = ref(false)
const changingPassword = ref(false)
const error = ref('')
const links = [
  { to: '/', label: 'Overview', icon: 'overview' },
  { to: '/stats', label: 'Stats', icon: 'activity' },
  { to: '/devices', label: 'Devices', icon: 'devices' },
  { to: '/blocklists', label: 'Blocklists', icon: 'shield' },
  { to: '/rules', label: 'Rules', icon: 'rules' },
] as const

// New release banner. Closing it hides it until the next page load: it comes back until the update is done.
const update = ref<UpdateStatus | null>(null)
const dismissed = ref(false)
const showSteps = ref(false)
const copiedCommand = ref(false)

onMounted(async () => {
  // Older versions hid the banner for good per version: forget that choice.
  localStorage.removeItem('ownroot-dismissed-update')
  try {
    update.value = await api<UpdateStatus>('/api/update')
  }
  catch {
    // No banner when the check cannot be read.
  }
})

const banner = computed(() => update.value?.available && update.value.latest && !dismissed.value ? update.value : null)

function dismissUpdate() {
  dismissed.value = true
}

async function copyCommand() {
  if (!banner.value) return
  await navigator.clipboard.writeText(banner.value.command)
  copiedCommand.value = true
  setTimeout(() => (copiedCommand.value = false), 2000)
}

async function signOut() {
  signingOut.value = true
  error.value = ''
  try {
    await api('/api/auth/logout', { method: 'POST' })
    await navigateTo('/login')
  }
  catch (failure) {
    error.value = errorMessage(failure)
  }
  finally {
    signingOut.value = false
  }
}
</script>

<template>
  <div>
    <header class="border-b border-line bg-white">
      <div class="container-shell flex flex-wrap items-center justify-between gap-y-2 py-3 md:h-20 md:py-0">
        <NuxtLink to="/" class="flex rounded-lg" aria-label="ownroot, overview">
          <AppWordmark class="text-[1.625rem]" />
        </NuxtLink>
        <nav aria-label="Main" class="order-last grid w-full grid-cols-5 gap-0.5 md:order-none md:flex md:w-auto">
          <NuxtLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            class="flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold min-[420px]:text-[13px] min-[480px]:text-sm text-slate transition-colors hover:bg-paper hover:text-ink sm:gap-2.5 md:px-3.5 sm:text-[15px] lg:px-5"
            exact-active-class="nav-active"
          >
            <AppIcon :name="link.icon" class="max-[600px]:hidden md:max-lg:hidden" />
            {{ link.label }}
          </NuxtLink>
        </nav>
        <div class="flex items-center gap-1">
          <button type="button" class="button text-slate hover:bg-paper hover:text-ink" @click="changingPassword = true">
            <AppIcon name="lock" /> <span class="max-sm:sr-only">Password</span>
          </button>
          <button type="button" class="button text-slate hover:bg-paper hover:text-ink" :disabled="signingOut" @click="signOut">
            <AppIcon name="logout" /> Sign out
          </button>
        </div>
        <ChangePassword v-if="changingPassword" @dismiss="changingPassword = false" />
      </div>
    </header>

    <aside v-if="banner?.latest" class="border-b border-[#c9d6fb] bg-[#eef3ff]" aria-label="New version">
      <div class="container-shell py-3">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p class="flex min-w-0 basis-full items-center gap-2.5 text-[15px] sm:basis-0 sm:flex-1">
            <AppIcon name="download" class="text-cobalt" />
            <span>
              <strong>ownroot {{ banner.latest.version }}</strong> is available.
              <span class="text-slate">You have {{ banner.current }}.</span>
            </span>
          </p>
          <div class="flex items-center gap-1">
            <a :href="banner.latest.url" target="_blank" rel="noopener noreferrer" class="button min-h-9 text-sm text-cobalt hover:bg-white">What's new</a>
            <button type="button" class="button button-primary min-h-9 text-sm" :aria-expanded="showSteps" @click="showSteps = !showSteps">
              How to update
            </button>
            <button type="button" class="icon-button" aria-label="Hide for now" @click="dismissUpdate">
              <AppIcon name="plus" class="size-5 rotate-45" />
            </button>
          </div>
        </div>
        <div v-if="showSteps" class="mt-3 rounded-xl border border-[#c9d6fb] bg-white p-4 text-sm">
          <p class="text-slate">
            On your server, run this. It downloads the new version and restarts ownroot in about a minute;
            your devices, rules, lists, stats and sign-in stay as they are.
          </p>
          <div class="mt-2 flex items-center gap-2">
            <code class="min-w-0 flex-1 rounded-lg bg-paper px-3 py-2 font-mono break-all text-ink">{{ banner.command }}</code>
            <button type="button" class="icon-button" aria-label="Copy the command" @click="copyCommand">
              <AppIcon :name="copiedCommand ? 'check' : 'copy'" class="size-5" />
            </button>
          </div>
        </div>
      </div>
    </aside>

    <main class="container-shell py-7 md:py-11">
      <p v-if="error" role="alert" class="mb-4 text-sm text-danger">
        {{ error }}
      </p>
      <slot />
    </main>
  </div>
</template>

<style scoped>
.container-shell {
  width: min(100% - clamp(2rem, 8vw, 6rem), 68rem);
  margin-inline: auto;
}
.nav-active {
  background: #ecf1ff;
  color: var(--color-cobalt);
}
</style>
