<script setup lang="ts">
import type { SlipUpload } from "~/composables/useSlipUpload";

defineProps<{ upload: SlipUpload }>();
</script>

<template>
  <UiButton v-if="upload.status.value !== 'failed'" variant="primary" loading loading-text="กำลังอัปโหลดสลิป" />
  <template v-else>
    <UiButton @click="upload.later">ไว้แนบทีหลัง</UiButton>
    <UiButton variant="primary" icon="mdi-refresh" @click="upload.retry">ลองอัปโหลดอีกครั้ง</UiButton>
  </template>
</template>
