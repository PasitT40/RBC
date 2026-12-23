<script setup lang="ts">
import { NuxtLink } from "#components";
import type { RouteLocationRaw } from "vue-router";

defineProps<{ icon: string; label: string; sub?: string; danger?: boolean; disabled?: boolean; to?: RouteLocationRaw }>();
</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    v-bind="to ? { to } : { type: 'button', disabled }"
    :class="['rbc-menu__item', danger && !disabled && 'rbc-menu__item--danger']"
  >
    <v-icon :icon="icon" size="20" />
    <span>{{ label }}<small v-if="sub">{{ sub }}</small></span>
  </component>
</template>
