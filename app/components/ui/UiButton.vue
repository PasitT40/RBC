<script setup lang="ts">
import { NuxtLink } from "#components";
import type { RouteLocationRaw } from "vue-router";

const props = withDefaults(defineProps<{
  variant?: "default" | "primary" | "accent" | "ghost" | "danger";
  size?: "md" | "sm";
  icon?: string;
  /** ปุ่มที่มีแต่ไอคอน ต้องใส่ aria-label เสมอ */
  iconOnly?: boolean;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  to?: RouteLocationRaw;
}>(), { variant: "default", size: "md", icon: undefined, loadingText: "", to: undefined });

</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    v-bind="to ? { to } : { type: 'button', disabled: props.disabled || props.loading }"
    :class="['rbc-btn', variant !== 'default' && `rbc-btn--${variant}`, size === 'sm' && 'rbc-btn--sm', iconOnly && 'rbc-btn--icon']"
    :aria-busy="loading || undefined"
  >
    <span v-if="loading" class="rbc-spin" aria-hidden="true" />
    <v-icon v-else-if="icon" :icon="icon" :size="iconOnly ? 20 : 17" />
    <template v-if="loading && loadingText">{{ loadingText }}</template>
    <slot v-else />
  </component>
</template>
