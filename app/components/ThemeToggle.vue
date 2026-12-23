<script setup lang="ts">
import { useThemeMode } from "~/composables/useThemeMode";

const { isDark, toggle } = useThemeMode();
const label = computed(() => (isDark.value ? "เปลี่ยนเป็นธีมสว่าง" : "เปลี่ยนเป็นธีมมืด"));
</script>

<template>
  <UiButton variant="ghost" icon-only :icon="isDark ? 'mdi-white-balance-sunny' : 'mdi-weather-night'" :aria-label="label" :title="label" @click="toggle()" />
</template>
