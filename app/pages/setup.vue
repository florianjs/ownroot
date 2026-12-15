<script setup lang="ts">
import type { GithubAppForm, SetupFinish, SetupState } from '#shared/types/api'

definePageMeta({ layout: 'bare' })

const MIN_PASSWORD_LENGTH = 12

const route = useRoute()
const state = ref<SetupState | null>(null)
const loadError = ref('')
const step = ref<'code' | 'methods'>('code')

const code = ref('')
const usePassword = ref(true)
const password = ref('')
const confirm = ref('')
const visible = ref(false)
const useGithub = ref(false)
const clientId = ref('')
const clientSecret = ref('')

// Password generator: runs in this page with the Web Crypto API.
const generator = reactive(defaultGeneratorOptions())
const showGenerator = ref(false)
const generated = ref('')

function generate() {
  generated.value = generatePassword(generator)
  password.value = generated.value
  confirm.value = generated.value
  visible.value = true
}

function openGenerator() {
  showGenerator.value = true
  generate()
}

watch(generator, () => {
  if (showGenerator.value) generate()
})

const strength = computed(() => {
  const bits = password.value && password.value === generated.value ? generatedEntropyBits(generator) : typedEntropyBits(password.value)
  const level = strengthOf(bits)
  return { bits, level, label: { weak: 'Weak', fair: 'Fair', strong: 'Strong', excellent: 'Excellent' }[level], filled: { weak: 1, fair: 2, strong: 3, excellent: 4 }[level] }
})

// GitHub: "create" makes a GitHub App from a manifest (nothing to copy), "manual" uses an existing OAuth App.
const githubMode = ref<'create' | 'manual'>('create')
const waitingForGithub = ref(false)
let pollTimer: ReturnType<typeof setInterval> | null = null
const POLL_MS = 2000
const POLL_LIMIT_MS = 15 * 60_000

async function refreshState() {
  try {
    state.value = await $fetch<SetupState>('/api/setup/state')
    if (state.value.githubApp) stopPolling()
  }
  catch {
    // Keep the last state; the next poll tries again.
  }
}

function stopPolling() {
  waitingForGithub.value = false
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

async function createGithubApp() {
  error.value = ''
  // Open the tab inside the click, before any await, so browsers do not block it.
  const tab = window.open('about:blank', 'ownroot-github')
  try {
    const form = await $fetch<GithubAppForm>('/api/setup/github-app', { method: 'POST' })
    const element = document.createElement('form')
    element.method = 'post'
    element.action = form.action
    element.target = 'ownroot-github'
    const field = document.createElement('input')
    field.type = 'hidden'
    field.name = 'manifest'
    field.value = form.manifest
    element.append(field)
    document.body.append(element)
    element.submit()
    element.remove()
    waitingForGithub.value = true
    const started = Date.now()
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = setInterval(() => {
      if (Date.now() - started > POLL_LIMIT_MS) stopPolling()
      else void refreshState()
    }, POLL_MS)
  }
  catch (failure) {
    tab?.close()
    error.value = errorMessage(failure)
  }
}

onBeforeUnmount(stopPolling)

const githubReady = computed(() => githubMode.value === 'manual' || !!state.value?.githubApp)

const error = ref(githubErrorMessage(route.query.error))
const pending = ref(false)
const copied = ref('')

async function load() {
  loadError.value = ''
  try {
    state.value = await $fetch<SetupState>('/api/setup/state')
    if (!state.value.needed) return navigateTo('/login')
    if (state.value.unlocked) step.value = 'methods'
    // Link printed by init.sh: /setup#code=XXXX-XXXX-XXXX. The part after "#" never reaches the server logs.
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get('code')
    if (fromLink) {
      history.replaceState(null, '', window.location.pathname + window.location.search)
      if (!state.value.unlocked) {
        code.value = fromLink
        await unlock()
      }
    }
    // Coming back from GitHub with an error: GitHub was chosen.
    if (route.query.error) useGithub.value = true
  }
  catch (failure) {
    loadError.value = errorMessage(failure)
  }
}
onMounted(load)

async function unlock() {
  if (pending.value) return
  pending.value = true
  error.value = ''
  try {
    await $fetch('/api/setup/unlock', { method: 'POST', body: { code: code.value } })
    step.value = 'methods'
  }
  catch (failure) {
    error.value = errorMessage(failure)
  }
  finally {
    pending.value = false
  }
}

const passwordHint = computed(() => {
  if (!usePassword.value || !password.value) return ''
  if (password.value.length < MIN_PASSWORD_LENGTH) return `At least ${MIN_PASSWORD_LENGTH} characters (${password.value.length} so far)`
  if (confirm.value && confirm.value !== password.value) return 'The two passwords differ'
  return ''
})

async function finish() {
  if (pending.value) return
  error.value = ''
  if (!usePassword.value && !useGithub.value) {
    error.value = 'Choose at least one way to sign in'
    return
  }
  if (useGithub.value && !githubReady.value) {
    error.value = 'Create the GitHub app first, or use an existing OAuth App'
    return
  }
  if (usePassword.value && password.value !== confirm.value) {
    error.value = 'The two passwords differ'
    return
  }
  pending.value = true
  try {
    const { redirect } = await $fetch<SetupFinish>('/api/setup/finish', {
      method: 'POST',
      body: {
        password: usePassword.value ? password.value : null,
        github: !useGithub.value
          ? null
          : githubMode.value === 'create' ? { created: true } : { clientId: clientId.value, clientSecret: clientSecret.value },
      },
    })
    // GitHub's page or the dashboard: a full navigation either way.
    window.location.assign(redirect)
  }
  catch (failure) {
    error.value = errorMessage(failure)
    pending.value = false
  }
}

async function copy(value: string) {
  await navigator.clipboard.writeText(value)
  copied.value = value
  setTimeout(() => {
    if (copied.value === value) copied.value = ''
  }, 2000)
}
</script>

<template>
  <div class="w-full max-w-[34rem]">
    <div class="text-center">
      <AppWordmark class="mb-7 text-[2rem] sm:mb-9 sm:text-[2.25rem]" />
    </div>

    <div class="setup-panel">
      <LoadState v-if="!state" :error="loadError" @retry="load" />

      <form v-else-if="step === 'code'" @submit.prevent="unlock">
        <p class="text-sm font-semibold text-cobalt">
          Step 1 of 2
        </p>
        <h1 class="mt-1 text-[1.875rem] sm:text-[2rem]">
          Set up ownroot
        </h1>
        <p class="mt-3 text-[15px] leading-relaxed text-slate">
          To prove this server is yours, enter the setup code it printed when it started.
          On the server, run:
        </p>
        <pre class="mt-3 overflow-x-auto rounded-xl bg-paper px-4 py-3 font-mono text-sm text-ink">docker compose logs app | grep "setup code"</pre>

        <label class="field-label mt-6" for="setup-code">Setup code</label>
        <input
          id="setup-code"
          v-model="code"
          class="field h-[3.125rem] font-mono tracking-widest uppercase"
          placeholder="XXXX-XXXX-XXXX"
          autocomplete="one-time-code"
          autocapitalize="characters"
          spellcheck="false"
          required
          :readonly="pending"
          :aria-invalid="!!error"
          :aria-describedby="error ? 'setup-error' : undefined"
          @input="error = ''"
        >
        <p v-if="error" id="setup-error" role="alert" class="feedback">
          {{ error }}
        </p>
        <button type="submit" class="button button-primary mt-5 h-12 w-full text-[15px]" :disabled="pending">
          {{ pending ? 'Checking…' : 'Continue' }}
          <AppIcon :name="pending ? 'refresh' : 'arrow'" :class="{ 'animate-spin': pending }" />
        </button>
      </form>

      <form v-else @submit.prevent="finish">
        <p class="text-sm font-semibold text-cobalt">
          Step 2 of 2
        </p>
        <h1 class="mt-1 text-[1.875rem] sm:text-[2rem]">
          How will you sign in?
        </h1>
        <p class="mt-3 text-[15px] leading-relaxed text-slate">
          Pick one or both. A password also works when GitHub is down or the server has no internet access.
        </p>

        <fieldset class="method mt-6" :class="{ 'method-on': usePassword }">
          <legend class="sr-only">
            Admin password
          </legend>
          <label class="flex cursor-pointer items-center gap-3 font-semibold">
            <input v-model="usePassword" type="checkbox" class="size-5 accent-cobalt">
            <AppIcon name="lock" class="text-cobalt" /> Admin password
          </label>
          <div v-if="usePassword" class="mt-4 space-y-4">
            <div>
              <label class="field-label" for="new-password">Password</label>
              <div class="relative">
                <input
                  id="new-password"
                  v-model="password"
                  :type="visible ? 'text' : 'password'"
                  autocomplete="new-password"
                  class="field pr-12"
                  :minlength="MIN_PASSWORD_LENGTH"
                  required
                  :readonly="pending"
                  aria-describedby="password-hint"
                >
                <button type="button" class="icon-button absolute top-1/2 right-1 -translate-y-1/2" :aria-label="visible ? 'Hide password' : 'Show password'" @click="visible = !visible">
                  <AppIcon :name="visible ? 'hide' : 'eye'" class="size-5" />
                </button>
              </div>
            </div>
            <div>
              <label class="field-label" for="confirm-password">Same password again</label>
              <input id="confirm-password" v-model="confirm" :type="visible ? 'text' : 'password'" autocomplete="new-password" class="field" required :readonly="pending" :aria-invalid="!!confirm && confirm !== password">
            </div>
            <div v-if="password" class="flex items-center gap-3" aria-hidden="true">
              <div class="flex flex-1 gap-1">
                <span v-for="n in 4" :key="n" class="h-1.5 flex-1 rounded-full" :class="n <= strength.filled ? `meter-${strength.level}` : 'bg-line'" />
              </div>
              <span class="text-sm font-semibold text-ink tabular-nums">{{ strength.label }} · {{ strength.bits }} bits</span>
            </div>
            <p id="password-hint" class="text-sm text-slate" aria-live="polite">
              <template v-if="passwordHint">
                {{ passwordHint }}
              </template>
              <template v-else-if="password">
                Strength: {{ strength.label.toLowerCase() }}, about {{ strength.bits }} bits of randomness.
                <template v-if="password === generated">
                  Save it in your password manager before you finish.
                </template>
              </template>
              <template v-else>
                At least {{ MIN_PASSWORD_LENGTH }} characters, or let ownroot make one.
              </template>
            </p>

            <button v-if="!showGenerator" type="button" class="button button-quiet min-h-10 text-sm" @click="openGenerator">
              <AppIcon name="refresh" /> Generate a strong password
            </button>
            <div v-else class="rounded-xl border border-line bg-white p-4">
              <div class="flex items-center gap-2">
                <code class="min-w-0 flex-1 rounded-lg bg-paper px-3 py-2 font-mono text-[15px] break-all text-ink">{{ generated }}</code>
                <button type="button" class="icon-button" aria-label="Make another password" @click="generate">
                  <AppIcon name="refresh" class="size-5" />
                </button>
                <button type="button" class="icon-button" aria-label="Copy the password" @click="copy(generated)">
                  <AppIcon :name="copied === generated ? 'check' : 'copy'" class="size-5" />
                </button>
              </div>
              <label class="mt-4 flex items-center justify-between text-sm font-semibold" for="generator-length">
                Length <span class="tabular-nums text-slate">{{ generator.length }} characters</span>
              </label>
              <input id="generator-length" v-model.number="generator.length" type="range" :min="MIN_GENERATED_LENGTH" :max="MAX_GENERATED_LENGTH" class="mt-2 w-full accent-cobalt">
              <div class="mt-3 grid grid-cols-2 gap-2 text-sm">
                <label class="flex items-center gap-2"><input v-model="generator.upper" type="checkbox" class="size-4 accent-cobalt"> Capital letters</label>
                <label class="flex items-center gap-2"><input v-model="generator.digits" type="checkbox" class="size-4 accent-cobalt"> Digits</label>
                <label class="flex items-center gap-2"><input v-model="generator.symbols" type="checkbox" class="size-4 accent-cobalt"> Symbols</label>
                <label class="flex items-center gap-2"><input v-model="generator.avoidLookalikes" type="checkbox" class="size-4 accent-cobalt"> No look-alikes (0 O 1 l)</label>
              </div>
              <p class="mt-3 text-xs leading-relaxed text-slate">
                Made in your browser with its secure random generator. It is sent to the server only when you finish setup.
              </p>
            </div>
          </div>
        </fieldset>

        <fieldset class="method mt-3" :class="{ 'method-on': useGithub }">
          <legend class="sr-only">
            GitHub
          </legend>
          <label class="flex cursor-pointer items-center gap-3 font-semibold">
            <input v-model="useGithub" type="checkbox" class="size-5 accent-cobalt">
            <GithubMark class="text-ink" /> Sign in with GitHub
          </label>
          <div v-if="useGithub" class="mt-4 space-y-4 text-[15px]">
            <template v-if="githubMode === 'create'">
              <div v-if="state.githubApp" class="flex items-start gap-3 rounded-xl border border-[#b6e3d0] bg-[#effaf5] p-3">
                <AppIcon name="check" class="mt-0.5 text-ok" />
                <p class="leading-relaxed">
                  <strong>{{ state.githubApp.name }}</strong> is ready.
                  <span class="text-slate">Finish setup, then authorize it on GitHub with your account.</span>
                </p>
              </div>
              <template v-else>
                <p class="leading-relaxed text-slate">
                  ownroot prepares a private GitHub app for this server, with the right addresses already filled in.
                  You only click <strong class="text-ink">Create GitHub App</strong> on GitHub; it asks for no permission.
                </p>
                <button type="button" class="button button-quiet min-h-11 w-full" :disabled="pending" @click="createGithubApp">
                  <GithubMark /> {{ waitingForGithub ? 'Open GitHub again' : 'Create the GitHub app' }}
                </button>
                <p v-if="waitingForGithub" class="flex items-center gap-2 text-sm text-slate" role="status">
                  <AppIcon name="refresh" class="size-4 animate-spin" /> Waiting for GitHub. Create the app in the new tab, then come back here.
                </p>
              </template>
              <button type="button" class="text-sm text-slate underline underline-offset-4 hover:text-cobalt" @click="githubMode = 'manual'">
                I already have an OAuth App
              </button>
            </template>

            <template v-else>
              <ol class="list-decimal space-y-3 pl-5 leading-relaxed text-slate">
                <li>
                  In your GitHub OAuth App (<code class="text-ink">github.com/settings/developers</code>), set these two addresses:
                  <dl class="mt-2 space-y-2">
                    <div v-for="item in [{ label: 'Homepage URL', value: state.homepageUrl }, { label: 'Authorization callback URL', value: state.githubCallbackUrl }]" :key="item.label">
                      <dt class="text-sm font-semibold text-ink">
                        {{ item.label }}
                      </dt>
                      <dd class="flex items-center gap-2">
                        <code class="min-w-0 flex-1 rounded-lg bg-paper px-3 py-2 text-sm break-all text-ink">{{ item.value }}</code>
                        <button type="button" class="icon-button" :aria-label="`Copy ${item.label}`" @click="copy(item.value)">
                          <AppIcon :name="copied === item.value ? 'check' : 'copy'" class="size-5" />
                        </button>
                      </dd>
                    </div>
                  </dl>
                </li>
                <li>Copy its client ID and a client secret below.</li>
              </ol>
              <div>
                <label class="field-label" for="client-id">Client ID</label>
                <input id="client-id" v-model="clientId" class="field font-mono" autocomplete="off" autocapitalize="none" spellcheck="false" required :readonly="pending">
              </div>
              <div>
                <label class="field-label" for="client-secret">Client secret</label>
                <input id="client-secret" v-model="clientSecret" type="password" class="field font-mono" autocomplete="off" spellcheck="false" required :readonly="pending">
              </div>
              <button type="button" class="text-sm text-slate underline underline-offset-4 hover:text-cobalt" @click="githubMode = 'create'">
                Let ownroot create the app instead
              </button>
            </template>

            <p class="text-sm leading-relaxed text-slate">
              The GitHub account you authorize becomes the only one allowed to sign in. GitHub only shares your public profile.
            </p>
          </div>
        </fieldset>

        <p v-if="error" role="alert" class="feedback">
          {{ error }}
        </p>
        <button type="submit" class="button button-primary mt-6 h-12 w-full text-[15px]" :disabled="pending || (!usePassword && !useGithub)">
          <template v-if="pending">
            Saving… <AppIcon name="refresh" class="animate-spin" />
          </template>
          <template v-else-if="useGithub">
            Continue on GitHub <GithubMark />
          </template>
          <template v-else>
            Finish setup <AppIcon name="arrow" />
          </template>
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
.setup-panel {
  background: rgb(255 255 255 / 97%);
  border: 1px solid white;
  border-radius: 24px;
  padding: clamp(1.75rem, 5vw, 2.5rem) clamp(1.25rem, 5vw, 2.5rem);
  box-shadow: 0 24px 70px -12px #16366535, 0 4px 12px #1738780a, 0 0 0 1px #223a6f08;
}
.method {
  /* A fieldset is min-content wide by default: long URLs would push it out. */
  min-width: 0;
  border: 1px solid var(--color-line);
  border-radius: 16px;
  padding: 1rem 1.125rem;
  transition: border-color .15s, background-color .15s;
}
.meter-weak { background: var(--color-danger); }
.meter-fair { background: #d97706; }
.meter-strong { background: var(--color-cobalt); }
.meter-excellent { background: var(--color-ok); }
.method-on {
  border-color: #b9c9f7;
  background: #f7f9ff;
}
</style>
