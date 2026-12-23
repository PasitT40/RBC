// ECharts วาดสีลง SVG ตรง ๆ จึงอ่าน CSS variable ไม่ได้แน่นอน ต้องเก็บสีแยกตามธีมไว้ที่นี่
export const CHART_THEME = {
  light: {
    text: "#475569",
    axis: "#d7dce3",
    split: "#edf1f5",
    tooltipBg: "#ffffff",
    tooltipBorder: "#e2e8f0",
    tooltipText: "#334155",
    shadow: "rgba(148, 163, 184, 0.18)",
    bar: "#f97316",
    palette: ["#93b7f3", "#5fd7c9", "#0b0b0b", "#67aaf9", "#a784e8", "#65d98c", "#f5b45b", "#ff8d7a"],
  },
  dark: {
    text: "#cbd5e1",
    axis: "#475569",
    split: "#2a3649",
    tooltipBg: "#1f2a3b",
    tooltipBorder: "#3a4a61",
    tooltipText: "#f1f5f9",
    shadow: "rgba(148, 163, 184, 0.14)",
    bar: "#f97316",
    palette: ["#93b7f3", "#5fd7c9", "#cbd5e1", "#67aaf9", "#a784e8", "#65d98c", "#f5b45b", "#ff8d7a"],
  },
} as const;

export const chartTooltipStyle = (mode: keyof typeof CHART_THEME) => {
  const colors = CHART_THEME[mode];
  return {
    backgroundColor: colors.tooltipBg,
    borderColor: colors.tooltipBorder,
    textStyle: { color: colors.tooltipText },
  };
};
