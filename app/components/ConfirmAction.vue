<script setup lang="ts">
defineProps<{ title: string, label: string, pending: boolean, error: string }>()
const emit = defineEmits<{ confirm: [], dismiss: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog
    ref="dialog"
    aria-labelledby="confirm-title"
    aria-describedby="confirm-description"
    class="sheet panel fixed m-auto w-[min(26rem,90vw)] text-ink backdrop:bg-ink/35 backdrop:backdrop-blur-xs"
    @cancel.prevent="!pending && dialog?.close()"
    @close="emit('dismiss')"
  >
    <h2 id="confirm-title">
      {{ title }}
    </h2>
    <p id="confirm-description" class="description wrap-anywhere">
      <slot />
    </p>
    <p v-if="error" role="alert" class="feedback">
      {{ error }}
    </p>
    <div class="mt-6 flex flex-wrap justify-end gap-3">
      <button type="button" class="button button-quiet" autofocus :disabled="pending" @click="dialog?.close()">
        Cancel
      </button>
      <button type="button" class="button button-danger" :disabled="pending" @click="emit('confirm')">
        {{ pending ? 'Working…' : label }}
      </button>
    </div>
  </dialog>
</template>
