<script setup lang="ts">
import type { BrandPoint } from "~/composables/useDashboard";
import { formatMoney } from "~/utils/format";

const props = defineProps<{ data: BrandPoint[]; limit?: number; twoColumns?: boolean }>();
const rows = computed(() => (props.limit ? props.data.slice(0, props.limit) : props.data));
const largest = computed(() => Math.max(1, ...rows.value.map((row) => row.amount)));
</script>

<template>
  <ul v-if="rows.length" :class="['bars', twoColumns && 'bars--two']">
    <li v-for="(row, index) in rows" :key="`${row.label}-${index}`">
      <span class="rbc-truncate" :title="row.label">{{ row.label }}</span>
      <span class="bars__track" aria-hidden="true"><i :style="{ width: `${Math.max(0, (row.amount / largest) * 100)}%` }" /></span>
      <span class="bars__value rbc-num">{{ formatMoney(row.amount) }}<span class="rbc-sr"> บาท</span><small>{{ formatMoney(row.qty) }} ชิ้น</small></span>
    </li>
  </ul>
  <p v-else class="bars__empty">ยังไม่มียอดขายในช่วงนี้</p>
</template>

<style scoped>
.bars { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
.bars li { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; gap: 10px; align-items: center; font-size: 13.5px; }
.bars__track { height: 12px; border-radius: 0 4px 4px 0; background: var(--rbc-surface-3); }
.bars__track i { display: block; height: 100%; border-radius: inherit; background: var(--rbc-chart-1); }
.bars__value { min-width: 78px; font-weight: 600; text-align: right; }
.bars__value small { display: block; font-size: 12px; font-weight: 400; color: var(--rbc-ink-3); }
.bars__empty { padding: 32px 0; text-align: center; color: var(--rbc-ink-3); }
.bars--two { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 40px; }
@media (max-width: 720px) {
  .bars li { grid-template-columns: 76px minmax(0, 1fr) auto; }
  .bars--two { grid-template-columns: minmax(0, 1fr); }
}
</style>
