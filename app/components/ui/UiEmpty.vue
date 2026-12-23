<script setup lang="ts">
defineProps<{ title: string; text?: string; icon?: string }>();
</script>

<template>
  <div class="rbc-empty">
    <v-icon v-if="icon" :icon="icon" size="32" class="rbc-muted" />
    <h3>{{ title }}</h3>
    <p v-if="text">{{ text }}</p>
    <slot />
  </div>
</template>
