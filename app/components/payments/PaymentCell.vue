<script setup lang="ts">
import type { BankAccountRecord, OrderRecord } from "~/composables/firestore/types";
import { describeOrderPayments } from "~/utils/paymentForm";

const props = defineProps<{ order: OrderRecord; accounts: BankAccountRecord[] }>();
const emit = defineEmits<{ (e: "open"): void }>();
const info = computed(() => describeOrderPayments(props.order, props.accounts));
</script>

<template>
  <button type="button" class="cell" @click="emit('open')">
    <span class="rbc-sr">ข้อมูลรับเงิน {{ order.product_snapshot?.name }} </span>
    <span :class="['cell__main', info.isMissing && 'cell__main--missing']" :title="info.text">{{ info.text }}</span>
    <span v-if="info.isPending || info.slipSlots" class="cell__sub">
      <span v-if="info.isPending" class="rbc-text-warn cell__strong">รอเงินเข้า</span>
      <span v-if="info.slips" class="rbc-text-ok cell__strong rbc-num"><v-icon icon="mdi-receipt" size="15" />{{ info.slipSlots > 1 ? `สลิป ${info.slips}/${info.slipSlots}` : "มีสลิป" }}</span>
      <span v-else-if="info.slipSlots">ไม่มีสลิป</span>
    </span>
  </button>
</template>

<style scoped>
.cell { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; max-width: 100%; gap: 1px; align-content: center; min-height: 44px; padding: 0; border: 0; background: none; text-align: left; font-size: 13.5px; line-height: 1.4; white-space: nowrap; }
.cell__main { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; max-width: 100%; overflow: hidden; white-space: normal; text-decoration: underline; text-decoration-color: var(--rbc-line-strong); text-underline-offset: 3px; }
.cell:hover .cell__main { text-decoration-color: currentColor; }
.cell__main--missing { font-weight: 600; color: var(--rbc-accent-text); }
.cell__sub { display: flex; gap: 8px; font-size: 12.5px; color: var(--rbc-ink-3); }
.cell__sub > span { display: inline-flex; align-items: center; gap: 3px; }
.cell__strong { font-weight: 600; }
</style>
