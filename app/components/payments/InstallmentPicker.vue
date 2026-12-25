<script setup lang="ts">
import type { InstallmentMonths } from "~/composables/firestore/types";
import { INSTALLMENT_MONTHS } from "~/utils/payments";

/** ลูกค้าผ่อนกับธนาคารเจ้าของบัตร ร้านยังได้รับเงินเป็นก้อนเดียว จึงไม่เปลี่ยนยอดหรือสถานะเงิน */
defineProps<{ modelValue: InstallmentMonths | null; label: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: InstallmentMonths | null): void }>();
</script>

<template>
  <div class="rbc-seg months" role="group" :aria-label="label">
    <button type="button" :aria-pressed="modelValue === null" @click="emit('update:modelValue', null)">ไม่ผ่อน</button>
    <button v-for="months in INSTALLMENT_MONTHS" :key="months" type="button" :aria-label="`ผ่อน ${months} เดือน`" :aria-pressed="modelValue === months" @click="emit('update:modelValue', months)">{{ months }} เดือน</button>
  </div>
</template>

<style scoped>
.months { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); width: 100%; }
.months button { justify-content: center; min-width: 0; padding: 0 4px; }
</style>
