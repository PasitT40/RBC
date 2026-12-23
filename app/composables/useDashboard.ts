import type { DashboardStatsRecord, OrderRecord } from "~/composables/firestore/types";
import {
  getFirstMonthToLoad, getPeriodDates, getPeriodWindow, groupByBrand, groupByMonth, ordersInPeriod, ordersInPreviousPeriod, sumOrders,
  type SalesPeriod, type SalesTotals,
} from "~/utils/salesPeriod";

export type BrandPoint = { label: string; qty: number; amount: number };

export const TOO_MANY_ORDERS_MESSAGE = "มีรายการขายมากเกินกว่าที่หน้านี้รวมยอดให้ถูกต้องได้ เลือกช่วงเวลาที่สั้นลง";

const toTotals = (stats: DashboardStatsRecord | null): SalesTotals => ({
  count: Number(stats?.total_sales_count ?? 0),
  sales: Number(stats?.total_sales_amount ?? 0),
  cost: Number(stats?.total_cost_amount ?? 0),
  profit: Number(stats?.total_profit_amount ?? 0),
});

/** ยอดขายของหน้าภาพรวม: อ่านออเดอร์ครั้งเดียวแล้วใช้ทั้งตัวเลข กราฟ 12 เดือน และการเทียบช่วงก่อน */
export function useDashboard() {
  const { getDashboardBrandStats, getDashboardStats, getConfirmedOrdersForDashboard } = useDashboardFirestore();

  const period = ref<SalesPeriod>("month");
  const now = shallowRef(new Date());
  const orders = shallowRef<OrderRecord[]>([]);
  const allTimeBrands = shallowRef<BrandPoint[]>([]);
  const stock = shallowRef<DashboardStatsRecord | null>(null);
  const isStockLoaded = ref(false);
  const loading = ref(true);
  const error = ref<unknown>(null);

  /** เดือนแรกที่โหลดมาแล้ว ว่าง = ยังไม่ได้โหลด */
  let loadedFrom = "";
  // กดเปลี่ยนช่วงเวลาเร็ว ๆ คำตอบของช่วงเก่าอาจมาทีหลัง ใช้เฉพาะคำขอล่าสุด
  let latestRequestId = 0;

  const loadOrders = async (at: Date, requestId: number) => {
    const fromMonth = getFirstMonthToLoad(period.value, at);
    if (loadedFrom && loadedFrom <= fromMonth) return;
    const { items, truncated } = await getConfirmedOrdersForDashboard({ fromMonth, toMonth: getPeriodWindow("month", at).toMonth });
    if (truncated) throw new Error(TOO_MANY_ORDERS_MESSAGE);
    if (requestId !== latestRequestId) return;
    orders.value = items;
    loadedFrom = fromMonth;
  };

  const loadStock = async () => {
    stock.value = await getDashboardStats();
    isStockLoaded.value = true;
  };

  const loadAllTime = async () => {
    const [brands] = await Promise.all([getDashboardBrandStats({ count: 100 }), loadStock()]);
    allTimeBrands.value = brands.map((item) => ({
      label: String(item.brand_name || item.brand_id || "ไม่ระบุแบรนด์"),
      qty: Number(item.sales_count ?? 0),
      amount: Number(item.sales_amount ?? 0),
    }));
  };

  const load = async () => {
    const requestId = ++latestRequestId;
    loading.value = true;
    error.value = null;
    const at = new Date();
    try {
      await Promise.all([loadOrders(at, requestId), period.value === "all" ? loadAllTime() : undefined]);
      if (requestId === latestRequestId) now.value = at;
    } catch (cause) {
      if (requestId !== latestRequestId) return;
      console.error("โหลดยอดขายไม่สำเร็จ", cause);
      error.value = cause;
    } finally {
      if (requestId === latestRequestId) loading.value = false;
    }
  };

  const setPeriod = (next: SalesPeriod) => {
    if (next === period.value) return;
    period.value = next;
    void load();
  };

  const window = computed(() => (period.value === "all" ? null : getPeriodWindow(period.value, now.value)));
  const dates = computed(() => (window.value ? getPeriodDates(window.value, now.value) : null));
  const currentOrders = computed(() => (window.value ? ordersInPeriod(orders.value, window.value) : []));
  const previousOrders = computed(() => (window.value ? ordersInPreviousPeriod(orders.value, window.value) : null));

  return {
    period, setPeriod, loading, error, load, now, dates, stock, isStockLoaded, loadStock,
    totals: computed(() => (window.value ? sumOrders(currentOrders.value) : toTotals(stock.value))),
    previousTotals: computed(() => (previousOrders.value ? sumOrders(previousOrders.value.items) : null)),
    undatedCount: computed(() => previousOrders.value?.undated ?? 0),
    brands: computed<BrandPoint[]>(() => (window.value ? groupByBrand(currentOrders.value) : allTimeBrands.value)),
    months: computed(() => groupByMonth(orders.value, now.value)),
    recentOrders: computed(() => orders.value.slice(0, 5)),
  };
}
