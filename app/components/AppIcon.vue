<script setup lang="ts">
const paths = {
  overview: 'M3 4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM14 4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1zM3 15a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM14 15a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1z',
  devices: 'M11 16H4q-2 0-2-2V5q0-2 2-2h13q2 0 2 2v1M6 20h5m-2-4v4M14 10q0-1 1-1h6q1 0 1 1v10q0 1-1 1h-6q-1 0-1-1zM18 18h.01',
  rules: 'M3 7h3m6 0h9M3 17h9m6 0h3M6 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  logout: 'M10 3H5a2 2 0 0 0-2 2v14q0 2 2 2h5m6-14 5 5-5 5M21 12H9',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  chevron: 'm6 9 6 6 6-6',
  lock: 'M5 10h14q1.5 0 1.5 2v7q0 2-2 2h-13q-2 0-2-2v-7Q3.5 10 5 10M7 10V7a5 5 0 0 1 10 0v3M12 14v3',
  eye: 'M2 12Q5.5 4.5 12 4.5T22 12Q18.5 19.5 12 19.5T2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  hide: 'm3 3 18 18M6 6.5Q3 9 2 12q5.5 10 14 6.8M10 4.7Q18 3 22 12q-.8 2-2.8 4M10 10a3 3 0 0 0 4 4',
  help: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3h.01',
  shield: 'M12 2q-5 3-9 3v6q0 7 9 11 9-4 9-11V5q-4 0-9-3Zm-4 10 3 3 5-6',
  refresh: 'M21 3v6h-6M3 21v-6h6M21 9a9.5 9.5 0 0 0-17-2m-1 8a9.5 9.5 0 0 0 17 2',
  clock: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 6v6l4 2',
  database: 'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0M3 6v12a9 3.5 0 1 0 18 0V6M3 12a9 3.5 0 1 0 18 0',
  activity: 'M2 12h5l3-9 4 18 3-9h5',
  plus: 'M12 4v16M4 12h16',
  check: 'm4 12 5 5 11-11',
  copy: 'M9 11q0-2 2-2h8q2 0 2 2v8q0 2-2 2h-8q-2 0-2-2zM5 15q-2 0-2-2V5q0-2 2-2h8q2 0 2 2',
  download: 'M12 3v12m-5-5 5 5 5-5M3 16v3q0 2 2 2h14q2 0 2-2v-3',
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 13q0 2 2 2h8q2 0 2-2l1-13M10 10v7m4-7v7',
  block: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M5 5l14 14',
  globe: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M2 12h20M12 2q4 4.5 4 10t-4 10q-4-4.5-4-10t4-10',
  network: 'M9 3h6v6H9zM3 16h6v5H3zM15 16h6v5h-6zM12 9v4M6 16v-3h12v3',
  alert: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 7v6m0 4h.01',
}

defineProps<{ name: keyof typeof paths }>()
</script>

<template>
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">
    <path :d="paths[name]" />
  </svg>
</template>
