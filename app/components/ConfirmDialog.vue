<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    text?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: "danger" | "primary";
    loading?: boolean;
  }>(),
  { text: "", confirmLabel: "ยืนยัน", cancelLabel: "ไม่ใช่ตอนนี้", tone: "danger", loading: false },
);

const emit = defineEmits<{ (e: "confirm" | "cancel"): void }>();
</script>

<template>
  <!-- โฟกัสที่ปุ่มยกเลิกก่อน กด Enter พลาดจะได้ไม่ลบข้อมูล -->
  <UiDialog :model-value="modelValue" :title="title" :busy="loading" role="alertdialog" initial-focus="[data-cancel]" @close="emit('cancel')">
    <div class="confirm-text"><slot>{{ text }}</slot></div>
    <template #footer>
      <UiButton data-cancel :disabled="loading" @click="emit('cancel')">{{ cancelLabel }}</UiButton>
      <UiButton :variant="tone" :loading="loading" @click="emit('confirm')">{{ confirmLabel }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.confirm-text {
  line-height: 1.75;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
</style>
