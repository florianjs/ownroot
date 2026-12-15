<script setup lang="ts">
defineProps<{ error: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="sheet panel flex flex-wrap items-center gap-3 text-sm">
    <template v-if="error">
      <AppIcon name="alert" class="text-danger" />
      <p role="alert" class="text-danger">
        {{ error }}
      </p>
      <button class="button button-quiet ml-auto" type="button" @click="$emit('retry')">
        Try again
      </button>
    </template>
    <template v-else>
      <AppIcon name="refresh" class="animate-spin text-cobalt" />
      <p role="status" class="text-slate">
        Loading…
      </p>
    </template>
  </div>
</template>
