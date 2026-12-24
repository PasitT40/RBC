<script setup lang="ts">
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import SlipViewer from "~/components/payments/SlipViewer.vue";
import type { BankAccountRecord, OrderRecord } from "~/composables/firestore/types";
import { formatDateShort, formatMoney } from "~/utils/format";
import { accountLabel, resolvePaymentAccount, rowFromPayment } from "~/utils/paymentForm";
import { PAYMENT_METHOD_LABELS, listSlipPaths } from "~/utils/payments";
import { toLocalDate } from "~/utils/salesPeriod";

/** การขายที่ยกเลิกแล้วไม่อยู่ในตารางไหน แต่สลิปมีข้อมูลลูกค้า ร้านจึงต้องเปิดดูและลบเองได้ */
const props = defineProps<{ /** เฉพาะช่วงที่เลือก */ count: number; amount: number; accounts: BankAccountRecord[]; version: number }>();

const { deleteCancelledSlip, getCancelledPaymentOrders } = useOrdersFirestore();
const toast = useAppToast();

const orders = shallowRef<OrderRecord[]>([]);
const status = ref<"loading" | "ready" | "error">("loading");
const isTruncated = ref(false);
let latest = 0;
const load = async () => {
  const request = ++latest;
  if (status.value === "error") status.value = "loading";
  try {
    const { items, truncated } = await getCancelledPaymentOrders();
    if (request !== latest) return;
    orders.value = items;
    isTruncated.value = truncated;
    status.value = "ready";
  } catch (error) {
    if (request !== latest) return;
    console.error("โหลดการขายที่ยกเลิกไม่สำเร็จ", error);
    status.value = "error";
  }
};
watch(() => props.version, load, { immediate: true });

const slipCount = computed(() => orders.value.reduce((sum, order) => sum + listSlipPaths(order.payments).length, 0));
const lines = computed(() => orders.value
  .flatMap((order) => (order.payments ?? []).filter((payment) => payment.received_date || payment.slip_path).map((payment) => {
    const account = payment.method === "CASH" ? null : resolvePaymentAccount(payment, props.accounts);
    return {
      key: `${order.id}:${payment.id}`, order, payment,
      text: [PAYMENT_METHOD_LABELS[payment.method], account ? accountLabel(account) : "", payment.received_date ? `เงินเข้า ${formatDateShort(payment.received_date)}` : "ยังไม่ได้รับเงิน"].filter(Boolean).join(" · "),
    };
  }))
  .sort((a, b) => (toLocalDate(b.order.sold_at)?.getTime() ?? 0) - (toLocalDate(a.order.sold_at)?.getTime() ?? 0)));
type Line = (typeof lines.value)[number];

const isOpen = ref(false);
const viewer = ref<InstanceType<typeof SlipViewer> | null>(null);
const target = shallowRef<Line | null>(null);
const isConfirming = ref(false);
const isDeleting = ref(false);
let hideLastError = () => {};
const view = (line: Line) => {
  target.value = line;
  viewer.value?.open(rowFromPayment(line.payment));
};
const askRemove = (line: Line | null) => {
  target.value = line;
  isConfirming.value = Boolean(line);
};
const remove = async () => {
  const line = target.value;
  if (!line?.payment.slip_path || isDeleting.value) return;
  hideLastError();
  isDeleting.value = true;
  try {
    const fields = await deleteCancelledSlip({ orderId: line.order.id, paymentId: line.payment.id, path: line.payment.slip_path });
    orders.value = orders.value.map((order) => (order.id === line.order.id ? { ...order, ...fields } : order));
    toast.success("ลบสลิปแล้ว");
  } catch (error) {
    console.error("ลบสลิปไม่สำเร็จ", error);
    hideLastError = toast.error(error, "ลบสลิปไม่สำเร็จ");
    void load();
  } finally {
    isDeleting.value = false;
    isConfirming.value = false;
  }
};
</script>

<template>
  <div v-if="count || slipCount || status === 'error'" class="line">
    <v-icon icon="mdi-information-outline" size="18" />
    <span v-if="count">การขายที่ยกเลิกแล้วแต่เคยรับเงิน <b class="rbc-num">{{ count }} รายการ {{ formatMoney(amount) }} บาท</b> ไม่รวมในยอดข้างบน</span>
    <span v-else-if="slipCount">ยังมีสลิปของการขายที่ยกเลิกแล้ว <b class="rbc-num">{{ formatMoney(slipCount) }} รูป</b></span>
    <span v-else>ตรวจสลิปของการขายที่ยกเลิกแล้วไม่สำเร็จ</span>
    <button type="button" class="rbc-link" @click="isOpen = true">ดูการขายที่ยกเลิก</button>

    <UiDialog :model-value="isOpen" title="การขายที่ยกเลิกแล้ว" @close="isOpen = false">
      <p class="rbc-hint">ทุกช่วงเวลา ดูและลบสลิปได้ แต่แก้ข้อมูลรับเงินหรือแนบสลิปใหม่ไม่ได้</p>
      <div v-if="status === 'loading'" class="rbc-stack" aria-busy="true"><div v-for="size in [95, 80]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '20px' }" /></div>
      <LoadError v-else-if="status === 'error'" title="โหลดการขายที่ยกเลิกไม่สำเร็จ" @retry="load" />
      <p v-else-if="!lines.length" class="rbc-muted">ไม่มีสลิปหรือเงินที่เคยรับเหลืออยู่</p>
      <template v-else>
        <UiNotice v-if="isTruncated" tone="warn">มีการขายที่ยกเลิกมากเกินกว่าที่โหลดได้ครบ รายการนี้จึงยังไม่ครบ</UiNotice>
        <ul class="items">
          <li v-for="line in lines" :key="line.key">
            <span class="name">{{ line.order.product_snapshot?.name || "ไม่มีชื่อสินค้า" }}</span><b class="rbc-num">{{ formatMoney(line.payment.amount) }} บาท</b>
            <span class="rbc-hint rbc-num wide">ขาย {{ formatDateShort(line.order.sold_at, "ไม่มีวันที่") }} · {{ line.text }}</span>
            <span v-if="line.payment.slip_path" class="actions wide">
              <UiButton size="sm" icon="mdi-receipt" @click="view(line)">ดูสลิป</UiButton>
              <UiButton size="sm" variant="ghost" icon="mdi-trash-can-outline" @click="askRemove(line)">ลบสลิป</UiButton>
            </span>
            <span v-else class="rbc-hint wide">ไม่มีสลิป</span>
          </li>
        </ul>
      </template>
      <template #footer><UiButton @click="isOpen = false">ปิด</UiButton></template>
    </UiDialog>
    <SlipViewer ref="viewer" remove-only @remove="askRemove(target)" />
    <ConfirmDialog :model-value="isConfirming" title="ลบสลิปนี้?" :text="`รูปสลิปของ ${target?.order.product_snapshot?.name || 'สินค้านี้'} จะถูกลบถาวร กู้คืนไม่ได้ ข้อมูลการขายและยอดในรายงานไม่เปลี่ยน`" confirm-label="ลบสลิป" :loading="isDeleting" @confirm="remove" @cancel="isConfirming = false" />
  </div>
</template>

<style scoped>
.line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 10px 20px; border-top: 1px solid var(--rbc-line); font-size: 13px; color: var(--rbc-ink-2); }
.line > span { flex: 0 1 auto; min-width: 0; }
.line > .rbc-link { font-size: 13px; }
.items { margin: 0; padding: 0; border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-md); list-style: none; }
.items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 12px; border-bottom: 1px solid var(--rbc-line); }
.items li:last-child { border-bottom: 0; }
.items b, .name { font-weight: 600; overflow-wrap: anywhere; }
.wide { grid-column: 1 / -1; }
.actions { display: flex; gap: 8px; margin-top: 6px; }
@media (max-width: 720px) {
  .line { padding: 10px 14px; }
  .line > span { flex: 1; }
  .line > .rbc-link { margin-left: 26px; }
}
</style>
