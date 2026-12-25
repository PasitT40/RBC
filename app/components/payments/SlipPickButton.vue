<script setup lang="ts">
withDefaults(defineProps<{ icon?: string; small?: boolean; disabled?: boolean }>(), { icon: "" });
const emit = defineEmits<{ (e: "pick", file: File): void }>();

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const toast = useAppToast();

const canDecode = (file: File) => new Promise<boolean>((resolve) => {
  const url = URL.createObjectURL(file);
  const image = new Image();
  const finish = (isReadable: boolean) => { URL.revokeObjectURL(url); resolve(isReadable); };
  image.onload = () => finish(true);
  image.onerror = () => finish(false);
  image.src = url;
});

const onChange = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // เลือกไฟล์เดิมซ้ำต้องทำงานอีกครั้ง
  input.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) return toast.error("ไฟล์นี้ไม่ใช่รูปภาพ เลือกรูปสลิปอีกครั้ง");
  if (file.size > MAX_FILE_BYTES) return toast.error("รูปใหญ่เกิน 10 MB เลือกรูปที่เล็กกว่านี้");
  if (!(await canDecode(file))) return toast.error(new Error("Slip image cannot be read"));
  emit("pick", file);
};
</script>

<template>
  <!-- ไม่ใส่ capture เพราะสลิปมักเป็นรูปที่บันทึกจากแชต -->
  <label :class="['rbc-btn slip-pick', small && 'rbc-btn--sm']" :aria-disabled="disabled || undefined">
    <v-icon v-if="icon" :icon="icon" size="17" /><slot />
    <input type="file" accept="image/*" class="rbc-sr" :disabled="disabled" @change="onChange">
  </label>
</template>

<style scoped>
.slip-pick { position: relative; font-weight: 500; }
.slip-pick:focus-within { outline: 2px solid var(--rbc-focus); outline-offset: 2px; }
</style>
