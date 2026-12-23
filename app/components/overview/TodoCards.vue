<script setup lang="ts">
import type { ProductRecord } from "~/composables/firestore/types";
import { formatMoney, getDueInfo } from "~/utils/format";
import { getDisplayStatus, isHiddenInStock, isStockOlderThan, LONG_STOCK_DAYS } from "~/utils/productState";

/** products = สินค้าที่ยังไม่ขายทั้งหมด */
const props = defineProps<{ products: ProductRecord[]; reservations: ReservationRecords }>();
const MAX_ROWS = 3;

const reserved = computed(() => props.products
  .filter((product) => getDisplayStatus(product) === "RESERVED")
  .map((product) => {
    const record = props.reservations.find(product);
    return { product, record, due: getDueInfo(record?.due_date) };
  })
  // เลยกำหนดก่อน แล้วใกล้ครบกำหนด แล้วมีข้อมูลแต่ไม่มีวัน ท้ายสุดคือยังไม่มีข้อมูล
  .sort((a, b) => (a.due?.days ?? (a.record ? 1e6 : 1e7)) - (b.due?.days ?? (b.record ? 1e6 : 1e7))));
const overdueCount = computed(() => reserved.value.filter((item) => item.due?.tone === "late").length);

const aged = computed(() => props.products.filter((product) => isStockOlderThan(product, LONG_STOCK_DAYS)));
const agedTotal = computed(() => aged.value.reduce((sum, product) => sum + (Number(product.sell_price) || 0), 0));
const hiddenCount = computed(() => props.products.filter((product) => getDisplayStatus(product) === "ACTIVE" && isHiddenInStock(product)).length);

const dueBadge = ({ record, due }: (typeof reserved.value)[number]) => {
  if (props.reservations.status.value !== "ready") return null;
  if (!record) return { text: "ยังไม่มีข้อมูลผู้จอง", tone: "sold" };
  if (!due) return { text: "ไม่มีวันครบกำหนด", tone: "sold" };
  return { text: due.label, tone: due.tone === "late" ? "danger" : due.tone === "soon" ? "warn" : "sold" };
};
</script>

<template>
  <div v-if="!reserved.length && !aged.length && !hiddenCount" class="rbc-card clear">
    <span class="rbc-badge rbc-badge--ok">ไม่มีงานค้าง</span>
    <p>ไม่มีสินค้าจองที่รอปิดขาย ไม่มีสินค้าค้างเกิน {{ LONG_STOCK_DAYS }} วัน และสินค้าพร้อมขายแสดงบนหน้าเว็บครบแล้ว</p>
  </div>
  <div v-else class="todo">
    <section class="rbc-card task">
      <h3 class="task__head"><span class="task__count rbc-num">{{ reserved.length }}</span>จองรอปิดขาย<span v-if="overdueCount" class="rbc-badge rbc-badge--danger rbc-badge--plain task__late">เลยกำหนด {{ overdueCount }}</span></h3>
      <ul v-if="reserved.length" class="rows">
        <li v-for="item in reserved.slice(0, MAX_ROWS)" :key="item.product.id">
          <NuxtLink :to="{ path: '/products', query: { status: 'RESERVED' } }">
            <UiPhoto :src="item.product.cover_image" />
            <span class="rows__text"><span class="rows__name" :title="item.product.name">{{ item.product.name }}</span><span class="rows__meta rbc-num">{{ item.product.sku }} · {{ formatMoney(item.product.sell_price) }} บาท</span></span>
            <span v-if="dueBadge(item)" :class="`rbc-badge rbc-badge--plain rbc-badge--${dueBadge(item)!.tone}`">{{ dueBadge(item)!.text }}</span>
          </NuxtLink>
        </li>
      </ul>
      <p v-else>ไม่มี</p>
      <p v-if="reserved.length && reservations.status.value === 'error'" class="rbc-hint">โหลดข้อมูลผู้จองไม่สำเร็จ จึงยังบอกวันครบกำหนดไม่ได้</p>
      <NuxtLink class="task__go" :to="{ path: '/products', query: { status: 'RESERVED' } }">ดูสินค้าที่จองทั้งหมด<v-icon icon="mdi-chevron-right" size="18" /></NuxtLink>
    </section>
    <section class="rbc-card task">
      <h3 class="task__head"><span class="task__count rbc-num">{{ aged.length }}</span>ค้างเกิน {{ LONG_STOCK_DAYS }} วัน</h3>
      <p v-if="aged.length">ราคาตั้งรวม <b class="rbc-num">{{ formatMoney(agedTotal) }} บาท</b> ลองปรับราคาหรือโพสต์ขายอีกรอบ</p>
      <p v-else>ไม่มี</p>
      <NuxtLink class="task__go" :to="{ path: '/products', query: { age: '90' } }">ดูสินค้าที่ค้าง<v-icon icon="mdi-chevron-right" size="18" /></NuxtLink>
    </section>
    <section class="rbc-card task">
      <h3 class="task__head"><span class="task__count rbc-num">{{ hiddenCount }}</span>ซ่อนจากหน้าเว็บ</h3>
      <p>{{ hiddenCount ? "สินค้าพร้อมขายที่ลูกค้ายังไม่เห็นบนหน้าเว็บ" : "ไม่มี" }}</p>
      <NuxtLink class="task__go" :to="{ path: '/products', query: { status: 'ACTIVE', show: '0' } }">ดูสินค้าที่ซ่อน<v-icon icon="mdi-chevron-right" size="18" /></NuxtLink>
    </section>
  </div>
</template>

<style scoped>
.clear { display: grid; justify-items: center; gap: 8px; padding: 28px 20px; text-align: center; color: var(--rbc-ink-2); }
.todo { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
.task { display: flex; flex-direction: column; min-width: 0; }
.task__head { display: flex; align-items: baseline; gap: 8px; padding: 16px 18px 6px; font-size: 14px; font-weight: 600; }
.task__count { font-size: 28px; line-height: 1.2; }
.task__late { margin-left: auto; align-self: center; }
.task > p { flex: 1; padding: 0 18px 14px; font-size: 13.5px; color: var(--rbc-ink-2); }
.task > p.rbc-hint { flex: none; font-size: 12.5px; }
.task__go { display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 18px; border-top: 1px solid var(--rbc-line); border-radius: 0 0 var(--rbc-r-lg) var(--rbc-r-lg); font-weight: 600; color: var(--rbc-accent-text); text-decoration: none; }
.task__go:hover { background: var(--rbc-accent-tint); }
.task .rows { flex: 1; margin-bottom: 8px; }
@media (max-width: 1100px) {
  .todo { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .task:first-child { grid-column: 1 / -1; }
}
@media (max-width: 720px) {
  .todo { grid-template-columns: minmax(0, 1fr); }
  .task__head, .task > p, .task__go { padding-left: 14px; padding-right: 14px; }
  .task .rows a { grid-template-columns: 40px minmax(0, 1fr); }
  .task .rows .rbc-badge { grid-column: 2; justify-self: start; }
}
</style>
<style>
/* แถวรูป ชื่อ และค่าทางขวา ใช้ทั้ง "ต้องทำ" และ "ขายล่าสุด" */
.rows { margin: 6px 0; padding: 0; list-style: none; }
.rows a { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 10px; align-items: center; min-height: 52px; padding: 7px 18px; color: inherit; text-decoration: none; }
.rows a:hover { background: var(--rbc-surface-2); }
.rows .rbc-vf { width: 40px; height: 40px; }
.rows .rbc-vf::after { inset: 3px; --l: 6px; }
.rows .rbc-vf__empty > span { display: none; }
.rows__text { min-width: 0; }
.rows__name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.rows__meta { font-size: 12.5px; color: var(--rbc-ink-3); }
@media (max-width: 720px) { .rows a { min-height: 56px; padding: 7px 14px; } }
</style>
