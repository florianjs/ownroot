<script setup lang="ts">
import type { AuthStatus } from '#shared/types/api'

definePageMeta({ layout: 'bare' })

const route = useRoute()
const status = ref<AuthStatus | null>(null)
onMounted(async () => {
  status.value = await $fetch<AuthStatus>('/api/auth/me')
})
const methods = computed(() => status.value?.methods ?? { password: false, github: false })

const password = ref('')
const error = ref(githubErrorMessage(route.query.error))
const pending = ref(false)
const visible = ref(false)

async function signIn() {
  if (pending.value) return
  pending.value = true
  visible.value = false
  error.value = ''
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: { password: password.value } })
    await navigateTo('/')
  }
  catch (failure) {
    error.value = errorMessage(failure)
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="w-full max-w-[26.5rem] text-center">
    <AppWordmark class="mb-7 text-[2rem] sm:mb-9 sm:text-[2.25rem]" />
    <form class="login-panel" @submit.prevent="signIn">
      <h1 class="text-[1.875rem] sm:text-[2rem]">
        Welcome back
      </h1>
      <p class="mt-2 text-[15px] text-slate">
        Sign in to manage your DNS resolver.
      </p>

      <a v-if="methods.github" href="/api/auth/github" class="button button-primary mt-8 h-12 w-full text-[15px]" @click="error = ''">
        <GithubMark /> Sign in with GitHub
      </a>
      <p v-if="error && !methods.password" role="alert" class="feedback">
        {{ error }}
      </p>

      <p v-if="methods.github && methods.password" class="mt-6 flex items-center gap-3 text-sm text-slate before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
        or
      </p>

      <div v-if="methods.password" :class="methods.github ? 'mt-4 text-left' : 'mt-8 text-left'">
        <label class="field-label" for="password">Admin password</label>
        <div class="relative">
          <AppIcon name="lock" class="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-slate" />
          <input
            id="password"
            v-model="password"
            :type="visible ? 'text' : 'password'"
            name="password"
            autocomplete="current-password"
            placeholder="Enter your password"
            required
            :readonly="pending"
            :aria-invalid="!!error"
            :aria-describedby="error ? 'login-error' : undefined"
            class="field h-[3.125rem] pr-12 pl-11"
            @input="error = ''"
          >
          <button type="button" class="icon-button absolute top-1/2 right-1 -translate-y-1/2" :aria-label="visible ? 'Hide password' : 'Show password'" :disabled="pending" @click="visible = !visible">
            <AppIcon :name="visible ? 'hide' : 'eye'" class="size-5" />
          </button>
        </div>
        <p v-if="error" id="login-error" role="alert" class="feedback">
          {{ error }}
        </p>
      </div>

      <button v-if="methods.password" type="submit" class="button mt-5 h-12 w-full text-[15px]" :class="methods.github ? 'button-quiet' : 'button-primary'" :disabled="pending">
        {{ pending ? 'Signing in…' : 'Sign in' }}
        <AppIcon :name="pending ? 'refresh' : 'arrow'" :class="{ 'animate-spin': pending }" />
      </button>

      <details v-if="methods.password" class="mt-7 border-t border-line pt-4 text-slate">
        <summary class="disclosure min-h-10 justify-center hover:text-cobalt">
          <AppIcon name="help" class="size-4" />
          Forgot your password?
          <AppIcon name="chevron" class="size-4" />
        </summary>
        <p class="px-1 pt-2 pb-3 text-sm leading-relaxed">
          On your ownroot server, run <code class="break-all text-ink">docker compose exec app rm /data/auth.json</code>
          then <code class="break-all text-ink">docker compose restart app</code>. The setup wizard opens again; your devices and rules are kept.
          Older installs keep it in <code>.env</code> as <code class="break-all text-ink">NUXT_ADMIN_PASSWORD</code>.
        </p>
      </details>
    </form>
  </div>
</template>

<style scoped>
.login-panel {
  background: rgb(255 255 255 / 97%);
  border: 1px solid white;
  border-radius: 24px;
  padding: clamp(1.75rem, 5vw, 2.5rem) clamp(1.25rem, 5vw, 2.5rem) 1.5rem;
  box-shadow: 0 24px 70px -12px #16366535, 0 4px 12px #1738780a, 0 0 0 1px #223a6f08;
}
</style>
