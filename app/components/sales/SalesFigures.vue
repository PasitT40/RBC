<script setup lang="ts">
import { compareAmounts, type SalesTotals } from "~/utils/salesPeriod";
import { formatMoney, formatSigned } from "~/utils/format";

/** previous = null คือช่วงนี้ไม่มีการเทียบ */
const props = defineProps<{ totals: SalesTotals; previous?: SalesTotals | null; loading?: boolean }>();

const FIGURES = [
  { key: "sales", label: "ยอดขาย", unit: "บาท" },
  // ต้นทุนสูงขึ้นไม่ได้แปลว่าดีหรือแย่ จึงใช้สีกลาง
  { key: "cost", label: "ต้นทุน", unit: "บาท", neutral: true },
  { key: "profit", label: "กำไร", unit: "บาท" },
  { key: "count", label: "ขายได้", unit: "ชิ้น" },
] as const;

const figures = computed(() => FIGURES.map((figure) => {
  const value = props.totals[figure.key];
  const tone = figure.key !== "profit" || value === 0 ? "" : value < 0 ? "rbc-text-danger" : "rbc-text-ok";
  if (!props.previous) return { ...figure, value, tone, comparison: null };

  const before = props.previous[figure.key];
  const { difference, percent } = compareAmounts(value, before);
  // กำไรติดลบคิดเปอร์เซ็นต์แล้วความหมายผิด จึงบอกเฉพาะส่วนต่าง
  const rounded = percent === null || value < 0 ? null : Math.abs(percent).toFixed(1);
  const isFlat = rounded === "0.0" || difference === 0;
  const isNeutral = "neutral" in figure || isFlat;
  return {
    ...figure, value, tone,
    comparison: {
      hasBase: props.previous.count > 0,
      percent: rounded,
      arrow: isFlat ? "" : difference > 0 ? "▲" : "▼",
      className: isNeutral ? "flat" : difference > 0 ? "up" : "down",
      difference: formatSigned(difference),
    },
  };
}));
/** กำไร = ยอดขาย − ต้นทุน − ค่าธรรมเนียม ส่วนที่หายไปจากสองช่องแรกจึงเป็นค่าธรรมเนียม */
const fees = computed(() => Math.round((props.totals.sales - props.totals.cost - props.totals.profit) * 100) / 100);
</script>

<template>
  <div v-if="loading" class="rbc-card figures" aria-busy="true" aria-label="กำลังโหลดยอดขาย">
    <div v-for="figure in FIGURES" :key="figure.key" class="figure"><div class="rbc-sk" style="width: 50%" /><div class="rbc-sk" style="width: 80%; height: 28px; margin: 10px 0" /><div class="rbc-sk" style="width: 60%" /></div>
  </div>
  <dl v-else class="rbc-card figures">
    <div v-for="figure in figures" :key="figure.key" class="figure">
      <dt>{{ figure.label }}</dt>
      <dd :class="['figure__value rbc-num', figure.tone]">{{ formatMoney(figure.value) }} <small>{{ figure.unit }}</small></dd>
      <dd v-if="figure.key === 'profit' && fees > 0" class="figure__fees rbc-num">หักค่าธรรมเนียมรวมแล้ว <span class="figure__amount">{{ formatMoney(fees) }} บาท</span></dd>
      <dd v-if="figure.comparison" class="figure__compare">
        <template v-if="figure.comparison.hasBase">
          <span v-if="figure.comparison.percent !== null" :class="['delta rbc-num', figure.comparison.className]"><span v-if="figure.comparison.arrow" aria-hidden="true">{{ figure.comparison.arrow }}</span>{{ figure.comparison.percent }}%</span>
          <span class="rbc-num"><span class="figure__words">เทียบช่วงก่อน </span>{{ figure.comparison.difference }} {{ figure.unit }}</span>
        </template>
        <span v-else>ช่วงก่อนไม่มียอดให้เทียบ</span>
      </dd>
    </div>
  </dl>
</template>

<style scoped>
.figures { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; }
.figure { min-width: 0; padding: 18px 20px; border-left: 1px solid var(--rbc-line); }
.figure:first-child { border-left: 0; }
.figure dt { font-size: 13px; font-weight: 500; color: var(--rbc-ink-2); }
.figure dd { margin: 0; }
.figure__value { font-size: 28px; font-weight: 600; line-height: 1.3; white-space: nowrap; }
.figure__value small { font-size: 14px; font-weight: 500; color: var(--rbc-ink-2); }
.figure .figure__compare { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; font-size: 13px; line-height: 1.5; color: var(--rbc-ink-3); }
.figure .figure__fees { margin-top: 2px; font-size: 13px; line-height: 1.5; color: var(--rbc-ink-2); }
.figure__amount { white-space: nowrap; }
.delta { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: var(--rbc-r-sm); font-weight: 600; }
.up { color: var(--rbc-ok-text); background: var(--rbc-ok-bg); }
.down { color: var(--rbc-danger-text); background: var(--rbc-danger-bg); }
.flat { color: var(--rbc-ink-2); background: var(--rbc-surface-3); }
@media (max-width: 1240px) {
  .figure { padding: 14px; }
  .figure__value { font-size: 23px; }
}
@media (max-width: 860px) { .figure__value { font-size: 19px; } }
@media (max-width: 720px) {
  .figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .figure { padding: 12px 14px; }
  .figure:nth-child(odd) { border-left: 0; }
  .figure:nth-child(n + 3) { border-top: 1px solid var(--rbc-line); }
  .figure__value { font-size: 21px; }
  .figure__value small { font-size: 12px; }
  .figure__words { display: none; }
}
</style>
