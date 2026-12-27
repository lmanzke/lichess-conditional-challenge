<template>
  <svg class="panel-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="paths[name]" /></svg>
</template>

<script setup lang="ts">
const paths = {
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  match: 'M5 12.5l4.5 4.5L19 7.5',
  declined: 'M6 6l12 12M18 6L6 18',
  skipped: 'M6 12h12',
} as const;

defineProps<{ name: keyof typeof paths }>();
</script>
