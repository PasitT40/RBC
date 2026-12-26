<script setup lang="ts">
/** ค่าใช้จ่ายที่ร้านจ่ายเอง ใส่ได้ทุกวิธีรับเงิน ไม่เปลี่ยนยอดเงินเข้าบัญชี */
withDefaults(defineProps<{ modelValue: string; error?: string; hint?: string }>(), { error: "", hint: "เช่น ค่าส่ง + ค่าน้ำมัน หักจากกำไร" });
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
</script>

<template>
  <UiField v-slot="{ id, describedBy, invalid }" label="ค่าธรรมเนียมที่ร้านจ่าย (ถ้ามี)" :error="error" :hint="hint">
    <div class="rbc-inwrap">
      <input :id="id" class="rbc-input rbc-num extra" type="text" inputmode="decimal" autocomplete="off" placeholder="0" data-extra-cost :value="modelValue" :aria-invalid="invalid" :aria-describedby="describedBy" @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)">
      <span class="rbc-suffix">บาท</span>
    </div>
  </UiField>
</template>

<style scoped>
.rbc-inwrap > .extra { padding-left: 12px; padding-right: 44px; }
</style>
