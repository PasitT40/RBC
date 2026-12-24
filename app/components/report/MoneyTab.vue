<script setup lang="ts">
import LoadError from "~/components/LoadError.vue";
import DepositDialog from "~/components/payments/DepositDialog.vue";
import PendingPaymentsCard from "./PendingPaymentsCard.vue";
import ReportingCard from "./ReportingCard.vue";
import type { OrderRecord, PaymentAccountSnapshot } from "~/composables/firestore/types";
import type { BankAccountList } from "~/composables/useBankAccountList";
import type { PendingPayments } from "~/composables/usePendingPayments";
import { downloadCsv } from "~/utils/csv";
import { formatMoney } from "~/utils/format";
import { BANK_LABELS, PAYMENT_METHOD_LABELS, summarizeAccounts, toSatang, type MonthRange } from "~/utils/payments";
import { accountLabel, bankAndHolder, resolvePaymentAccount } from "~/utils/paymentForm";
import { toDateKey, toLocalDate } from "~/utils/salesPeriod";

/** range = null คือช่วงที่เลือกยาวเกินไป */
const props = defineProps<{ range: MonthRange | null; periodText: string; pending: PendingPayments; bankAccounts: BankAccountList }>();
const emit = defineEmits<{ (e: "changed"): void }>();

const { getReceivedPaymentOrders } = useOrdersFirestore();
const toast = useAppToast();

const orders = shallowRef<OrderRecord[]>([]);
const status = ref<"loading" | "ready" | "truncated" | "error">("loading");
const errorText = ref("");
const reportingVersion = ref(0);
let latest = 0;

const load = async () => {
  const request = ++latest;
  if (!props.range) return;
  const { fromMonth, toMonth } = props.range;
  status.value = "loading";
  try {
    const { items, truncated } = await getReceivedPaymentOrders(fromMonth, toMonth);
    if (request !== latest) return;
    orders.value = items;
    status.value = truncated ? "truncated" : "ready";
  } catch (error) {
    if (request !== latest) return;
    console.error("โหลดเงินเข้าบัญชีไม่สำเร็จ", error);
    errorText.value = toast.resolveErrorMessage(error, "โหลดเงินเข้าบัญชีไม่สำเร็จ");
    status.value = "error";
  }
};
watch(() => `${props.range?.fromMonth}|${props.range?.toMonth}`, load, { immediate: true });

const accounts = computed(() => props.bankAccounts.accounts.value);
const summary = computed(() => (props.range && status.value === "ready" ? summarizeAccounts(orders.value, props.range, accounts.value) : null));

/** ยอดรอเข้ารู้แน่เมื่อโหลดครบเท่านั้น */
const isPendingKnown = computed(() => props.pending.status.value === "ready" && !props.pending.isTruncated.value);
const pendingByAccount = computed(() => {
  const sums = new Map<string | null, number>();
  for (const { payment } of props.pending.items.value) sums.set(payment.account_id, (sums.get(payment.account_id) ?? 0) + toSatang(payment.amount));
  return new Map([...sums].map(([id, satang]) => [id, satang / 100]));
});

type AccountRow = { id: string; account: PaymentAccountSnapshot; isClosed: boolean; net: number; credits: number; fee: number; pending: number };
const rows = computed<AccountRow[]>(() => {
  if (!summary.value) return [];
  const received = new Map(summary.value.accounts.map((row) => [row.account_id!, row]));
  const waiting = new Map(props.pending.items.value.flatMap(({ payment }) => (payment.account_id && payment.account ? [[payment.account_id, payment.account] as const] : [])));
  const known = accounts.value.filter((account) => account.is_active || received.has(account.id) || waiting.has(account.id));
  // บัญชีที่โหลดไม่ได้ใช้ชื่อที่เก็บไว้กับรายการรับเงิน
  const missing = [...new Set([...received.keys(), ...waiting.keys()])].filter((id) => !accounts.value.some((account) => account.id === id));
  return [
    ...known.map((account) => ({ id: account.id, account: account as PaymentAccountSnapshot, isClosed: !account.is_active })),
    ...missing.flatMap((id) => { const account = received.get(id)?.account ?? waiting.get(id); return account ? [{ id, account, isClosed: false }] : []; }),
  ].map((row) => {
    const figures = received.get(row.id);
    return { ...row, net: figures?.net ?? 0, credits: figures?.credits ?? 0, fee: figures?.fee ?? 0, pending: pendingByAccount.value.get(row.id) ?? 0 };
  });
});
const sumRows = (pick: (row: AccountRow) => number) => rows.value.reduce((sum, row) => sum + toSatang(pick(row)), 0) / 100;
const totals = computed(() => ({ net: sumRows((row) => row.net), fee: sumRows((row) => row.fee), pending: sumRows((row) => row.pending), credits: rows.value.reduce((sum, row) => sum + row.credits, 0) }));
const others = computed(() => (summary.value ? [
  { name: "เงินสด", text: "ไม่เข้าบัญชี", net: summary.value.cash.net, credits: summary.value.cash.payments, fee: 0, pending: 0 },
  { name: "ยังไม่ระบุบัญชี", text: "เติมบัญชีได้ที่แท็บยอดขาย", net: summary.value.unassigned?.net ?? 0, credits: summary.value.unassigned?.credits ?? 0, fee: summary.value.unassigned?.fee ?? 0, pending: pendingByAccount.value.get(null) ?? 0 },
] : []));
const cancelled = computed(() => {
  const { bank, cash } = summary.value?.cancelled ?? {};
  return { count: (bank?.payments ?? 0) + (cash?.payments ?? 0), amount: (toSatang(bank?.gross) + toSatang(cash?.gross)) / 100 };
});

const figures = computed(() => {
  const isReady = Boolean(summary.value);
  const count = props.pending.items.value.length;
  return [
    { label: "เงินเข้าบัญชี (สุทธิ)", value: isReady ? totals.value.net : null, unit: "บาท", note: "หลังหักค่าธรรมเนียม" },
    { label: "จำนวนครั้งที่เงินเข้า", value: isReady ? totals.value.credits : null, unit: "ครั้ง", note: "เงินก้อนเดียวนับ 1 ครั้ง" },
    { label: "ค่าธรรมเนียม", value: isReady ? totals.value.fee : null, unit: "บาท", note: "ไม่หักจากกำไร" },
    { label: "รอเงินเข้า", value: isPendingKnown.value ? props.pending.total.value : null, unit: "บาท", note: isPendingKnown.value ? `${formatMoney(count)} รายการ · ทุกช่วงเวลา` : "ทุกช่วงเวลา", tone: isPendingKnown.value && count ? "rbc-text-warn" : "", hasList: count > 0 },
  ];
});
const orDash = (value: number) => (value ? formatMoney(value) : "–");

/* ---------- ยืนยันเงินเข้า ---------- */
const depositDialog = ref<InstanceType<typeof DepositDialog> | null>(null);
const pendingCard = ref<InstanceType<typeof PendingPaymentsCard> | null>(null);
const refresh = () => {
  void props.pending.load();
  void load();
  reportingVersion.value += 1;
};
const onSaved = () => {
  pendingCard.value?.clear();
  refresh();
  emit("changed");
};

const goToPending = () => {
  const card = document.getElementById("pending");
  card?.scrollIntoView({ block: "start" });
  card?.focus({ preventScroll: true });
};

// มาจากการ์ดภาพรวม เลื่อนหลังส่วนที่อยู่เหนือรายการโหลดครบ ไม่อย่างนั้นรายการจะถูกดันลงไปอีก
const route = useRoute();
let isScrollDue = route.hash === "#pending";
watch(() => [props.bankAccounts.status.value, props.pending.status.value, status.value], async (states) => {
  if (!isScrollDue || states.includes("loading")) return;
  isScrollDue = false;
  await nextTick();
  document.getElementById("pending")?.scrollIntoView({ block: "start" });
}, { immediate: true, flush: "post" });

/* ---------- CSV ---------- */
const exportCsv = () => {
  const range = props.range;
  if (!summary.value || !range) return;
  // ไม่รวมการขายที่ยกเลิก ยอดในไฟล์จะได้ตรงกับหน้าจอ
  const lines = orders.value.filter((order) => order.status === "CONFIRMED").flatMap((order) => (order.payments ?? []).flatMap((payment) => {
    const month = payment.received_date?.slice(0, 7);
    return month && month >= range.fromMonth && month <= range.toMonth ? [{ order, payment, account: resolvePaymentAccount(payment, accounts.value) }] : [];
  })).sort((a, b) => b.payment.received_date!.localeCompare(a.payment.received_date!));
  if (!lines.length) {
    toast.error("ช่วงนี้ยังไม่มีเงินเข้าให้ดาวน์โหลด");
    return;
  }

  // รหัสก้อนยาวและอ่านไม่ออก ใช้เลขเรียงแทนเพื่อบอกว่าแถวไหนเข้ามาพร้อมกัน
  const sizes = new Map<string, number>();
  for (const { payment } of lines) if (payment.bank_deposit_id) sizes.set(payment.bank_deposit_id, (sizes.get(payment.bank_deposit_id) ?? 0) + 1);
  const shared = [...sizes].filter(([, size]) => size > 1).map(([id]) => id);
  const header = ["วันที่เงินเข้า", "สินค้า", "SKU", "วันที่ขาย", "วิธีรับเงิน", "บัญชีรับเงิน", "ธนาคาร", "เจ้าของบัญชี", "ประเภทบัญชี", "จำนวนเงิน", "ค่าธรรมเนียม", "เข้าสุทธิ", "เงินก้อนเดียวกัน", "สลิป", "เลขที่รายการ"];
  const formatKey = (key: string) => key.split("-").reverse().join("/");
  const toCsvDate = (value: unknown) => {
    const date = toLocalDate(value);
    return date ? formatKey(toDateKey(date)) : "-";
  };
  downloadCsv(`money-received-${range.fromMonth}-${range.toMonth}.csv`, [header, ...lines.map(({ order, payment, account }) => [
    formatKey(payment.received_date!),
    order.product_snapshot?.name ?? "-",
    order.product_snapshot?.sku ?? "-",
    toCsvDate(order.sold_at),
    PAYMENT_METHOD_LABELS[payment.method],
    payment.method === "CASH" ? "" : account ? accountLabel(account) : "ยังไม่ระบุบัญชี",
    account ? BANK_LABELS[account.bank] : "",
    account?.holder_name ?? "",
    account ? (account.holder_type === "COMPANY" ? "บริษัท" : "ส่วนตัว") : "",
    payment.amount,
    payment.fee,
    (toSatang(payment.amount) - toSatang(payment.fee)) / 100,
    shared.includes(payment.bank_deposit_id ?? "") ? `ก้อนที่ ${shared.indexOf(payment.bank_deposit_id!) + 1}` : "",
    payment.slip_path ? "มี" : "ไม่มี",
    order.id,
  ])]);
  toast.success(`ดาวน์โหลดไฟล์เงินเข้าแล้ว ${formatMoney(lines.length)} รายการ`);
};
</script>

<template>
  <TopbarTeleport to="#rbc-topbar-actions"><UiButton variant="primary" icon="mdi-download" :disabled="!summary" @click="exportCsv">ดาวน์โหลด CSV เงินเข้า</UiButton></TopbarTeleport>

  <div class="money">
    <UiNotice v-if="range && status === 'truncated'" tone="warn">ช่วงนี้มีรายการมากเกินกว่าที่โหลดได้ครบ จึงไม่แสดงยอดรวม เพราะตัวเลขจะขาดไป เลือกช่วงให้สั้นลง</UiNotice>
    <UiNotice v-if="bankAccounts.status.value === 'error'" tone="warn">
      โหลดบัญชีรับเงินไม่สำเร็จ แสดงชื่อบัญชีตามที่บันทึกไว้กับรายการรับเงิน
      <template #actions><UiButton size="sm" icon="mdi-refresh" @click="bankAccounts.load">ลองใหม่</UiButton></template>
    </UiNotice>

    <dl class="rbc-card figures" :aria-busy="status === 'loading'">
      <div v-for="figure in figures" :key="figure.label" class="figure">
        <dt>{{ figure.label }}</dt>
        <dd :class="['figure__value rbc-num', figure.tone]">{{ formatMoney(figure.value) }} <small>{{ figure.unit }}</small></dd>
        <dd class="figure__note rbc-num">{{ figure.note }}</dd>
        <dd v-if="figure.hasList"><button type="button" class="rbc-link figure__go" @click="goToPending">ดูรายการ ›</button></dd>
      </div>
    </dl>

    <section v-if="range" class="rbc-card">
      <div class="rbc-card__head head"><h2 class="rbc-card__title">เงินเข้าแต่ละบัญชี</h2><span class="rbc-hint rbc-num head__right">{{ periodText }} · ตามวันที่เงินเข้า</span></div>
      <div v-if="status === 'loading'" class="rbc-card__body rbc-stack" aria-busy="true"><div v-for="size in [95, 85, 90]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '20px' }" /></div>
      <LoadError v-else-if="status === 'error'" title="โหลดเงินเข้าบัญชีไม่สำเร็จ" :message="errorText" @retry="load" />
      <p v-else-if="status === 'truncated'" class="rbc-card__body rbc-muted">ไม่แสดงยอด เพราะโหลดรายการได้ไม่ครบ</p>
      <template v-else>
        <div class="rbc-tablewrap desktop">
          <table class="rbc-t">
            <thead><tr><th scope="col">บัญชี</th><th scope="col" class="rbc-r">เข้าสุทธิ (บาท)</th><th scope="col" class="rbc-r">จำนวนครั้ง</th><th scope="col" class="rbc-r">ค่าธรรมเนียม</th><th v-if="isPendingKnown" scope="col" class="rbc-r">รอเงินเข้า (บาท)</th></tr></thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id">
                <td><div class="strong rbc-num">{{ accountLabel(row.account) }} <span v-if="row.isClosed" class="rbc-badge rbc-badge--del">ปิดใช้แล้ว</span></div><div class="minor">{{ bankAndHolder(row.account) }}</div></td>
                <td class="rbc-r rbc-num strong">{{ orDash(row.net) }}</td><td class="rbc-r rbc-num">{{ orDash(row.credits) }}</td><td class="rbc-r rbc-num">{{ orDash(row.fee) }}</td>
                <td v-if="isPendingKnown" :class="['rbc-r rbc-num', row.pending && 'rbc-text-warn strong']">{{ orDash(row.pending) }}</td>
              </tr>
              <tr class="total"><td>รวมเข้าบัญชี</td><td class="rbc-r rbc-num">{{ orDash(totals.net) }}</td><td class="rbc-r rbc-num">{{ orDash(totals.credits) }}</td><td class="rbc-r rbc-num">{{ orDash(totals.fee) }}</td><td v-if="isPendingKnown" class="rbc-r rbc-num">{{ orDash(totals.pending) }}</td></tr>
              <tr class="divider"><td :colspan="isPendingKnown ? 5 : 4">ไม่ได้เข้าบัญชี (ไม่รวมในยอดข้างบน)</td></tr>
              <tr v-for="row in others" :key="row.name">
                <td><div class="strong">{{ row.name }}</div><div class="minor">{{ row.text }}</div></td>
                <td class="rbc-r rbc-num strong">{{ orDash(row.net) }}</td><td class="rbc-r rbc-num">{{ orDash(row.credits) }}</td><td class="rbc-r rbc-num">{{ orDash(row.fee) }}</td>
                <td v-if="isPendingKnown" :class="['rbc-r rbc-num', row.pending && 'rbc-text-warn strong']">{{ orDash(row.pending) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="phone">
          <li v-for="row in rows" :key="row.id">
            <span class="strong rbc-num">{{ accountLabel(row.account) }} <span v-if="row.isClosed" class="rbc-badge rbc-badge--del">ปิดใช้แล้ว</span></span><b class="rbc-num right">{{ orDash(row.net) }}</b>
            <span class="minor rbc-num">{{ BANK_LABELS[row.account.bank] }} · {{ row.credits }} ครั้ง<template v-if="row.fee"> · ค่าธรรมเนียม {{ formatMoney(row.fee) }}</template></span>
            <span v-if="isPendingKnown && row.pending" class="minor rbc-num right rbc-text-warn strong">รอเงินเข้า {{ formatMoney(row.pending) }}</span>
          </li>
          <li class="phone__total"><span class="strong">รวมเข้าบัญชี</span><b class="rbc-num right">{{ orDash(totals.net) }}</b><span class="minor rbc-num">{{ formatMoney(totals.credits) }} ครั้ง · ค่าธรรมเนียม {{ formatMoney(totals.fee) }}</span></li>
          <li v-for="row in others" :key="row.name">
            <span class="strong">{{ row.name }}</span><b class="rbc-num right">{{ orDash(row.net) }}</b>
            <span class="minor rbc-num">{{ row.text }} · {{ row.credits }} ครั้ง</span>
            <span v-if="isPendingKnown && row.pending" class="minor rbc-num right rbc-text-warn strong">รอเงินเข้า {{ formatMoney(row.pending) }}</span>
          </li>
        </ul>
        <div v-if="cancelled.count" class="cancelled"><v-icon icon="mdi-information-outline" size="18" /><span>การขายที่ยกเลิกแล้วแต่เคยรับเงิน <b class="rbc-num">{{ cancelled.count }} รายการ {{ formatMoney(cancelled.amount) }} บาท</b> ไม่รวมในยอดข้างบน</span></div>
        <div class="foot">จำนวนครั้ง คือจำนวนครั้งที่เงินเข้าบัญชี ไม่ใช่จำนวนชิ้นที่ขาย หลายรายการที่เข้าเป็นเงินก้อนเดียวนับ 1 ครั้ง · การขายเก่าที่ยังไม่ได้ลงข้อมูลรับเงินไม่อยู่ในตารางนี้ เติมได้ที่แท็บยอดขาย</div>
      </template>
    </section>

    <PendingPaymentsCard id="pending" ref="pendingCard" class="pending" tabindex="-1" :pending="pending" :accounts="accounts" @confirm="(items) => depositDialog?.open(items)" />

    <ReportingCard :accounts="accounts" :version="reportingVersion" />
    <DepositDialog ref="depositDialog" :bank-accounts="bankAccounts" @saved="onSaved" @reload="refresh" />
  </div>
</template>

<style scoped>
.money { display: grid; gap: 14px; }
.money > * { min-width: 0; }
.pending { scroll-margin-top: 88px; outline: none; }
.figures { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; }
.figure { position: relative; min-width: 0; padding: 18px 20px; border-left: 1px solid var(--rbc-line); }
.figure:first-child { border-left: 0; }
.figure dt { font-size: 13px; font-weight: 500; color: var(--rbc-ink-2); }
.figure dd { margin: 0; }
.figure__value { font-size: 28px; font-weight: 600; line-height: 1.3; white-space: nowrap; }
.figure__value small { font-size: 14px; font-weight: 500; color: var(--rbc-ink-2); }
.figure .figure__note { margin-top: 4px; font-size: 13px; line-height: 1.5; color: var(--rbc-ink-3); }
/* กดได้ทั้งช่อง */
.figure__go { min-height: 0; margin-top: 2px; font-size: 13px; }
.figure__go::after { position: absolute; inset: 0; content: ""; }
.head__right { margin-left: auto; text-align: right; }
.strong { font-weight: 600; }
.minor { font-size: 12.5px; color: var(--rbc-ink-3); }
.right { text-align: right; }
.phone b { font-weight: 600; }
.total td { border-top: 1px solid var(--rbc-line-strong); font-weight: 600; }
.divider td { padding-top: 6px; padding-bottom: 6px; background: var(--rbc-surface-2); font-size: 12.5px; font-weight: 600; color: var(--rbc-ink-3); }
.cancelled { display: flex; align-items: flex-start; gap: 8px; padding: 10px 20px; border-top: 1px solid var(--rbc-line); font-size: 13px; color: var(--rbc-ink-2); }
.foot { padding: 12px 20px; border-top: 1px solid var(--rbc-line); font-size: 13px; line-height: 1.6; color: var(--rbc-ink-2); }
.phone { display: none; margin: 0; padding: 0; list-style: none; }
@media (max-width: 1100px) {
  .figure { padding: 14px; }
  .figure__value { font-size: 23px; }
}
@media (max-width: 720px) {
  .figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .figure { padding: 12px 14px; }
  .figure:nth-child(odd) { border-left: 0; }
  .figure:nth-child(n + 3) { border-top: 1px solid var(--rbc-line); }
  .figure__value { font-size: 21px; }
  .figure__value small { font-size: 12px; }
  .head { flex-wrap: wrap; gap: 4px 12px; padding: 12px 14px; }
  .head .head__right { flex: 0 0 100%; margin: 0; text-align: left; }
  .desktop { display: none; }
  .phone { display: block; }
  .phone li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 12px 14px; border-bottom: 1px solid var(--rbc-line); }
  .phone li:last-child { border-bottom: 0; }
  .phone .phone__total { background: var(--rbc-surface-2); }
  .cancelled, .foot { padding-left: 14px; padding-right: 14px; }
}
</style>
