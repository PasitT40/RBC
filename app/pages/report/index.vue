<script setup lang="ts">
import { format } from "date-fns";
import LoadError from "~/components/LoadError.vue";
import OrderPaymentsDialog from "~/components/payments/OrderPaymentsDialog.vue";
import PaymentCell from "~/components/payments/PaymentCell.vue";
import MoneyTab from "~/components/report/MoneyTab.vue";
import BrandBars from "~/components/sales/BrandBars.vue";
import SalesFigures from "~/components/sales/SalesFigures.vue";
import type { OrderRecord, PageCursor } from "~/composables/firestore/types";
import { TOO_MANY_ORDERS_MESSAGE, type BrandPoint } from "~/composables/useDashboard";
import { downloadCsv } from "~/utils/csv";
import { formatDateRange, formatDateShort, formatMoney, formatMonthKey, formatSigned } from "~/utils/format";
import { describeOrderPayments } from "~/utils/paymentForm";
import { MAX_PAYMENT_MONTHS, sumPaymentCosts } from "~/utils/payments";
import {
  getPeriodDates, getPeriodWindow, groupByBrand, ordersInPeriod, ordersInPreviousPeriod, sumOrders, toLocalDate,
  type SalesPeriod, type SalesTotals,
} from "~/utils/salesPeriod";

type ReportRow = {
  id: string;
  sku: string;
  category_name: string;
  name: string;
  brand_name: string;
  sold_at: unknown;
  cost_price_at_sale: number;
  sold_price: number;
  profit: number;
  sold_channel: string;
  order: OrderRecord;
};
type SortKey = "sold_at" | "name" | "category_name" | "brand_name" | "sold_channel" | "cost_price_at_sale" | "sold_price" | "profit" | "sku";

const PRESETS: { value: SalesPeriod; label: string }[] = [
  { value: "all", label: "ทั้งหมด" },
  { value: "month", label: "เดือนนี้" },
  { value: "last", label: "เดือนก่อน" },
  { value: "3m", label: "3 เดือน" },
  { value: "year", label: "ปีนี้" },
];
const TABLE_PAGE_SIZE = 100;
const EXPORT_PAGE_SIZE = 500;
const EMPTY_TOTALS: SalesTotals = { count: 0, sales: 0, cost: 0, profit: 0 };

const { getDashboardStats, getDashboardBrandStats, getConfirmedOrdersForDashboard } = useDashboardFirestore();
const { getReportPage } = useOrdersFirestore();
const appToast = useAppToast();

/* ---------- แท็บ ---------- */
const route = useRoute();
const router = useRouter();
// หน้าเว็บถูก generate โดยไม่มี query จึงรอให้ mount ก่อน ไม่อย่างนั้น hydrate ไม่ตรงกัน
const isMounted = ref(false);
const isMoneyTab = computed(() => isMounted.value && route.query.tab === "money");
const chooseTab = (isMoney: boolean) => router.replace({ query: { ...route.query, tab: isMoney ? "money" : undefined } });

const pending = usePendingPayments();
const bankAccounts = useBankAccountList();

const loading = ref(true);
const loadError = ref("");
const loadingMore = ref(false);
const nextCursor = shallowRef<PageCursor>(null);
const hasMore = ref(false);
const exporting = ref(false);

/** ว่าง = เลือกเดือนเอง */
const preset = ref<SalesPeriod | "">("all");
const fromMonth = ref("");
const toMonth = ref("");
const now = shallowRef(new Date());

const totals = shallowRef<SalesTotals>(EMPTY_TOTALS);
const previousTotals = shallowRef<SalesTotals | null>(null);
const undatedCount = ref(0);
const brands = shallowRef<BrandPoint[]>([]);
const rows = shallowRef<ReportRow[]>([]);
/** ตารางเรียงจากวันที่ขายล่าสุดทั้งช่วง (ไม่ใช่แค่ในแต่ละชุดที่โหลดมา) */
const isOrdered = ref(false);

const choosePreset = (value: SalesPeriod) => {
  setShowsMissing(false);
  now.value = new Date();
  preset.value = value;
  const window = value === "all" ? null : getPeriodWindow(value, now.value);
  fromMonth.value = window?.fromMonth ?? "";
  toMonth.value = window?.toMonth ?? "";
  refreshSales();
};

/** ระหว่างพิมพ์ปี ช่องเดือนส่งค่าอย่าง 0002-10 ออกมาก่อน ยังไม่ต้องโหลด */
const FIRST_MONTH = "2000-01";
const chooseMonth = (edge: "from" | "to", value: string) => {
  if (value && value < FIRST_MONTH) return;
  setShowsMissing(false);
  if (edge === "from") fromMonth.value = value;
  else toMonth.value = value;
  preset.value = fromMonth.value || toMonth.value ? "" : "all";
  refreshSales();
};

/** กรอกเดือนเดียวหมายถึงเดือนนั้นเดือนเดียว และสลับให้เองถ้าใส่เดือนกลับด้าน */
const reportFilter = computed<{ fromMonth?: string; toMonth?: string }>(() => {
  const from = fromMonth.value || toMonth.value;
  const to = toMonth.value || fromMonth.value;
  if (!from) return {};
  return from <= to ? { fromMonth: from, toMonth: to } : { fromMonth: to, toMonth: from };
});
const isSingleMonth = computed(() => Boolean(reportFilter.value.fromMonth) && reportFilter.value.fromMonth === reportFilter.value.toMonth);

const dates = computed(() => (preset.value && preset.value !== "all" ? getPeriodDates(getPeriodWindow(preset.value, now.value), now.value) : null));
const periodText = computed(() => {
  if (dates.value) return formatDateRange(dates.value.current.from, dates.value.current.to);
  const { fromMonth: from, toMonth: to } = reportFilter.value;
  if (!from || !to) return "ทุกช่วงเวลา";
  return from === to ? formatMonthKey(from) : `${formatMonthKey(from)} – ${formatMonthKey(to)}`;
});

/* แท็บเงินเข้าบัญชีไม่มี "ทั้งหมด" จึงแสดงปีนี้แทน โดยตัวกรองของแท็บยอดขายยังเป็นค่าเดิม */
const moneyPreset = computed(() => (preset.value === "all" ? "year" : preset.value));
const moneyFilter = computed(() => {
  if (!moneyPreset.value) return { fromMonth: reportFilter.value.fromMonth!, toMonth: reportFilter.value.toMonth! };
  const { fromMonth: from, toMonth: to } = getPeriodWindow(moneyPreset.value as Exclude<SalesPeriod, "all">, now.value);
  return { fromMonth: from, toMonth: to };
});
const moneyRange = computed(() => {
  const [from, to] = [moneyFilter.value.fromMonth, moneyFilter.value.toMonth].map((key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)));
  return to! - from! < MAX_PAYMENT_MONTHS ? moneyFilter.value : null;
});
const moneyPeriodText = computed(() => {
  if (!moneyPreset.value) return periodText.value;
  const { current } = getPeriodDates(getPeriodWindow(moneyPreset.value as Exclude<SalesPeriod, "all">, now.value), now.value);
  return formatDateRange(current.from, current.to);
});
const visiblePresets = computed(() => (isMoneyTab.value ? PRESETS.filter((item) => item.value !== "all") : PRESETS));
const activePreset = computed(() => (isMoneyTab.value ? moneyPreset.value : preset.value));
const isFilterBusy = computed(() => exporting.value || (loading.value && !isMoneyTab.value));

/* ---------- การขายที่ยังไม่มีข้อมูลรับเงิน ---------- */
const showsMissing = ref(false);
/** แถวที่เพิ่งเติมข้อมูลยังอยู่ให้เห็นผล จนกว่าจะปิดตัวกรองหรือโหลดใหม่ */
const justFilled = shallowRef(new Set<string>());
const setShowsMissing = (value: boolean) => {
  showsMissing.value = value;
  justFilled.value = new Set();
};

const compareText = computed(() => (dates.value ? `เทียบกับ ${formatDateRange(dates.value.previous.from, dates.value.previous.to)}` : ""));

const formatDate = (value: unknown) => {
  const date = toLocalDate(value);
  return date ? format(date, "dd/MM/yyyy") : "-";
};
const getSortableTime = (value: unknown) => toLocalDate(value)?.getTime() ?? 0;

const toReportRow = (item: OrderRecord): ReportRow => ({
  id: item.id,
  sku: String(item.product_snapshot?.sku ?? "-"),
  category_name: String(item.product_snapshot?.category_name ?? "-"),
  name: String(item.product_snapshot?.name ?? "-"),
  brand_name: String(item.brand_name ?? item.product_snapshot?.brand_name ?? "-"),
  sold_at: item.sold_at,
  cost_price_at_sale: Number(item.cost_price_at_sale ?? 0),
  sold_price: Number(item.sold_price ?? 0),
  profit: Number(item.profit ?? 0),
  sold_channel: String(item.sold_channel ?? "-"),
  order: item,
});

const loadFigures = async () => {
  if (!reportFilter.value.fromMonth) {
    const [stats, brandStats] = await Promise.all([getDashboardStats(), getDashboardBrandStats({ count: 500 })]);
    return {
      totals: {
        count: Number(stats?.total_sales_count ?? 0),
        sales: Number(stats?.total_sales_amount ?? 0),
        cost: Number(stats?.total_cost_amount ?? 0),
        profit: Number(stats?.total_profit_amount ?? 0),
      },
      brands: brandStats.map((item) => ({ label: String(item.brand_name || item.brand_id || "ไม่ระบุแบรนด์"), qty: Number(item.sales_count ?? 0), amount: Number(item.sales_amount ?? 0) })),
      previous: null, undated: 0,
    };
  }

  // อ่านครั้งเดียวให้ครอบคลุมทั้งช่วงที่เลือกและช่วงก่อน
  const window = preset.value && preset.value !== "all" ? getPeriodWindow(preset.value, now.value) : null;
  const { items, truncated } = await getConfirmedOrdersForDashboard({ ...reportFilter.value, ...(window ? { fromMonth: window.previousFromMonth } : {}) });
  if (truncated) throw new Error(TOO_MANY_ORDERS_MESSAGE);
  const current = window ? ordersInPeriod(items, window) : items;
  const previous = window ? ordersInPreviousPeriod(items, window) : null;
  return { totals: sumOrders(current), brands: groupByBrand(current), previous: previous && sumOrders(previous.items), undated: previous?.undated ?? 0 };
};

/** Firestore มี index ให้เรียงตามวันที่ขายเฉพาะทุกช่วงเวลาและเดือนเดียว ถ้าใช้ไม่ได้ให้กลับไปลำดับเดิม */
const loadTablePage = async (cursor?: PageCursor, ordered = true) => {
  const { fromMonth: from } = reportFilter.value;
  const canOrder = ordered && (!from || isSingleMonth.value);
  if (canOrder) {
    try {
      const page = await getReportPage({ ...(from ? { month: from } : {}), pageSize: TABLE_PAGE_SIZE, cursor, orderBySoldAt: true });
      return { ...page, ordered: true };
    } catch (error) {
      // cursor ของลำดับนี้ใช้กับลำดับเดิมไม่ได้
      if (cursor) throw error;
      console.error("เรียงรายการขายตามวันที่ไม่สำเร็จ ใช้ลำดับเดิมแทน", error);
    }
  }
  return { ...(await getReportPage({ ...reportFilter.value, pageSize: TABLE_PAGE_SIZE, cursor })), ordered: false };
};

// เปลี่ยนช่วงเดือนเร็ว ๆ คำตอบของช่วงเก่าอาจมาทีหลัง ใช้เฉพาะคำขอล่าสุด
let latestRequestId = 0;

/** ยอดขายโหลดเมื่อเปิดแท็บนั้นเท่านั้น เปลี่ยนช่วงหรือเงินเข้าในอีกแท็บให้โหลดใหม่ตอนกลับมา */
let areSalesStale = true;
const loadReport = async () => {
  areSalesStale = false;
  const requestId = ++latestRequestId;
  loading.value = true;
  loadError.value = "";
  try {
    const [figures, page] = await Promise.all([loadFigures(), loadTablePage()]);
    if (requestId !== latestRequestId) return;
    totals.value = figures.totals;
    brands.value = figures.brands;
    previousTotals.value = figures.previous;
    undatedCount.value = figures.undated;
    rows.value = page.items.map(toReportRow);
    justFilled.value = new Set();
    nextCursor.value = page.nextCursor;
    hasMore.value = page.hasMore;
    isOrdered.value = page.ordered;
  } catch (error) {
    if (requestId !== latestRequestId) return;
    console.error("โหลดรายงานไม่สำเร็จ", error);
    loadError.value = appToast.resolveErrorMessage(error, "โหลดข้อมูลรายงานไม่สำเร็จ");
  } finally {
    if (requestId === latestRequestId) loading.value = false;
  }
};

const refreshSales = () => {
  areSalesStale = true;
  if (!isMoneyTab.value) void loadReport();
};

const loadMore = async () => {
  if (loadingMore.value || !hasMore.value || !nextCursor.value) return;
  const requestId = latestRequestId;
  loadingMore.value = true;
  try {
    const page = await loadTablePage(nextCursor.value, isOrdered.value);
    if (requestId !== latestRequestId) return;
    rows.value = [...rows.value, ...page.items.map(toReportRow)];
    nextCursor.value = page.nextCursor;
    hasMore.value = page.hasMore;
  } catch (error) {
    if (requestId !== latestRequestId) return;
    console.error("โหลดรายการขายเพิ่มไม่สำเร็จ", error);
    appToast.error(error, "โหลดรายการขายเพิ่มไม่สำเร็จ");
  } finally {
    loadingMore.value = false;
  }
};

// ดึงทุกหน้าให้ครบก่อนสร้างไฟล์ ถ้าหน้าใดพลาดจะ throw และไม่มีไฟล์ที่ข้อมูลขาดหลุดออกไป
const fetchAllRows = async (filter: { fromMonth?: string; toMonth?: string }) => {
  const all = new Map<string, ReportRow>();
  let cursor: PageCursor = null;
  while (true) {
    const page = await getReportPage({ ...filter, pageSize: EXPORT_PAGE_SIZE, cursor });
    page.items.forEach((item: OrderRecord) => all.set(item.id, toReportRow(item)));
    if (!page.hasMore) break;
    if (!page.nextCursor) throw new Error("ดึงข้อมูลไม่ครบทุกรายการ กรุณาลองใหม่");
    cursor = page.nextCursor;
  }
  return [...all.values()].sort((a, b) => getSortableTime(b.sold_at) - getSortableTime(a.sold_at));
};

const exportCsv = async () => {
  if (exporting.value) return;

  // จำช่วงเวลา ณ ตอนกด เผื่อผู้ใช้เปลี่ยนตัวกรองระหว่างดึงข้อมูล
  const filter = reportFilter.value;
  const fileName = `report-${filter.fromMonth || "all"}-${filter.toMonth || "all"}.csv`;

  exporting.value = true;
  try {
    const exportRows = await fetchAllRows(filter);
    if (!exportRows.length) {
      appToast.error("ช่วงนี้ยังไม่มีรายการขายให้ดาวน์โหลด");
      return;
    }

    const header = ["เลขที่รายการ", "SKU", "หมวดหมู่", "สินค้า", "แบรนด์", "วันที่ขาย", "ราคาทุน", "ราคาขาย", "กำไรสุทธิ", "ช่องทางการขาย", "วิธีรับเงิน", "บัญชีรับเงิน", "สถานะเงิน", "สลิป", "ค่าธรรมเนียมรวม"];
    const lines = exportRows.map((row) => [
      row.id,
      row.sku,
      row.category_name,
      row.name,
      row.brand_name,
      formatDate(row.sold_at),
      String(row.cost_price_at_sale),
      String(row.sold_price),
      String(row.profit),
      row.sold_channel,
      ...describeOrderPayments(row.order, bankAccounts.accounts.value).csv,
      String(sumPaymentCosts(row.order.payments)),
    ]);

    downloadCsv(fileName, [header, ...lines]);
    appToast.success(`ดาวน์โหลดไฟล์แล้ว ${formatMoney(exportRows.length)} รายการ`);
  } catch (error) {
    console.error("ดาวน์โหลดรายงานไม่สำเร็จ", error);
    appToast.error(`ยังไม่ได้สร้างไฟล์ เพราะ${appToast.resolveErrorMessage(error, "กรุณาลองใหม่")}`);
  } finally {
    exporting.value = false;
  }
};

/* ---------- ตาราง ---------- */
const COLUMNS: { key: SortKey; label: string; numeric?: boolean; className?: string }[] = [
  { key: "sold_at", label: "วันที่ขาย" },
  { key: "name", label: "สินค้า" },
  { key: "category_name", label: "หมวดหมู่", className: "col-wide" },
  { key: "brand_name", label: "แบรนด์" },
  { key: "sold_channel", label: "ช่องทางขาย" },
  { key: "cost_price_at_sale", label: "ราคาทุน", numeric: true },
  { key: "sold_price", label: "ราคาขาย", numeric: true },
  { key: "profit", label: "กำไร", numeric: true },
];
const sortKey = ref<SortKey>("sold_at");
const isAscending = ref(false);
const isNumericKey = (key: SortKey) => key === "sold_at" || COLUMNS.some((column) => column.key === key && column.numeric);

const sortTable = (key: SortKey) => {
  isAscending.value = sortKey.value === key ? !isAscending.value : !isNumericKey(key);
  sortKey.value = key;
};
const isMissingPayments = (row: ReportRow) => !row.order.payments;
const missingPayments = computed(() => rows.value.filter(isMissingPayments).length);
const shownRows = computed(() => (showsMissing.value ? rows.value.filter((row) => isMissingPayments(row) || justFilled.value.has(row.id)) : rows.value));
const countText = computed(() => (showsMissing.value
  ? `แสดง ${formatMoney(missingPayments.value)} รายการที่ยังไม่มีข้อมูลรับเงิน${hasMore.value ? ` จาก ${formatMoney(rows.value.length)} รายการที่โหลดแล้ว` : ""}`
  : `แสดง ${formatMoney(rows.value.length)} จาก ${formatMoney(Math.max(totals.value.count, rows.value.length))} รายการ`));

const sortedRows = computed(() => {
  const key = sortKey.value;
  const compare = key === "sold_at"
    ? (a: ReportRow, b: ReportRow) => getSortableTime(a.sold_at) - getSortableTime(b.sold_at)
    : isNumericKey(key)
      ? (a: ReportRow, b: ReportRow) => Number(a[key]) - Number(b[key])
      : (a: ReportRow, b: ReportRow) => String(a[key]).localeCompare(String(b[key]), "th", { numeric: true });
  return [...shownRows.value].sort((a, b) => (isAscending.value ? compare(a, b) : compare(b, a)));
});
const sortState = (key: SortKey) => (sortKey.value !== key ? undefined : isAscending.value ? "ascending" : "descending");

const orderNote = computed(() => {
  if (sortKey.value !== "sold_at" || isAscending.value) return hasMore.value ? "เรียงเฉพาะรายการที่แสดงอยู่" : "";
  return isOrdered.value || !hasMore.value ? "เรียงจากวันที่ขายล่าสุด" : "เรียงเฉพาะรายการที่แสดงอยู่ จากวันที่ขายล่าสุด";
});
/** ลำดับตามวันที่ขายจะข้ามรายการเก่าที่ไม่มีวันที่ขาย ต้องบอกแทนที่จะหายไปเงียบ ๆ */
const missingCount = computed(() => (isOrdered.value && !hasMore.value ? Math.max(0, totals.value.count - rows.value.length) : 0));
const profitClass = (value: number) => (value > 0 ? "rbc-text-ok" : value < 0 ? "rbc-text-danger" : "rbc-muted");
const isEmpty = computed(() => !rows.value.length && !totals.value.count);

/* ---------- ข้อมูลรับเงินของรายการขาย ---------- */
const paymentsDialog = ref<InstanceType<typeof OrderPaymentsDialog> | null>(null);
const onOrdersChanged = (orders: OrderRecord[]) => {
  const changed = new Map(orders.map((order) => [order.id, order]));
  if (showsMissing.value) justFilled.value = new Set([...justFilled.value, ...rows.value.filter((row) => changed.has(row.id) && isMissingPayments(row)).map((row) => row.id)]);
  // ค่าธรรมเนียมเปลี่ยนกำไร ยอดรวมด้านบนต้องขยับตามโดยไม่ต้องโหลดใหม่
  const profitChange = rows.value.reduce((sum, row) => (changed.has(row.id) ? sum + Number(changed.get(row.id)!.profit ?? 0) - row.profit : sum), 0);
  if (profitChange) totals.value = { ...totals.value, profit: Math.round((totals.value.profit + profitChange) * 100) / 100 };
  rows.value = rows.value.map((row) => (changed.has(row.id) ? toReportRow(changed.get(row.id)!) : row));
  void pending.load();
};
const reloadSales = () => {
  void loadReport();
  void pending.load();
};

watch(isMoneyTab, (isMoney) => {
  setShowsMissing(false);
  if (!isMoney && areSalesStale) void loadReport();
});

onMounted(() => {
  now.value = new Date();
  isMounted.value = true;
  if (!isMoneyTab.value) void loadReport();
  void pending.load();
  void bankAccounts.load();
});
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle"><span class="rbc-num">{{ isMoneyTab ? moneyPeriodText : periodText }}</span></TopbarTeleport>
    <TopbarTeleport v-if="!isMoneyTab" to="#rbc-topbar-actions">
      <UiButton variant="primary" icon="mdi-download" :loading="exporting" loading-text="กำลังเตรียมไฟล์" :disabled="loading || Boolean(loadError) || isEmpty" @click="exportCsv">ดาวน์โหลด CSV</UiButton>
    </TopbarTeleport>

    <div class="rbc-tabs tabs" role="group" aria-label="ส่วนของรายงาน">
      <button type="button" class="rbc-tab" :aria-pressed="!isMoneyTab" @click="chooseTab(false)">ยอดขาย</button>
      <button type="button" class="rbc-tab" :aria-pressed="isMoneyTab" @click="chooseTab(true)">เงินเข้าบัญชี<span v-if="pending.status.value === 'ready' && !pending.isTruncated.value && pending.items.value.length" class="rbc-badge rbc-badge--warn rbc-badge--plain rbc-num">รอเงินเข้า {{ formatMoney(pending.items.value.length) }}</span></button>
    </div>

    <div class="filters">
      <div class="rbc-seg filters__presets" role="group" aria-label="ช่วงเวลา">
        <button v-for="item in visiblePresets" :key="item.value" type="button" :aria-pressed="activePreset === item.value" :disabled="isFilterBusy" @click="choosePreset(item.value)">{{ item.label }}</button>
      </div>
      <UiField v-slot="{ id }" class="filters__month" label="จากเดือน">
        <input :id="id" class="rbc-input" :min="FIRST_MONTH" type="month" :value="fromMonth" :disabled="exporting" @change="chooseMonth('from', ($event.target as HTMLInputElement).value)">
      </UiField>
      <UiField v-slot="{ id }" class="filters__month" label="ถึงเดือน">
        <input :id="id" class="rbc-input" :min="FIRST_MONTH" type="month" :value="toMonth" :disabled="exporting" @change="chooseMonth('to', ($event.target as HTMLInputElement).value)">
      </UiField>
      <UiButton v-if="!preset" class="filters__clear" variant="ghost" icon="mdi-close" :disabled="isFilterBusy" @click="choosePreset('all')">ล้างช่วง</UiButton>
    </div>

    <template v-if="isMoneyTab">
      <p class="rbc-hint money-note">แท็บนี้นับตามวันที่เงินเข้า ไม่ใช่วันที่ขาย ยอดจึงอาจไม่เท่ากับแท็บยอดขาย · ดูได้ครั้งละไม่เกิน 12 เดือน</p>
      <UiNotice v-if="!moneyRange" class="money-note" tone="warn">ช่วงที่เลือกยาวเกิน 12 เดือน เลือกช่วงให้สั้นลง</UiNotice>
      <MoneyTab :range="moneyRange" :period-text="moneyPeriodText" :pending="pending" :bank-accounts="bankAccounts" @changed="areSalesStale = true" />
    </template>
    <div v-else-if="loadError && !loading" class="rbc-card">
      <LoadError title="โหลดรายงานไม่สำเร็จ" :message="loadError" @retry="loadReport" />
    </div>
    <div v-else-if="!loading && isEmpty" class="rbc-card">
      <UiEmpty title="ยังไม่มีรายการขายในช่วงนี้" text="ลองเลือกช่วงเวลาอื่น หรือบันทึกการขายจากหน้าสินค้า">
        <div class="rbc-quick">
          <UiButton v-if="preset !== 'all'" @click="choosePreset('all')">ดูทุกช่วงเวลา</UiButton>
          <UiButton variant="primary" :to="{ path: '/products', query: { status: 'ACTIVE' } }">ไปหน้าสินค้า</UiButton>
        </div>
      </UiEmpty>
    </div>

    <div v-else class="report">
      <div>
        <SalesFigures :totals="totals" :previous="previousTotals" :loading="loading" />
        <p v-if="!loading && compareText" class="rbc-hint rbc-num compare">{{ compareText }}<template v-if="undatedCount"> · ช่วงก่อนมี {{ undatedCount }} รายการที่ไม่มีวันที่ขาย จึงไม่ได้นำมาเทียบ</template></p>
      </div>

      <section class="rbc-card">
        <div class="rbc-card__head"><h2 class="rbc-card__title">ยอดขายตามแบรนด์</h2><span class="rbc-hint rbc-num head-right">{{ periodText }}</span></div>
        <div class="rbc-card__body">
          <div v-if="loading" class="rbc-stack"><div v-for="size in [90, 70, 50]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '18px' }" /></div>
          <BrandBars v-else :data="brands" two-columns />
        </div>
      </section>

      <section class="rbc-card">
        <div class="rbc-card__head table-head">
          <h2 class="rbc-card__title">รายการขาย</h2>
          <template v-if="!loading">
            <span class="rbc-hint rbc-num" role="status">{{ countText }}</span>
            <button v-if="missingPayments || showsMissing" type="button" class="rbc-chip rbc-num missing-chip" :aria-pressed="showsMissing" @click="setShowsMissing(!showsMissing)">ยังไม่มีข้อมูลรับเงิน {{ formatMoney(missingPayments) }}</button>
            <span class="rbc-hint head-right">{{ orderNote }}</span>
          </template>
        </div>
        <div v-if="loading" class="rbc-card__body rbc-stack" aria-busy="true"><div v-for="size in [95, 88, 92, 80, 86]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '20px' }" /></div>
        <template v-else>
          <div v-if="!sortedRows.length && showsMissing" class="rbc-card__body none-missing">
            <template v-if="hasMore">รายการที่โหลดแล้วมีข้อมูลรับเงินครบ</template>
            <template v-else>การขายในช่วงนี้มีข้อมูลรับเงินครบแล้ว <button type="button" class="rbc-link" @click="setShowsMissing(false)">ดูรายการขายทั้งหมด</button></template>
          </div>
          <div v-if="sortedRows.length || !showsMissing" class="rbc-tablewrap table-desktop">
            <table class="rbc-t">
              <thead>
                <tr>
                  <template v-for="column in COLUMNS" :key="column.key">
                    <th v-if="column.key === 'cost_price_at_sale'" scope="col">รับเงิน</th>
                    <th scope="col" :class="[column.numeric && 'rbc-r', column.className]" :aria-sort="sortState(column.key)">
                      <button type="button" @click="sortTable(column.key)">{{ column.label }}<v-icon v-if="sortKey === column.key" :icon="isAscending ? 'mdi-arrow-up' : 'mdi-arrow-down'" size="15" /></button>
                      <template v-if="column.key === 'name'"> <button type="button" class="sku-sort" :aria-pressed="sortKey === 'sku'" @click="sortTable('sku')">SKU<v-icon v-if="sortKey === 'sku'" :icon="isAscending ? 'mdi-arrow-up' : 'mdi-arrow-down'" size="15" /></button></template>
                    </th>
                  </template>
                  <th scope="col" class="col-id">เลขที่รายการ</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in sortedRows" :key="row.id">
                  <td class="nowrap rbc-num">{{ formatDateShort(row.sold_at) }}</td>
                  <td><div class="name" :title="row.name">{{ row.name }}</div><div class="minor rbc-num">{{ row.sku }}</div></td>
                  <td class="col-wide">{{ row.category_name }}</td>
                  <td>{{ row.brand_name }}</td>
                  <td>{{ row.sold_channel }}</td>
                  <td class="col-pay"><PaymentCell :order="row.order" :accounts="bankAccounts.accounts.value" @open="paymentsDialog?.open(row.order)" /></td>
                  <td class="rbc-r rbc-num">{{ formatMoney(row.cost_price_at_sale) }}</td>
                  <td class="rbc-r rbc-num strong">{{ formatMoney(row.sold_price) }}</td>
                  <td :class="['rbc-r rbc-num strong', profitClass(row.profit)]">{{ formatSigned(row.profit) }}</td>
                  <td class="col-id minor rbc-num">{{ row.id }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul class="table-phone">
            <li v-for="row in sortedRows" :key="row.id">
              <span class="strong">{{ row.name }}</span><span class="rbc-num strong right">{{ formatMoney(row.sold_price) }}</span>
              <span class="minor rbc-num">{{ formatDateShort(row.sold_at) }} · {{ row.sold_channel }} · {{ row.sku }}</span><span :class="['rbc-num right small', profitClass(row.profit)]"><span class="rbc-sr">กำไร </span>{{ formatSigned(row.profit) }}</span>
              <PaymentCell class="phone-pay" :order="row.order" :accounts="bankAccounts.accounts.value" @open="paymentsDialog?.open(row.order)" />
            </li>
          </ul>
          <div v-if="hasMore" class="more">
            <v-icon icon="mdi-information-outline" size="18" /><span>{{ showsMissing ? "ยังโหลดไม่ครบ อาจมีรายการที่ยังไม่มีข้อมูลรับเงินอีก กด “โหลดเพิ่ม” เพื่อดูต่อ" : "ตารางนี้ยังแสดงไม่ครบทุกรายการ ส่วนไฟล์ CSV มีครบทุกรายการของช่วงที่เลือก" }}</span>
            <UiButton size="sm" :loading="loadingMore" loading-text="กำลังโหลด" @click="loadMore">โหลดเพิ่ม</UiButton>
          </div>
          <div v-else-if="missingCount" class="more"><v-icon icon="mdi-information-outline" size="18" /><span>มีอีก {{ formatMoney(missingCount) }} รายการที่รวมในยอดแล้ว แต่ไม่อยู่ในตารางเพราะไม่มีวันที่ขาย ดูได้ในไฟล์ CSV</span></div>
        </template>
      </section>
    </div>
    <OrderPaymentsDialog ref="paymentsDialog" :bank-accounts="bankAccounts" @changed="onOrdersChanged" @reload="reloadSales" />
  </div>
</template>

<style scoped>
.tabs { margin-bottom: 14px; }
.money-note { margin-bottom: 14px; }
.col-pay > * { width: 168px; }
.phone-pay { grid-column: 1 / -1; justify-items: start; }
.filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin-bottom: 14px; }
.filters__month { width: 168px; }
.report { display: grid; gap: 14px; }
.report > * { min-width: 0; }
.compare { margin-top: 8px; }
.head-right { margin-left: auto; text-align: right; }
.name { max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.minor { font-size: 12.5px; color: var(--rbc-ink-3); }
.strong { font-weight: 600; }
.small { font-size: 12.5px; font-weight: 600; }
.right { text-align: right; }
.nowrap { white-space: nowrap; }
.sku-sort { margin-left: 8px; }
.table-phone { display: none; }
.missing-chip { height: 34px; font-size: 13px; }
.none-missing { color: var(--rbc-ink-2); }
.more { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 20px; border-top: 1px solid var(--rbc-line); font-size: 13px; color: var(--rbc-ink-2); }
.more > span { flex: 1; min-width: 200px; }
@media (max-width: 1399px) { .col-id { display: none; } .name { max-width: 240px; } .col-pay > * { width: 136px; } }
@media (max-width: 1270px) { .col-wide { display: none; } .col-pay > * { width: 128px; } }
@media (max-width: 720px) {
  .filters__clear { flex: 0 0 100%; justify-content: flex-start; }
  .filters__presets { display: flex; width: 100%; overflow-x: auto; scrollbar-width: none; }
  .filters__presets button { flex: 1 0 auto; justify-content: center; }
  .filters__month { flex: 1; width: auto; min-width: 0; }
  .table-head { flex-wrap: wrap; gap: 2px 12px; }
  .missing-chip { height: 44px; margin: 6px 0; }
  .table-head .head-right { flex: 0 0 100%; margin: 0; text-align: left; }
  .table-desktop { display: none; }
  .table-phone { display: block; margin: 0; padding: 0; list-style: none; }
  .table-phone li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 12px 14px; border-bottom: 1px solid var(--rbc-line); }
  .table-phone li:last-child { border-bottom: 0; }
  .more { padding: 12px 14px; }
}
</style>
