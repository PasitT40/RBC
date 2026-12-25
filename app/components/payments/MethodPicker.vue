<script setup lang="ts">
import type { PaymentMethod } from "~/composables/firestore/types";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "~/utils/payments";

defineProps<{ modelValue: PaymentMethod; label: string; disabledMethods?: PaymentMethod[] }>();
const emit = defineEmits<{ (e: "update:modelValue", value: PaymentMethod): void }>();
</script>

<template>
  <div class="rbc-seg methods" role="group" :aria-label="label">
    <button v-for="method in PAYMENT_METHODS" :key="method" type="button" :aria-pressed="modelValue === method" :disabled="disabledMethods?.includes(method)" @click="emit('update:modelValue', method)">{{ PAYMENT_METHOD_LABELS[method] }}</button>
  </div>
</template>

<style scoped>
.methods { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); width: 100%; }
.methods button { justify-content: center; min-width: 0; padding: 0 4px; }
.methods button:disabled { opacity: .5; cursor: not-allowed; }
</style>
