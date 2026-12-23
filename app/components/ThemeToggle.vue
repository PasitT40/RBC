<script setup lang="ts">
import { useThemeMode } from "~/composables/useThemeMode";

const { isDark, toggle } = useThemeMode();
const label = computed(() => (isDark.value ? "เปลี่ยนเป็นธีมสว่าง" : "เปลี่ยนเป็นธีมมืด"));
</script>

<template>
  <button type="button" class="rbc-icon-btn" :aria-label="label" :title="label" @click="toggle()">
    <v-icon size="20">{{ isDark ? "mdi-weather-sunny" : "mdi-weather-night" }}</v-icon>
  </button>
</template>
