<script setup lang="ts">
import { formatMoney, formatMonthKey } from "~/utils/format";

type MonthPoint = { month: string; sales: number; profit: number };

/** เดือนสุดท้ายคือเดือนนี้เสมอ วาดด้วย SVG ตรง ๆ สีจึงเปลี่ยนตามธีมเอง */
const props = defineProps<{ data: MonthPoint[] }>();

const AXIS = { left: 46, bottom: 28, top: 20 };
const isTable = ref(false);
const box = ref<HTMLElement | null>(null);
const width = ref(600);
const active = ref<number | null>(null);

let observer: ResizeObserver | undefined;
watch(box, (element) => {
  observer?.disconnect();
  if (!element) return;
  observer = new ResizeObserver(([entry]) => { width.value = Math.max(260, Math.round(entry!.contentRect.width)); });
  observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());

const isNarrow = computed(() => width.value < 480);
const height = computed(() => (isNarrow.value ? 220 : 290));

/** ปัดระยะห่างของเส้นให้อ่านง่าย เช่น 50,000 หรือ 200,000 */
const step = computed(() => {
  const values = props.data.flatMap((row) => [row.sales, row.profit]);
  const span = Math.max(...values, 0) - Math.min(...values, 0);
  const rough = Math.max(span / 4, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5, 10].find((factor) => factor * power >= rough) ?? 10) * power;
});
const top = computed(() => Math.max(step.value, Math.ceil(Math.max(...props.data.map((row) => row.sales), 0) / step.value) * step.value));
const bottom = computed(() => Math.floor(Math.min(...props.data.map((row) => row.profit), 0) / step.value) * step.value);
const ticks = computed(() => Array.from({ length: Math.round((top.value - bottom.value) / step.value) + 1 }, (_, index) => bottom.value + index * step.value));

const plotHeight = computed(() => height.value - AXIS.top - AXIS.bottom);
const y = (value: number) => AXIS.top + plotHeight.value * (1 - (value - bottom.value) / (top.value - bottom.value));
const slot = computed(() => (width.value - AXIS.left) / Math.max(1, props.data.length));
const barWidth = computed(() => Math.max(6, Math.min(18, slot.value * 0.36)));

const bar = (x: number, value: number) => {
  const size = Math.abs(y(value) - y(0));
  if (size < 0.5) return "";
  const w = barWidth.value;
  const r = Math.min(4, size, w / 2);
  const direction = value < 0 ? -1 : 1;
  const end = y(value) + r * direction;
  return `M${x} ${y(0)}V${end}q0 ${-r * direction} ${r} ${-r * direction}h${w - 2 * r}q${r} 0 ${r} ${r * direction}V${y(0)}z`;
};

// ทั้งกราฟใช้หน่วยเดียว แกนจะได้เป็นเลขสั้น ๆ
const unit = computed(() => (Math.max(top.value, -bottom.value) >= 1_000_000 ? { size: 1_000_000, name: "ล้านบาท" } : Math.max(top.value, -bottom.value) >= 10_000 ? { size: 1000, name: "พันบาท" } : { size: 1, name: "บาท" }));
const shortAmount = (value: number) => (value / unit.value.size).toLocaleString("th-TH", { maximumFractionDigits: unit.value.size === 1_000_000 ? 2 : 0 });
const lastIndex = computed(() => props.data.length - 1);
const columns = computed(() => props.data.map((row, index) => {
  const x = AXIS.left + index * slot.value;
  const center = x + slot.value / 2;
  const year = String((Number(row.month.slice(0, 4)) + 543) % 100).padStart(2, "0");
  const isEdge = index === 0 || index === lastIndex.value;
  return {
    ...row, x, center,
    salesPath: bar(center - barWidth.value - 1, row.sales),
    profitPath: bar(center + 1, row.profit),
    label: isNarrow.value && (lastIndex.value - index) % 2 ? "" : `${formatMonthKey(row.month, false)}${isEdge && !isNarrow.value ? ` ${year}` : ""}`,
  };
}));

const point = computed(() => (active.value === null ? null : columns.value[active.value] ?? null));
const tipStyle = computed(() => {
  if (!point.value) return {};
  const isRight = point.value.center > width.value / 2;
  return isRight ? { right: `${width.value - point.value.x + 6}px` } : { left: `${point.value.x + slot.value + 6}px` };
});
const summary = computed(() => {
  const last = props.data[lastIndex.value];
  return last ? `กราฟแท่งยอดขายและกำไร ${props.data.length} เดือน เดือนล่าสุดยอดขาย ${formatMoney(last.sales)} บาท กำไร ${formatMoney(last.profit)} บาท ดูตัวเลขทุกเดือนได้จากปุ่มดูเป็นตาราง` : "";
});
</script>

<template>
  <div>
    <div v-if="isTable" class="rbc-tablewrap">
      <table class="months">
        <thead><tr><th scope="col">เดือน</th><th scope="col">ยอดขาย (บาท)</th><th scope="col">กำไร (บาท)</th></tr></thead>
        <tbody>
          <tr v-for="row in [...data].reverse()" :key="row.month"><th scope="row">{{ formatMonthKey(row.month) }}</th><td>{{ formatMoney(row.sales) }}</td><td :class="row.profit < 0 && 'rbc-text-danger'">{{ formatMoney(row.profit) }}</td></tr>
        </tbody>
      </table>
    </div>
    <div v-else ref="box" class="trend" :style="{ height: `${height}px` }" @pointerleave="active = null">
      <svg :viewBox="`0 0 ${width} ${height}`" :width="width" :height="height" role="img" :aria-label="summary">
        <g v-for="tick in ticks" :key="tick">
          <line :x1="AXIS.left" :x2="width" :y1="y(tick)" :y2="y(tick)" :class="['trend__line', tick === 0 && 'trend__line--zero']" />
          <text :x="AXIS.left - 8" :y="y(tick) + 4" text-anchor="end">{{ shortAmount(tick) }}</text>
        </g>
        <g v-for="(column, index) in columns" :key="column.month">
          <rect :class="['trend__hit', active === index && 'trend__hit--on']" :x="column.x" :y="AXIS.top" :width="slot" :height="plotHeight" rx="4" @pointerenter="active = index" @pointerdown="active = index" />
          <path :d="column.salesPath" class="trend__sales" />
          <path :d="column.profitPath" class="trend__profit" />
          <text :x="column.center" :y="height - 8" text-anchor="middle" :class="index === lastIndex && 'trend__now'">{{ column.label }}</text>
          <text v-if="index === lastIndex && column.sales > 0" :x="width" :y="y(column.sales) - 7" text-anchor="end" class="trend__now">{{ shortAmount(column.sales) }}</text>
        </g>
      </svg>
      <div v-if="point" class="trend__tip" :style="tipStyle">
        <b>{{ formatMonthKey(point.month) }}</b>
        <span><i class="key key--sales" />ยอดขาย <b class="rbc-num">{{ formatMoney(point.sales) }}</b> บาท</span>
        <span><i class="key key--profit" />กำไร <b class="rbc-num">{{ formatMoney(point.profit) }}</b> บาท</span>
      </div>
    </div>
    <div class="rbc-hint trend__foot">
      <span>{{ isTable ? "เดือนนี้นับถึงวันนี้" : `หน่วย${unit.name} · เดือนนี้นับถึงวันนี้` }}</span>
      <button type="button" class="rbc-link trend__switch" @click="isTable = !isTable; active = null">{{ isTable ? "ดูเป็นกราฟ" : "ดูเป็นตาราง" }}</button>
    </div>
  </div>
</template>

<style scoped>
.trend { position: relative; }
.trend svg { position: absolute; inset: 0; display: block; }
.trend text { font: 500 12px var(--rbc-font); fill: var(--rbc-ink-3); font-variant-numeric: tabular-nums; pointer-events: none; }
.trend .trend__now { fill: var(--rbc-ink); font-weight: 600; }
.trend__line { stroke: var(--rbc-chart-grid); }
.trend__line--zero { stroke: var(--rbc-line-strong); }
.trend__hit { fill: transparent; }
.trend__hit--on { fill: var(--rbc-surface-3); }
.trend__sales, .trend__profit { pointer-events: none; }
.trend__sales { fill: var(--rbc-chart-1); }
.trend__profit { fill: var(--rbc-chart-2); }
.trend__tip { position: absolute; top: 8px; z-index: 2; display: grid; padding: 8px 10px; border-radius: var(--rbc-r-md); background: var(--rbc-surface); box-shadow: var(--rbc-shadow-pop); font-size: 12.5px; line-height: 1.7; white-space: nowrap; pointer-events: none; }
.trend__tip b { font-weight: 600; }
.key { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 2px; }
.key--sales { background: var(--rbc-chart-1); }
.key--profit { background: var(--rbc-chart-2); }
.trend__foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 8px; }
.trend__switch { padding: 0; border: 0; background: none; font-size: inherit; font-weight: 500; }
.months { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
.months th, .months td { padding: 6px 10px; text-align: right; border-bottom: 1px solid var(--rbc-line); }
.months th:first-child { text-align: left; font-weight: 500; }
.months thead th { font-size: 12.5px; font-weight: 600; color: var(--rbc-ink-3); }
</style>
