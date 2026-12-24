<script setup lang="ts">
import LoadError from "~/components/LoadError.vue";
import type { BankAccountRecord } from "~/composables/firestore/types";
import { LONG_WAIT_DAYS, type PendingItem, type PendingPayments } from "~/composables/usePendingPayments";
import { formatDateShort, formatMoney } from "~/utils/format";
import { MAX_DEPOSIT_ORDERS, PAYMENT_METHOD_LABELS, toSatang } from "~/utils/payments";
import { accountLabel, resolvePaymentAccount } from "~/utils/paymentForm";

const props = defineProps<{ pending: PendingPayments; accounts: BankAccountRecord[] }>();
const emit = defineEmits<{ (e: "confirm", items: PendingItem[]): void }>();

const { status, isTruncated, load, items, total } = props.pending;
const selectedKeys = ref(new Set<string>());
const selected = computed(() => items.value.filter((item) => selectedKeys.value.has(item.key)));
const selectedTotal = computed(() => selected.value.reduce((sum, item) => sum + toSatang(item.payment.amount), 0) / 100);
const isAllSelected = computed(() => items.value.length > 0 && selected.value.length === items.value.length);
/** ยืนยันได้ครั้งละจำกัด นับเป็นการขาย ไม่ใช่ก้อน */
const isTooMany = computed(() => new Set(selected.value.map((item) => item.order.id)).size > MAX_DEPOSIT_ORDERS);

const toggle = (key: string) => {
  const next = new Set(selectedKeys.value);
  if (!next.delete(key)) next.add(key);
  selectedKeys.value = next;
};
const toggleAll = () => { selectedKeys.value = new Set(isAllSelected.value ? [] : items.value.map((item) => item.key)); };
const clear = () => { selectedKeys.value = new Set(); };

const accountText = (item: PendingItem) => {
  const account = resolvePaymentAccount(item.payment, props.accounts);
  return account ? accountLabel(account) : "ยังไม่ระบุบัญชี";
};
defineExpose({ clear });
</script>

<template>
  <section class="rbc-card">
    <div class="rbc-card__head head">
      <h2 class="rbc-card__title">รอเงินเข้า</h2>
      <span v-if="status === 'ready' && items.length && !isTruncated" class="rbc-hint rbc-num">{{ formatMoney(items.length) }} รายการ · {{ formatMoney(total) }} บาท</span>
      <span class="rbc-hint head__right">แสดงทุกรายการที่ยังรอ ไม่ขึ้นกับช่วงเวลา</span>
    </div>
    <div v-if="status === 'loading'" class="rbc-card__body rbc-stack" aria-busy="true"><div v-for="size in [90, 80]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '20px' }" /></div>
    <LoadError v-else-if="status === 'error'" title="โหลดรายการรอเงินเข้าไม่สำเร็จ" @retry="load" />
    <div v-else-if="!items.length" class="clear"><span class="rbc-badge rbc-badge--ok">ไม่มีเงินรอเข้า</span><p>เงินจากการขายทุกรายการเข้าบัญชีครบแล้ว</p></div>
    <template v-else>
      <div v-if="isTruncated" class="truncated"><UiNotice tone="warn">มีรายการรอเงินเข้ามากเกินกว่าที่โหลดได้ครบ จึงไม่แสดงยอดรวม ยืนยันรายการที่เห็นก่อน แล้วรายการที่เหลือจะขึ้นมา</UiNotice></div>
      <div class="all">
        <label><span class="check"><input type="checkbox" :checked="isAllSelected" :indeterminate="selected.length > 0 && !isAllSelected" @change="toggleAll"></span>เลือกทั้งหมด</label>
        <span class="head__right rbc-hide-phone">ขนส่งโอน COD รวมมาหลายรายการ ให้เลือกแล้วยืนยันเป็นเงินก้อนเดียว</span>
      </div>
      <ul class="rows-pending">
        <li v-for="item in items" :key="item.key" :class="selectedKeys.has(item.key) && 'on'">
          <label class="check"><input type="checkbox" :checked="selectedKeys.has(item.key)" :aria-label="`เลือก ${item.order.product_snapshot?.name ?? ''}`" @change="toggle(item.key)"></label>
          <div class="text">
            <div class="text__name" :title="item.order.product_snapshot?.name">{{ item.order.product_snapshot?.name || "ไม่มีชื่อสินค้า" }}</div>
            <div class="text__meta rbc-num">{{ PAYMENT_METHOD_LABELS[item.payment.method] }} · {{ accountText(item) }} · ขาย {{ formatDateShort(item.order.sold_at, "ไม่มีวันที่") }}<template v-if="item.waitingDays !== null"> · <span :class="item.waitingDays >= LONG_WAIT_DAYS && 'text__late'">{{ item.waitingDays ? `รอมา ${item.waitingDays} วัน` : "ขายวันนี้" }}</span></template></div>
          </div>
          <b class="amount rbc-num">{{ formatMoney(item.payment.amount) }} <small>บาท</small></b>
          <UiButton class="go" size="sm" @click="emit('confirm', [item])">ยืนยันเงินเข้า</UiButton>
        </li>
      </ul>
      <div v-if="selected.length" class="bar" role="status">
        <div>เลือก {{ selected.length }} รายการ<small class="rbc-num">{{ isTooMany ? `ยืนยันได้ครั้งละไม่เกิน ${MAX_DEPOSIT_ORDERS} การขาย` : `รวม ${formatMoney(selectedTotal)} บาท` }}</small></div>
        <UiButton class="bar__clear" variant="ghost" size="sm" @click="clear">ยกเลิกการเลือก</UiButton>
        <UiButton class="bar__confirm" variant="primary" icon="mdi-check" :disabled="isTooMany" @click="emit('confirm', selected)">{{ selected.length > 1 ? "ยืนยันเป็นเงินก้อนเดียว" : "ยืนยันเงินเข้า" }}</UiButton>
      </div>
    </template>
  </section>
</template>

<style scoped>
.head__right { margin-left: auto; text-align: right; }
.clear { display: grid; justify-items: center; gap: 8px; padding: 28px 20px; text-align: center; color: var(--rbc-ink-2); }
.truncated { padding: 14px 16px; }
.all { display: flex; align-items: center; gap: 4px; min-height: 44px; padding: 0 16px 0 8px; border-bottom: 1px solid var(--rbc-line); background: var(--rbc-surface-2); font-size: 13px; color: var(--rbc-ink-2); }
.all label { display: flex; align-items: center; font-weight: 500; cursor: pointer; }
.check { display: grid; place-items: center; width: 44px; height: 44px; cursor: pointer; }
.check input { width: 20px; height: 20px; margin: 0; accent-color: var(--rbc-accent); cursor: pointer; }
.rows-pending { margin: 0; padding: 0; list-style: none; }
.rows-pending li { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto; gap: 4px 12px; align-items: center; padding: 8px 16px 8px 8px; border-bottom: 1px solid var(--rbc-line); }
.rows-pending li:last-child { border-bottom: 0; }
.rows-pending .on { background: var(--rbc-accent-tint); }
.text { min-width: 0; }
.text__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.text__meta { font-size: 12.5px; color: var(--rbc-ink-3); }
.on .text__meta, .on .amount small { color: var(--rbc-ink-2); }
.text__late { font-weight: 600; color: var(--rbc-warn-text); }
.amount { font-weight: 600; text-align: right; white-space: nowrap; }
.amount small { font-size: 12.5px; font-weight: 400; color: var(--rbc-ink-3); }
.bar { position: sticky; bottom: 12px; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 12px; padding: 10px 12px 10px 16px; border-radius: var(--rbc-r-lg); background: var(--rbc-ink); color: var(--rbc-bg); box-shadow: var(--rbc-shadow-pop); font-weight: 600; }
.bar small { display: block; font-size: 12.5px; font-weight: 400; }
.bar__clear { margin-left: auto; color: inherit; }
.bar__clear:hover { background: transparent; text-decoration: underline; }
.bar :deep(.rbc-btn:focus-visible) { outline-color: var(--rbc-bg); }
@media (max-width: 720px) {
  .head { flex-wrap: wrap; gap: 4px 12px; padding: 12px 14px; }
  .head .head__right { flex: 0 0 100%; margin: 0; text-align: left; }
  .all { padding-left: 4px; }
  .rows-pending li { grid-template-columns: 44px minmax(0, 1fr) auto; padding: 8px 14px 10px 4px; }
  .rows-pending .go { grid-column: 2 / -1; justify-self: start; }
  .bar { bottom: calc(72px + env(safe-area-inset-bottom)); margin: 10px; }
  .bar .bar__confirm { flex: 1 0 100%; }
}
</style>
