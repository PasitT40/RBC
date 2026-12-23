<script setup lang="ts">
import type { ImageConstraint } from "~/composables/useImageUpload";

/** ปุ่มเลือกรูปเดียว ย่อและครอบตามขนาดที่กำหนดก่อนส่งไฟล์ออกไป */
const props = defineProps<{ text: string; label: string; constraint: ImageConstraint; disabled?: boolean }>();
const emit = defineEmits<{ (e: "picked", file: File): void }>();

const { processImage, toProcessedFile } = useImageUpload();
const isProcessing = ref(false);
const error = ref("");
const warning = ref("");

const onPick = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // ล้างค่าเพื่อให้เลือกไฟล์เดิมซ้ำได้
  input.value = "";
  if (!file || isProcessing.value) return;
  error.value = "";
  warning.value = "";
  isProcessing.value = true;
  try {
    const result = await processImage(file, props.constraint);
    if (!result.ok || !result.blob) {
      error.value = result.error ?? "ประมวลผลรูปภาพไม่สำเร็จ";
      return;
    }
    warning.value = result.warning ?? "";
    emit("picked", toProcessedFile(file, result.blob));
  } finally {
    isProcessing.value = false;
  }
};
</script>

<template>
  <div class="pick">
    <label :class="['rbc-btn', (disabled || isProcessing) && 'pick--off']">
      <span v-if="isProcessing" class="rbc-spin" aria-hidden="true" /><v-icon v-else icon="mdi-image-plus" size="17" />{{ isProcessing ? "กำลังย่อรูป" : text }}
      <input type="file" accept="image/png,image/jpeg,image/webp" :aria-label="label" :disabled="disabled || isProcessing" @change="onPick">
    </label>
    <div v-if="error" class="rbc-errmsg" role="alert">{{ error }}</div>
    <div v-else-if="warning" class="rbc-hint" role="status">{{ warning }}</div>
  </div>
</template>

<style scoped>
.pick { display: grid; gap: 4px; }
.pick label { position: relative; width: max-content; }
.pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 0; }
.pick label:focus-within { outline: 2px solid var(--rbc-focus); outline-offset: 2px; }
.pick--off { opacity: .6; }
.pick--off input { cursor: default; }
</style>
