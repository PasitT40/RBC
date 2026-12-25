<script setup lang="ts">
import type { PaymentAccountSnapshot } from "~/composables/firestore/types";
import { BANK_LABELS } from "~/utils/payments";
import { accountLabel } from "~/utils/paymentForm";

defineProps<{ account: PaymentAccountSnapshot; withHolder?: boolean }>();
</script>

<template>
  <span class="account">
    <span class="account__mark"><v-icon icon="mdi-bank-outline" size="20" /></span>
    <span class="account__text"><b class="rbc-truncate rbc-num">{{ accountLabel(account) }}</b><small class="rbc-truncate">{{ BANK_LABELS[account.bank] }}<template v-if="withHolder"> · {{ account.holder_name }}</template></small></span>
  </span>
</template>

<style scoped>
.account { display: flex; align-items: center; gap: 12px; min-width: 0; }
.account__mark { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--rbc-r-md); background: var(--rbc-surface-3); color: var(--rbc-ink-2); }
.account__text { display: grid; min-width: 0; }
.account b { font-weight: 600; }
.account small { font-size: 12.5px; color: var(--rbc-ink-3); }
</style>
