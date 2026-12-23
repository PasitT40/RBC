<script setup lang="ts">
import type { ProductRecord } from "~/composables/firestore/types";
import { formatMoney } from "~/utils/format";
import { getStockAgeDays, LONG_STOCK_DAYS } from "~/utils/productState";

const props = defineProps<{ product: ProductRecord }>();
const days = computed(() => getStockAgeDays(props.product));
const tone = computed(() => ((days.value ?? 0) > LONG_STOCK_DAYS ? "danger" : (days.value ?? 0) > 60 ? "warn" : ""));
</script>

<template>
  <span v-if="days === null" class="rbc-muted">–</span>
  <span v-else-if="tone" :class="`rbc-badge rbc-badge--plain rbc-badge--${tone} rbc-num`">ค้าง {{ formatMoney(days) }} วัน</span>
  <span v-else class="stock-age rbc-num">{{ days }} วัน</span>
</template>

<style scoped>
.stock-age { white-space: nowrap; color: var(--rbc-ink-2); }
</style>
