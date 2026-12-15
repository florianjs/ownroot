<script setup lang="ts">
import type { DeviceView } from '#shared/types/api'

const props = defineProps<{ device: DeviceView }>()
defineEmits<{ remove: [] }>()
const visible = ref(false)
const copied = ref(false)
const manualCopy = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function copyUrl() {
  if (!props.device.dohUrl) return
  try {
    await navigator.clipboard.writeText(props.device.dohUrl)
    manualCopy.value = false
    copied.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (copied.value = false), 2500)
  }
  catch {
    visible.value = true
    manualCopy.value = true
  }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <li class="list-row flex-wrap">
    <div class="min-w-0 flex-1 basis-44">
      <h3 class="font-semibold wrap-anywhere">
        {{ device.name }}
      </h3>
      <p class="mt-1 text-sm text-slate">
        Added {{ formatDate(device.createdAt) }}
      </p>
    </div>

    <div v-if="device.dohUrl" class="flex flex-wrap items-center gap-1 max-md:order-2 max-md:w-full">
      <button class="button button-quiet max-sm:px-3" type="button" aria-live="polite" @click="copyUrl">
        <AppIcon :name="copied ? 'check' : 'copy'" />
        <span v-if="copied">Copied</span>
        <span v-else>Copy<span class="max-sm:sr-only"> address</span></span>
      </button>
      <button
        type="button"
        class="icon-button"
        :aria-expanded="visible"
        :aria-label="visible ? 'Hide address' : 'Show address'"
        :title="visible ? 'Hide address' : 'Show address'"
        @click="visible = !visible; manualCopy = false"
      >
        <AppIcon :name="visible ? 'hide' : 'eye'" />
      </button>
      <a class="button text-cobalt hover:bg-paper max-md:ml-auto max-sm:px-1.5" :href="'/api/devices/' + device.id + '/profile'" download>
        <AppIcon name="download" class="max-[360px]:hidden" /> Apple profile
      </a>
    </div>
    <button class="icon-button hover:bg-red-50 hover:text-danger" type="button" :aria-label="'Remove ' + device.name" title="Remove device" @click="$emit('remove')">
      <AppIcon name="trash" />
    </button>

    <div v-if="visible && device.dohUrl" class="order-last w-full">
      <p v-if="manualCopy" role="status" class="mb-2 text-sm text-slate">
        Clipboard unavailable. Select the address below and copy it manually.
      </p>
      <code class="block rounded-xl bg-paper p-3 text-sm break-all select-all">{{ device.dohUrl }}</code>
    </div>
  </li>
</template>
