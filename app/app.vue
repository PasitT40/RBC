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
      color="#f5962f"
      height="3"
      absolute
      location="top"
    />

    <VOverlay
      :model-value="isBlocking"
      persistent
      class="d-flex align-center justify-center"
      scrim="var(--rbc-overlay-scrim)"
    >
      <div class="tw:flex tw:min-w-[220px] tw:flex-col tw:items-center tw:gap-4 tw:rounded-2xl tw:px-8 tw:py-7 tw:shadow-xl"
        style="background: var(--rbc-surface)">
        <VProgressCircular
          indeterminate
          color="#f5962f"
          size="54"
          width="5"
        />
        <div class="tw:text-sm tw:font-semibold tw:text-slate-700">{{ message }}</div>
      </div>
    </VOverlay>

    <VMain>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </VMain>
  </VApp>
</template>
