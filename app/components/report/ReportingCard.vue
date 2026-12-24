<script setup lang="ts">
import HolderTypeBadge from "~/components/payments/HolderTypeBadge.vue";
import LoadError from "~/components/LoadError.vue";
import type { AccountHolderType, BankAccountRecord, BankCode, OrderRecord } from "~/composables/firestore/types";
import { formatMoney } from "~/utils/format";
import { accountLabel } from "~/utils/paymentForm";
import {
  BANK_LABELS, REPORTING_AMOUNT_WITH_COUNT, REPORTING_COPY, REPORTING_COUNT_ALONE, REPORTING_COUNT_WITH_AMOUNT, REPORTING_NEAR_RATIO,
  describeReporting, getReportingKey, getReportingLevel, summarizeReporting,
} from "~/utils/payments";

/** version เปลี่ยนเมื่อมีเงินเข้าใหม่ ต้องโหลดยอดปีใหม่ */
const props = defineProps<{ accounts: BankAccountRecord[]; version: number }>();

const YEARS_SHOWN = 5;
const LEVEL_TONES = { empty: "sold", below: "sold", near: "warn", reached: "danger" } as const;

const { getReceivedPaymentOrders } = useOrdersFirestore();
const thisYear = new Date().getFullYear();
const years = Array.from({ length: YEARS_SHOWN }, (_, index) => thisYear - index);
const year = ref(thisYear);
const orders = shallowRef<OrderRecord[]>([]);
const status = ref<"loading" | "ready" | "truncated" | "error">("loading");
let latest = 0;

const load = async () => {
  const request = ++latest;
  status.value = "loading";
  try {
    const { items, truncated } = await getReceivedPaymentOrders(`${year.value}-01`, `${year.value}-12`);
    if (request !== latest) return;
    orders.value = items;
    status.value = truncated ? "truncated" : "ready";
  } catch (error) {
    if (request !== latest) return;
    console.error("โหลดสรุปรายปีไม่สำเร็จ", error);
    status.value = "error";
  }
};
watch([year, () => props.version], load, { immediate: true });

type Group = { key: string; bank: BankCode; holder_type: AccountHolderType; holder_name: string; accountIds: string[]; count: number; amount: number };

const summary = computed(() => summarizeReporting(orders.value, year.value, props.accounts));
/** รวมบัญชีที่ยังไม่มีเงินเข้าด้วย เจ้าของจะได้เห็นว่าบัญชีไหนนับรวมกัน */
const groups = computed(() => {
  const byKey = new Map<string, Group>(summary.value.groups.map((group) => [group.key, { ...group, accountIds: [...group.account_ids] }]));
  for (const account of props.accounts) {
    const key = getReportingKey(account, account.id);
    const group = byKey.get(key);
    if (group && !group.accountIds.includes(account.id)) group.accountIds.push(account.id);
    else if (!group && account.is_active) byKey.set(key, { key, bank: account.bank, holder_type: account.holder_type, holder_name: account.holder_name, accountIds: [account.id], count: 0, amount: 0 });
  }
  return [...byKey.values()].map((group) => {
    const level = getReportingLevel(group.count, group.amount);
    const accounts = props.accounts.filter((account) => group.accountIds.includes(account.id));
    const names = accounts.map((account) => `${accountLabel(account)}${account.is_active ? "" : " (ปิดใช้แล้ว)"}`).join(", ");
    // ครบ 400 ครั้งแล้วแถบจะเต็มค้าง จึงเปลี่ยนไปเทียบกับเกณฑ์จำนวนครั้งอย่างเดียว
    const countLimit = group.count < REPORTING_COUNT_WITH_AMOUNT ? REPORTING_COUNT_WITH_AMOUNT : REPORTING_COUNT_ALONE;
    return {
      ...group, level, left: describeReporting(group.count, group.amount),
      accountText: `${group.accountIds.length} บัญชี${names ? `: ${names}` : ""}`,
      meters: [
        { text: `${formatMoney(group.count)} / ${formatMoney(countLimit)} ครั้ง`, ratio: group.count / countLimit },
        { text: `${formatMoney(group.amount)} / ${formatMoney(REPORTING_AMOUNT_WITH_COUNT)} บาท`, ratio: group.amount / REPORTING_AMOUNT_WITH_COUNT },
      ].map((meter) => ({ ...meter, tone: level === "reached" ? "over" : meter.ratio >= REPORTING_NEAR_RATIO ? "warn" : "" })),
    };
  });
});
</script>

<template>
  <section class="rbc-card">
    <div class="rbc-card__head">
      <h2 class="rbc-card__title">สรุปรายปี ตามธนาคารและเจ้าของบัญชี</h2>
      <select v-model="year" class="rbc-select year" aria-label="ปี"><option v-for="item in years" :key="item" :value="item">ปี {{ item + 543 }}</option></select>
    </div>
    <div class="rbc-card__body rbc-stack intro">
      <UiNotice>{{ REPORTING_COPY.rule }}<br>{{ REPORTING_COPY.note }} <a class="rbc-link" :href="REPORTING_COPY.source.url" target="_blank" rel="noopener noreferrer">{{ REPORTING_COPY.source.label }}<span class="rbc-sr"> (เปิดแท็บใหม่)</span></a></UiNotice>
      <UiNotice>{{ REPORTING_COPY.disclaimer }}</UiNotice>
    </div>

    <div v-if="status === 'loading'" class="rbc-card__body rbc-stack" aria-busy="true"><div v-for="size in [90, 75]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '20px' }" /></div>
    <LoadError v-else-if="status === 'error'" title="โหลดสรุปรายปีไม่สำเร็จ" @retry="load" />
    <div v-else-if="status === 'truncated'" class="rbc-card__body"><UiNotice tone="warn">ปีนี้มีรายการมากเกินกว่าที่โหลดได้ครบ จึงไม่แสดงยอดรวม เพราะตัวเลขจะขาดไป</UiNotice></div>
    <p v-else-if="!groups.length" class="rbc-card__body rbc-muted">ยังไม่มีบัญชีรับเงินหรือเงินเข้าบัญชีในปีนี้</p>
    <template v-else>
      <div class="rbc-tablewrap desktop">
        <table class="rbc-t">
          <thead><tr><th scope="col">ธนาคาร · เจ้าของบัญชี</th><th scope="col">จำนวนครั้ง</th><th scope="col">ยอดที่นับ<small class="basis">สุทธิ ยกเว้นบัตรนับยอดเต็ม</small></th><th scope="col">เทียบเกณฑ์</th></tr></thead>
          <tbody>
            <tr v-for="group in groups" :key="group.key">
              <td><div class="strong">{{ BANK_LABELS[group.bank] }} · {{ group.holder_name }} <HolderTypeBadge :type="group.holder_type" /></div><div class="minor rbc-num">{{ group.accountText }}</div></td>
              <td v-for="meter in group.meters" :key="meter.text"><div :class="['meter', meter.tone && `meter--${meter.tone}`]"><div class="meter__bar" aria-hidden="true"><i :style="{ width: `${Math.min(100, meter.ratio * 100)}%` }" /></div><span class="rbc-num">{{ meter.text }}</span></div></td>
              <td><span :class="`rbc-badge rbc-badge--plain rbc-badge--${LEVEL_TONES[group.level]}`">{{ REPORTING_COPY.levels[group.level] }}</span><div v-if="group.left" class="left rbc-num">{{ group.left }}</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul class="phone">
        <li v-for="group in groups" :key="group.key">
          <div class="phone__top">
            <div><div class="strong">{{ BANK_LABELS[group.bank] }} · {{ group.holder_name }}</div><div class="minor rbc-num">{{ group.holder_type === "COMPANY" ? "บริษัท" : "ส่วนตัว" }} · {{ group.accountText }}</div></div>
            <span :class="`rbc-badge rbc-badge--plain rbc-badge--${LEVEL_TONES[group.level]}`">{{ REPORTING_COPY.levels[group.level] }}</span>
          </div>
          <div v-for="meter in group.meters" :key="meter.text" :class="['meter', meter.tone && `meter--${meter.tone}`]"><div class="meter__bar" aria-hidden="true"><i :style="{ width: `${Math.min(100, meter.ratio * 100)}%` }" /></div><span class="rbc-num">{{ meter.text }}</span></div>
          <div v-if="group.left" class="left rbc-num">{{ group.left }}</div>
        </li>
      </ul>
    </template>
    <div class="foot">
      <p v-if="status === 'ready' && summary.unassigned"><b class="rbc-num">เงินที่ยังไม่ระบุบัญชี {{ formatMoney(summary.unassigned.payments) }} รายการ {{ formatMoney(summary.unassigned.gross) }} บาท</b> ยังไม่ได้นับในส่วนนี้ เติมบัญชีได้ที่แท็บยอดขาย</p>
      รวมทุกบัญชีของเจ้าของคนเดียวกันในธนาคารเดียวกัน นับตามปีปฏิทิน (1 ม.ค. – 31 ธ.ค.) จากวันที่เงินเข้า ไม่ขึ้นกับช่วงเวลาที่เลือกด้านบน เงินสดไม่นับ · โอนและ COD นับยอดสุทธิหลังหักค่าธรรมเนียม เงินที่เข้าเป็นก้อนเดียวนับ 1 ครั้ง · บัตรเครดิตนับยอดเต็มก่อนหักค่าธรรมเนียม และนับ 1 ครั้งต่อการจ่าย 1 ครั้ง ตัวเลขจึงอาจไม่เท่ากับตาราง “เงินเข้าแต่ละบัญชี”
    </div>
  </section>
</template>

<style scoped>
.year { width: auto; min-width: 120px; margin-left: auto; }
.intro { gap: 10px; padding-bottom: 16px; }
.strong { font-weight: 600; }
.minor { font-size: 12.5px; color: var(--rbc-ink-3); }
.left { margin-top: 4px; font-size: 13px; font-weight: 600; line-height: 1.5; color: var(--rbc-ink-2); }
.basis { display: block; font-size: 12px; font-weight: 400; }
.meter { display: grid; gap: 3px; min-width: 150px; font-size: 12.5px; color: var(--rbc-ink-2); white-space: nowrap; }
.meter__bar { height: 8px; overflow: hidden; border-radius: 4px; background: var(--rbc-surface-3); }
.meter__bar i { display: block; height: 100%; border-radius: 4px; background: var(--rbc-ink-3); }
.meter--warn .meter__bar i { background: var(--rbc-warn-text); }
.meter--over .meter__bar i { background: var(--rbc-danger); }
.foot { padding: 12px 20px; border-top: 1px solid var(--rbc-line); font-size: 13px; line-height: 1.6; color: var(--rbc-ink-2); }
.foot p { margin-bottom: 6px; }
.phone { display: none; margin: 0; padding: 0; list-style: none; }
@media (max-width: 720px) {
  .rbc-card__head { flex-wrap: wrap; gap: 4px 12px; padding: 12px 14px; }
  .rbc-card__body { padding: 14px; }
  .desktop { display: none; }
  .phone { display: block; }
  .phone li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 14px; border-top: 1px solid var(--rbc-line); }
  .phone__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .phone__top > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .phone__top .rbc-badge { flex: none; }
  .phone .meter { min-width: 0; white-space: normal; }
  .foot { padding: 12px 14px; }
}
</style>
