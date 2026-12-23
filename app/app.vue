<script setup lang="ts">
import { useThemeMode } from "~/composables/useThemeMode";

const { isLoading, isBlocking, message } = useGlobalLoading();
const { initThemeMode } = useThemeMode();
initThemeMode();
</script>

<template>
  <VApp>
    <VProgressLinear
      :active="isLoading"
      :indeterminate="isLoading"
      color="primary"
      height="3"
      absolute
      location="top"
    />

    <VOverlay
      :model-value="isBlocking"
      persistent
      class="d-flex align-center justify-center"
      scrim="var(--rbc-scrim)"
    >
      <div class="rbc-busy" role="status">
        <span class="rbc-spin" aria-hidden="true" />
        <span>{{ message }}</span>
      </div>
    </VOverlay>

    <VMain>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </VMain>
  </VApp>
</template>
