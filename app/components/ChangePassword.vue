<script setup lang="ts">
import type { AuthStatus } from '#shared/types/api'

const emit = defineEmits<{ dismiss: [] }>()
const api = useApi()
const dialog = ref<HTMLDialogElement | null>(null)
const hasPassword = ref(true)
const current = ref('')
const password = ref('')
const pending = ref(false)
const error = ref('')
const done = ref(false)

onMounted(async () => {
  dialog.value?.showModal()
  try {
    hasPassword.value = (await api<AuthStatus>('/api/auth/me')).methods.password
  }
  catch {
    // Keep asking for the current password: the server checks anyway.
  }
})
onBeforeUnmount(() => dialog.value?.close())

async function save() {
  pending.value = true
  error.value = ''
  try {
    await api('/api/account/password', { method: 'POST', body: { current: current.value, password: password.value } })
    done.value = true
    current.value = ''
    password.value = ''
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
  <dialog
    ref="dialog"
    aria-labelledby="password-title"
    class="sheet panel fixed m-auto w-[min(26rem,90vw)] text-ink backdrop:bg-ink/35 backdrop:backdrop-blur-xs"
    @cancel.prevent="!pending && dialog?.close()"
    @close="emit('dismiss')"
  >
    <h2 id="password-title">
      {{ hasPassword ? 'Change password' : 'Set a password' }}
    </h2>

    <template v-if="done">
      <p class="description" role="status">
        Password saved. Every other browser is signed out; this one stays signed in.
      </p>
      <div class="mt-6 flex justify-end">
        <button type="button" class="button button-primary" autofocus @click="dialog?.close()">
          Done
        </button>
      </div>
    </template>

    <form v-else @submit.prevent="save">
      <p class="description">
        Saving signs out every other browser where you are signed in.
      </p>
      <template v-if="hasPassword">
        <label class="field-label mt-5" for="current-password">Current password</label>
        <input
          id="current-password"
          v-model="current"
          type="password"
          autocomplete="current-password"
          required
          :readonly="pending"
          class="field h-12"
          @input="error = ''"
        >
      </template>
      <label class="field-label mt-4" for="new-password">New password</label>
      <input
        id="new-password"
        v-model="password"
        type="password"
        autocomplete="new-password"
        minlength="12"
        required
        :readonly="pending"
        aria-describedby="new-password-hint"
        class="field h-12"
        @input="error = ''"
      >
      <p id="new-password-hint" class="mt-2 text-sm text-slate">
        At least 12 characters.
      </p>
      <p v-if="error" role="alert" class="feedback">
        {{ error }}
      </p>
      <div class="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" class="button button-quiet" :disabled="pending" @click="dialog?.close()">
          Cancel
        </button>
        <button type="submit" class="button button-primary" :disabled="pending">
          {{ pending ? 'Saving…' : 'Save password' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
