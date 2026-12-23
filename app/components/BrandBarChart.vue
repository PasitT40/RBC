<script setup lang="ts">
import * as echarts from "echarts";
import { useThemeMode } from "~/composables/useThemeMode";
import { CHART_THEME, chartTooltipStyle } from "~/utils/chartTheme";

type BrandPoint = {
  label: string;
  qty: number;
  amount: number;
};

const props = withDefaults(
  defineProps<{
    data: BrandPoint[];
    height?: number;
    metric?: "qty" | "amount";
  }>(),
  {
    height: 280,
    metric: "qty",
  }
);

const { mode } = useThemeMode();
const chartEl = ref<HTMLElement | null>(null);
let chart: echarts.ECharts | null = null;

const renderChart = () => {
  if (!chart) return;

  const labels = props.data.map((item) => item.label);
  const seriesValues = props.data.map((item) => props.metric === "amount" ? item.amount : item.qty);
  const colors = CHART_THEME[mode.value];
  const palette = colors.palette;

  chart.setOption({
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow", shadowStyle: { color: colors.shadow } },
      ...chartTooltipStyle(mode.value),
      formatter: (params: any) => {
        const point = props.data[params[0]?.dataIndex ?? 0];
        if (!point) return "";
        return [
          `<strong>${point.label}</strong>`,
          `จำนวน: ${point.qty.toLocaleString("th-TH")} ชิ้น`,
          `ยอดขาย: ฿${point.amount.toLocaleString("th-TH")}`,
        ].join("<br/>");
      },
    },
    grid: { left: 16, right: 16, top: 24, bottom: 24, containLabel: true },
    xAxis: {
      type: "category",
      data: labels,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: colors.axis } },
      axisLabel: { color: colors.text },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: colors.split } },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: props.metric === "amount"
        ? {
            color: colors.text,
            formatter: (value: number) => {
              if (value >= 1000) return `${Math.round(value / 1000)}K`;
              return String(value);
            },
          }
        : { color: colors.text },
    },
    series: [
      {
        type: "bar",
        data: seriesValues,
        barWidth: 24,
        itemStyle: {
          borderRadius: [10, 10, 0, 0],
          color: (params: { dataIndex: number }) => palette[params.dataIndex % palette.length],
        },
      },
    ],
  });
};

const onResize = () => chart?.resize();

onMounted(() => {
  if (!chartEl.value) return;
  chart = echarts.init(chartEl.value);
  renderChart();
  window.addEventListener("resize", onResize);
});

watch(
  () => [props.data, props.metric, mode.value],
  () => {
    renderChart();
  },
  { deep: true }
);

onBeforeUnmount(() => {
  window.removeEventListener("resize", onResize);
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div ref="chartEl" :style="{ width: '100%', height: `${height}px` }" />
</template>
