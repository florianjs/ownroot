<template>
  <main class="landscape relative grid min-h-dvh place-items-center px-4 py-10">
    <svg class="absolute top-[30%] left-[16%] hidden w-[8%] text-[#415984] lg:block" viewBox="0 0 120 62" fill="currentColor" aria-hidden="true">
      <path d="M3 32q7-1 10 5 1-6 9-7-7 2-9 10-4-7-10-8M35 10q8 1 10 6 3-4 9-3-6 1-9 6-4-7-10-9M71 33q7-2 12 4 0-5 9-8-7 4-9 11-4-7-12-7M59 55q5-2 8 2 1-3 6-4-4 2-6 6-3-4-8-4M108 3q4 0 6 3 2-2 6-1-4 0-6 3-2-4-6-5" />
    </svg>
    <slot />
  </main>
</template>

<style scoped>
.landscape {
  background: #e7efff url('/ranges.webp') center / 100% 100% no-repeat;
}
@media (max-aspect-ratio: 6/5) {
  .landscape { background-size: 125vh 100%; }
}
</style>
