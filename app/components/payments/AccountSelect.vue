<script setup lang="ts">
import type { BankAccountList } from "~/composables/useBankAccountList";
import { BANK_LABELS } from "~/utils/payments";
import { accountLabel, type PaymentRow } from "~/utils/paymentForm";

defineProps<{ row: PaymentRow; bankAccounts: BankAccountList; modelValue: string | null; disabled?: boolean }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string | null): void }>();
</script>

<template>
  <select v-if="row.method === 'CASH'" class="rbc-select" disabled><option>เงินสด ไม่ต้องเลือกบัญชี</option></select>
  <select v-else-if="bankAccounts.status.value === 'loading' && !row.savedAccount" class="rbc-select" disabled><option>กำลังโหลดบัญชี…</option></select>
  <select v-else class="rbc-select" :value="modelValue ?? ''" :disabled="disabled" @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value || null)">
    <!-- บัญชีที่ปิดใช้แล้วมีให้เห็นเฉพาะตอนที่ก้อนนี้ใช้อยู่ เปลี่ยนออกแล้วเลือกกลับไม่ได้ -->
    <option v-for="account in bankAccounts.accounts.value.filter((item) => item.is_active || item.id === modelValue)" :key="account.id" :value="account.id">{{ accountLabel(account) }} · {{ BANK_LABELS[account.bank] }}{{ account.is_active ? "" : " (ปิดใช้แล้ว)" }}</option>
    <option v-if="row.savedAccount && !bankAccounts.accounts.value.some((item) => item.id === row.savedAccount!.id)" :value="row.savedAccount.id">{{ accountLabel(row.savedAccount.account) }} · {{ BANK_LABELS[row.savedAccount.account.bank] }}</option>
    <option value="">ยังไม่ระบุบัญชี</option>
  </select>
</template>
