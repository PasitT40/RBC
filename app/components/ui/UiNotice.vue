<script setup lang="ts">
const props = withDefaults(defineProps<{ tone?: "neutral" | "info" | "warn" | "danger"; icon?: string }>(), { tone: "neutral", icon: "" });
const ICONS = { neutral: "mdi-information-outline", info: "mdi-information-outline", warn: "mdi-alert-outline", danger: "mdi-alert-circle-outline" };
const iconName = computed(() => props.icon || ICONS[props.tone]);
</script>

<template>
  <div :class="['rbc-note', tone !== 'neutral' && `rbc-note--${tone}`]" :role="tone === 'danger' ? 'alert' : 'status'">
    <v-icon :icon="iconName" size="20" />
    <div><slot /></div>
    <div v-if="$slots.actions" class="rbc-note__actions"><slot name="actions" /></div>
  </div>
</template>
