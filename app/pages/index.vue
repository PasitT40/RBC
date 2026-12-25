<script setup lang="ts">
import LoadError from "~/components/LoadError.vue";
import TodoCards from "~/components/overview/TodoCards.vue";
import BrandBars from "~/components/sales/BrandBars.vue";
import SalesFigures from "~/components/sales/SalesFigures.vue";
import SalesTrendChart from "~/components/sales/SalesTrendChart.vue";
import type { PageCursor, ProductRecord } from "~/composables/firestore/types";
import { formatDateLong, formatDateRange, formatDateShort, formatMoney } from "~/utils/format";
import type { SalesPeriod } from "~/utils/salesPeriod";

const PERIODS: { value: SalesPeriod; label: string }[] = [
  { value: "month", label: "เดือนนี้" },
  { value: "3m", label: "3 เดือน" },
  { value: "year", label: "ปีนี้" },
  { value: "all", label: "ทั้งหมด" },
];

const appToast = useAppToast();
const { getProductsPage } = useProductsFirestore();
const reservations = useReservationRecords();
const pending = usePendingPayments();
const {
  period, setPeriod, loading, error, load, now, dates, stock, isStockLoaded, loadStock,
  totals, previousTotals, undatedCount, brands, months, recentOrders,
} = useDashboard();

// วันที่บนเครื่องผู้ใช้อาจไม่ตรงกับวันที่ generate หน้าเว็บ จึงรอให้ mount ก่อน
const today = ref("");
const periodLabel = computed(() => PERIODS.find((item) => item.value === period.value)?.label ?? "");
const caption = computed(() => {
  if (!today.value) return "";
  if (!dates.value) return "รวมทุกช่วงเวลา ไม่มีการเทียบ";
  const { current, previous } = dates.value;
  return `${formatDateRange(current.from, current.to)} เทียบกับ ${formatDateRange(previous.from, previous.to)}`;
});
const hasSales = computed(() => totals.value.count > 0);
const hasAnyMonth = computed(() => months.value.some((row) => row.count > 0));

/* ---------- ต้องทำ: แยกจากยอดขาย โหลดพลาดส่วนหนึ่งอีกส่วนยังใช้ได้ ---------- */
const unsold = shallowRef<ProductRecord[]>([]);
const todoStatus = ref<"loading" | "ready" | "error">("loading");

const loadTodo = async () => {
  todoStatus.value = "loading";
  try {
    const all: ProductRecord[] = [];
    let cursor: PageCursor;
    // หน้าหนึ่งอาจมีแต่สินค้าที่ลบแล้วจนว่าง แต่ยังมีหน้าถัดไป
    while (true) {
      const page = await getProductsPage({ excludeSold: true, pageSize: 200, cursor });
      all.push(...page.items);
      if (!page.hasMore || !page.nextCursor) break;
      cursor = page.nextCursor;
    }
    unsold.value = all;
    todoStatus.value = "ready";
  } catch (cause) {
    console.error("โหลดรายการที่ต้องทำไม่สำเร็จ", cause);
    todoStatus.value = "error";
  }
};

const stockItems = computed(() => [
  { label: "ยังไม่ขาย", value: (stock.value?.active_products ?? 0) + (stock.value?.reserved_products ?? 0) },
  { label: "พร้อมขาย", value: stock.value?.active_products },
  { label: "จอง", value: stock.value?.reserved_products },
  { label: "แสดงบนหน้าเว็บ (รวมที่ขายแล้ว)", value: stock.value?.visible_products },
  { label: "เคยลงทั้งหมด", value: stock.value?.total_products },
]);

onMounted(() => {
  today.value = formatDateLong(new Date());
  void loadTodo();
  void reservations.load();
  void pending.load();
  void load();
  loadStock().catch((cause) => console.error("โหลดจำนวนสต็อกไม่สำเร็จ", cause));
});
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle"><span>{{ today }}</span></TopbarTeleport>

    <div class="sechead"><h2>ต้องทำ</h2><span class="sechead__cap">กดเพื่อไปยังรายการที่กรองไว้แล้ว</span></div>
    <div v-if="todoStatus === 'loading'" class="todo-loading" aria-busy="true" aria-label="กำลังโหลดรายการที่ต้องทำ">
      <div v-for="index in 4" :key="index" class="rbc-card"><div class="rbc-sk" style="width: 40%; height: 24px" /><div class="rbc-sk" /><div class="rbc-sk" style="width: 70%" /></div>
    </div>
    <UiNotice v-else-if="todoStatus === 'error'" tone="danger">
      <b>โหลดรายการที่ต้องทำไม่สำเร็จ</b> ยอดขายด้านล่างยังดูได้ตามปกติ
      <template #actions><UiButton size="sm" icon="mdi-refresh" @click="loadTodo">ลองใหม่</UiButton></template>
    </UiNotice>
    <TodoCards v-else :products="unsold" :reservations="reservations" :pending="pending" />

    <div v-if="isStockLoaded" class="stock"><span>สต็อกตอนนี้</span><span v-for="item in stockItems" :key="item.label">{{ item.label }} <b class="rbc-num">{{ formatMoney(item.value ?? 0) }}</b></span></div>

    <div class="sechead">
      <h2>ยอดขาย</h2><span class="sechead__cap rbc-num">{{ caption }}</span>
      <div class="rbc-seg sechead__right" role="group" aria-label="ช่วงเวลา">
        <button v-for="item in PERIODS" :key="item.value" type="button" :aria-pressed="period === item.value" :disabled="loading" @click="setPeriod(item.value)">{{ item.label }}</button>
      </div>
    </div>

    <div v-if="error && !loading" class="rbc-card">
      <LoadError title="โหลดยอดขายไม่สำเร็จ" :message="appToast.resolveErrorMessage(error)" @retry="load" />
    </div>
    <template v-else>
      <div v-if="!loading && !hasSales" class="rbc-card">
        <UiEmpty title="ยังไม่มีการขายในช่วงนี้" text="เมื่อบันทึกการขาย ยอดขาย ต้นทุน และกำไรจะแสดงที่นี่">
          <UiButton :to="{ path: '/products', query: { status: 'ACTIVE' } }">ไปหน้าสินค้าพร้อมขาย</UiButton>
        </UiEmpty>
      </div>
      <SalesFigures v-else :totals="totals" :previous="previousTotals" :loading="loading" />
      <p v-if="!loading && hasSales && undatedCount" class="rbc-hint undated">ช่วงก่อนมี {{ undatedCount }} รายการที่ไม่มีวันที่ขาย จึงไม่ได้นำมาเทียบ</p>

      <div class="two">
        <section class="rbc-card">
          <div class="rbc-card__head trend-head">
            <h3 class="rbc-card__title">ยอดขายและกำไร 12 เดือนล่าสุด</h3>
            <div class="legend"><span><i style="background: var(--rbc-chart-1)" />ยอดขาย</span><span><i style="background: var(--rbc-chart-2)" />กำไร</span></div>
          </div>
          <div class="rbc-card__body trend-body">
            <div v-if="loading" class="rbc-sk" style="height: 290px" />
            <SalesTrendChart v-else-if="hasAnyMonth" :data="months" />
            <p v-else class="none">ยังไม่มียอดขายใน 12 เดือนล่าสุด</p>
          </div>
        </section>
        <section class="rbc-card">
          <div class="rbc-card__head"><h3 class="rbc-card__title">ยอดขายตามแบรนด์</h3><span class="rbc-hint sechead__right">{{ periodLabel }}</span></div>
          <div class="rbc-card__body">
            <div v-if="loading" class="rbc-stack"><div v-for="size in [90, 76, 60, 44, 30]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '18px' }" /></div>
            <template v-else>
              <BrandBars :data="brands" :limit="5" />
              <div class="brand-more"><NuxtLink class="rbc-link" to="/report">ดูรายงานทั้งหมด</NuxtLink></div>
            </template>
          </div>
        </section>
      </div>

      <template v-if="!loading && recentOrders.length">
        <div class="sechead"><h2>ขายล่าสุด</h2><span class="sechead__cap">{{ recentOrders.length }} รายการ</span><NuxtLink class="rbc-link sechead__right" to="/report">ดูรายการขายทั้งหมด</NuxtLink></div>
        <div class="rbc-card">
          <ul class="rows">
            <li v-for="order in recentOrders" :key="order.id">
              <NuxtLink to="/report">
                <UiPhoto :src="order.product_snapshot?.cover_image" />
                <span class="rows__text">
                  <span class="rows__name" :title="order.product_snapshot?.name">{{ order.product_snapshot?.name || "ไม่มีชื่อสินค้า" }}</span>
                  <span class="rows__meta">{{ formatDateShort(order.sold_at, "ไม่มีวันที่ขาย") }} · {{ order.sold_channel || "ไม่ระบุช่องทาง" }}</span>
                </span>
                <b class="recent-price rbc-num">{{ formatMoney(order.sold_price) }} บาท</b>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.sechead { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 28px 0 12px; }
.sechead:first-of-type { margin-top: 0; }
.sechead h2 { font-size: 18px; font-weight: 600; line-height: 1.4; }
.sechead__cap { font-size: 13px; color: var(--rbc-ink-3); }
.sechead__right { margin-left: auto; }
.todo-loading { display: grid; grid-template-columns: 1.5fr 1fr 1fr 1fr; gap: 14px; }
.todo-loading > div { display: grid; gap: 12px; padding: 18px; min-height: 160px; align-content: start; }
.stock { display: flex; flex-wrap: wrap; gap: 6px 22px; margin-top: 12px; padding: 10px 18px; border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-md); font-size: 13.5px; color: var(--rbc-ink-2); }
.stock b { font-weight: 600; color: var(--rbc-ink); }
.undated { margin-top: 8px; }
.two { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 14px; margin-top: 14px; align-items: start; }
.legend { display: flex; gap: 16px; margin-left: auto; font-size: 13px; color: var(--rbc-ink-2); }
.legend i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 2px; }
.trend-body { padding-top: 14px; }
.brand-more { margin-top: 14px; }
.none { padding: 48px 0; text-align: center; color: var(--rbc-ink-3); }
.recent-price { font-weight: 600; white-space: nowrap; }
@media (max-width: 1400px) {
  .todo-loading { grid-template-columns: repeat(3, 1fr); }
  .todo-loading > div:first-child { grid-column: 1 / -1; }
}
@media (max-width: 1240px) { .two { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 720px) {
  .sechead > .rbc-seg { display: flex; width: 100%; margin: 4px 0 0; }
  .sechead > .rbc-seg button { flex: 1; justify-content: center; padding: 0 4px; }
  .todo-loading { grid-template-columns: 1fr; }
  .stock { padding: 10px 14px; }
  .trend-head { flex-wrap: wrap; }
  .legend { flex: 0 0 100%; margin: 0; }
}
</style>
