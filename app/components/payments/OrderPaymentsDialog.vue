<script setup lang="ts">
import ProductStrip from "~/components/products/ProductStrip.vue";
import DepositDialog, { type DepositItem } from "./DepositDialog.vue";
import PaymentRows, { type DepositInfo } from "./PaymentRows.vue";
import SlipUploadActions from "./SlipUploadActions.vue";
import SlipUploadStatus from "./SlipUploadStatus.vue";
import type { OrderPaymentFields, OrderRecord } from "~/composables/firestore/types";
import type { BankAccountList } from "~/composables/useBankAccountList";
import { formatDateShort, formatMoney } from "~/utils/format";
import { checkFreshOrder, newPaymentRow, rowFromPayment, type OrderConflict } from "~/utils/paymentForm";
import { describeMethod } from "~/utils/payments";
import { buildSaleSummary } from "~/utils/saleSummary";
import { toDateKey, toLocalDate } from "~/utils/salesPeriod";

const props = defineProps<{ bankAccounts: BankAccountList }>();
const emit = defineEmits<{
  (e: "changed", orders: OrderRecord[]): void;
  /** รายการขายที่แสดงอยู่ไม่ตรงกับข้อมูลจริงแล้ว */
  (e: "reload"): void;
}>();

const { getOrder, getReceivedPaymentOrders, saveOrderPayments, savePaymentSlips } = useOrdersFirestore();
const toast = useAppToast();

const order = shallowRef<OrderRecord | null>(null);
const isOpen = ref(false);
const isSaving = ref(false);
/** ข้อความของการกดครั้งก่อนต้องไม่ค้างอยู่คู่กับผลของครั้งใหม่ */
let hideLastError = () => {};
const isReloading = ref(false);
const conflict = ref<OrderConflict>("");

const price = computed(() => Number(order.value?.sold_price ?? 0));
const soldDate = computed(() => {
  const date = toLocalDate(order.value?.sold_at);
  return date ? toDateKey(date) : "";
});
const payments = usePaymentForm(props.bankAccounts, { price: () => price.value, baseDate: () => soldDate.value, isEditing: true });
const upload = useSlipUpload();
const isUploadStep = ref(false);

/* ---------- เงินก้อนเดียวกับรายการอื่น ---------- */
type LoadedDeposit = DepositInfo & { month: string; items: DepositItem[] };
const deposits = ref<Record<string, LoadedDeposit>>({});
let openId = 0;

const loadDeposit = async (depositId: string, month: string) => {
  const id = openId;
  const opened = order.value;
  deposits.value = { ...deposits.value, [depositId]: { status: "loading", others: 0, month, items: [] } };
  let next: LoadedDeposit = { status: "error", others: 0, month, items: [] };
  try {
    const { items, truncated } = await getReceivedPaymentOrders(month, month);
    // โหลดมาไม่ครบแล้วแก้ทั้งก้อน จะเหลือบางรายการที่ไม่ได้แก้
    if (truncated) throw new Error("Deposit members are incomplete");
    const members = items.filter((item) => item.status === "CONFIRMED")
      .flatMap((item) => (item.payments ?? []).filter((payment) => payment.bank_deposit_id === depositId).map((payment) => ({ order: item, payment })));
    // รายการที่เปิดอยู่อาจเก่ากว่าที่บันทึกไว้จริง บอกก่อนเริ่มแก้ ถ้ากล่องนี้บันทึกไปแล้วระหว่างโหลด เลขรอบเปลี่ยนเพราะเราเอง
    if (id === openId && opened && opened === order.value && isOpen.value && !conflict.value && !isSaving.value) {
      conflict.value = checkFreshOrder(opened, items.find((item) => item.id === opened.id));
      if (conflict.value) emit("reload");
    }
    next = { status: "ready", others: Math.max(0, members.length - 1), month, items: members };
  } catch (error) {
    console.error("โหลดรายการในเงินก้อนเดียวกันไม่สำเร็จ", error);
  }
  if (id === openId) deposits.value = { ...deposits.value, [depositId]: next };
};
const loadDeposits = (target: OrderRecord) => {
  openId += 1;
  deposits.value = {};
  for (const payment of target.payments ?? []) {
    if (payment.bank_deposit_id && payment.received_date) void loadDeposit(payment.bank_deposit_id, payment.received_date.slice(0, 7));
  }
};

const fill = (target: OrderRecord) => {
  order.value = target;
  conflict.value = target.status === "CONFIRMED" ? "" : "cancelled";
  const rows = target.payments?.length ? target.payments.map(rowFromPayment) : [newPaymentRow()];
  payments.reset(rows, true);
  loadDeposits(target);
};
const open = (target: OrderRecord) => {
  isUploadStep.value = false;
  fill(target);
  void props.bankAccounts.load();
  isOpen.value = true;
};
defineExpose({ open });

const onClosed = () => {
  if (isOpen.value) return;
  openId += 1;
  payments.reset();
};
/** ปุ่มปิดอยู่ติดกับปุ่มคัดลอก กดพลาดแล้วสิ่งที่แก้ไว้ต้องไม่หาย */
const isCloseConfirmOpen = ref(false);
const close = () => {
  if (isUploadStep.value) upload.later();
  else if (canLoseChanges()) isCloseConfirmOpen.value = true;
  else isOpen.value = false;
};
const canLoseChanges = () => isOpen.value && !isUploadStep.value && conflict.value !== "cancelled" && hasUnsavedChanges.value;
/** ปุ่มย้อนกลับของมือถือออกจากทั้งหน้า ไม่ผ่าน close() */
const { leaveDialogOpen, settleLeave } = useUnsavedChangesGuard(canLoseChanges);
const settleClose = (isLeaving: boolean) => {
  isCloseConfirmOpen.value = false;
  if (isLeaving) isOpen.value = false;
  if (leaveDialogOpen.value) settleLeave(isLeaving);
};

const publish = (fields: OrderPaymentFields & { profit?: number }) => {
  if (!order.value) return;
  order.value = { ...order.value, ...fields };
  emit("changed", [order.value]);
};

/** true = เป็นเรื่องข้อมูลไม่ตรงกัน บอกในกล่องแล้ว */
const showConflict = (error: unknown) => {
  const message = (error as Error)?.message;
  if (message === "Payments have changed") conflict.value = "changed";
  else if (message === "Order is not confirmed" || message === "Order not found") {
    conflict.value = "cancelled";
    emit("reload");
  } else return false;
  return true;
};

const reload = async () => {
  if (!order.value || isReloading.value) return;
  isReloading.value = true;
  try {
    const latest = await getOrder(order.value.id);
    fill(latest);
    if (latest.status === "CONFIRMED") {
      emit("changed", [latest]);
      toast.success("โหลดข้อมูลล่าสุดแล้ว");
    } else emit("reload");
  } catch (error) {
    console.error("โหลดข้อมูลรับเงินล่าสุดไม่สำเร็จ", error);
    if (!showConflict(error)) toast.error(error, "โหลดข้อมูลล่าสุดไม่สำเร็จ");
  } finally {
    isReloading.value = false;
  }
};

/* ---------- สรุปให้ลูกค้า ---------- */
const { copy: copySummary } = useSaleSummaryCopy();
/** ใช้ค่าที่บันทึกแล้วเท่านั้น ว่าง = ไม่มีปุ่ม */
const summaryText = computed(() => (!order.value || conflict.value || isUploadStep.value ? "" : buildSaleSummary({
  name: order.value.product_snapshot?.name, sku: order.value.product_snapshot?.sku,
  price: order.value.sold_price, soldAt: order.value.sold_at, payments: order.value.payments,
})));
const hasUnsavedChanges = computed(() => !payments.isUntouched());

const panel = ref<HTMLElement | null>(null);
const save = async () => {
  const target = order.value;
  if (!target || isSaving.value || isUploadStep.value || conflict.value) return;
  if (!payments.validate()) {
    await nextTick();
    const field = panel.value?.querySelector<HTMLElement>(".rbc-err input, .rbc-err select, [data-pay-error]");
    field?.focus();
    field?.scrollIntoView({ block: "center" });
    return;
  }

  hideLastError();
  isSaving.value = true;
  try {
    await payments.waitForAccounts();
    // ระหว่างรอยังพิมพ์แก้ได้
    if (!payments.validate()) return;
    const received = payments.toInputs();
    const slips = payments.slipChanges();
    const fields = await saveOrderPayments({ orderId: target.id, expectedRev: target.payments_rev ?? 0, payments: received, previous: target.payments ?? [] });
    payments.remember(received);
    publish(fields);

    const finish = (isSaved = true) => {
      isOpen.value = false;
      toast.success(isSaved ? "บันทึกข้อมูลรับเงินแล้ว" : "บันทึกข้อมูลรับเงินแล้ว ยังไม่มีสลิป แนบทีหลังได้ที่หน้ารายงาน");
    };
    if (!slips.length) finish();
    else if (slips.some((slip) => slip.file)) {
      isUploadStep.value = true;
      upload.start({
        orderId: target.id,
        expectedRev: fields.payments_rev,
        slips,
        items: slips.filter((slip) => slip.file).map(({ paymentId }) => {
          const payment = received.find(({ id }) => id === paymentId)!;
          return { paymentId, url: payments.rows.value.find(({ id }) => id === paymentId)?.slipUrl ?? "", text: `${describeMethod(payment)} ${formatMoney(payment.amount)} บาท` };
        }),
        onSaved: (latest) => emit("changed", [{ ...target, ...fields, ...latest }]),
        onDone: finish,
      });
    } else {
      try {
        publish(await savePaymentSlips({ orderId: target.id, expectedRev: fields.payments_rev, slips }));
        finish();
      } catch (error) {
        console.error("ลบสลิปไม่สำเร็จ", error);
        isOpen.value = false;
        toast.error(error, "บันทึกข้อมูลรับเงินแล้ว แต่ลบสลิปไม่สำเร็จ");
      }
    }
  } catch (error) {
    console.error("บันทึกข้อมูลรับเงินไม่สำเร็จ", error);
    if (!showConflict(error)) hideLastError = toast.error(error, "บันทึกข้อมูลรับเงินไม่สำเร็จ");
  } finally {
    isSaving.value = false;
  }
};

/* ---------- แก้เงินทั้งก้อน ---------- */
const depositDialog = ref<InstanceType<typeof DepositDialog> | null>(null);
const editDeposit = (depositId: string) => {
  const deposit = deposits.value[depositId];
  if (deposit?.status === "ready") depositDialog.value?.open(deposit.items, depositId);
};

const onDepositSaved = async ({ orderIds, receivedDate, depositId }: { orderIds: string[]; receivedDate: string; depositId: string }) => {
  const current = order.value;
  if (!current) return;
  try {
    const month = receivedDate.slice(0, 7);
    const { items } = await getReceivedPaymentOrders(month, month);
    const updated = items.filter((item) => orderIds.includes(item.id));
    emit("changed", updated);
    const latest = updated.find((item) => item.id === current.id);
    if (order.value?.id !== current.id) return;
    const found = checkFreshOrder(current, latest, depositId);
    if (!latest || found) {
      conflict.value = found;
      emit("reload");
      return;
    }
    // ช่องอื่นที่แก้ค้างไว้ต้องยังอยู่ เปลี่ยนเฉพาะก้อนที่เพิ่งแก้
    order.value = latest;
    for (const row of payments.rows.value) {
      const payment = latest.payments?.find((item) => item.id === row.id);
      if (!payment || !row.depositId || payment.bank_deposit_id !== row.depositId) continue;
      const fresh = rowFromPayment(payment);
      Object.assign(row, { accountId: fresh.accountId, savedAccount: fresh.savedAccount, date: fresh.date, fee: fresh.fee, extraCost: fresh.extraCost });
    }
    if (JSON.stringify(payments.rows.value) === JSON.stringify((latest.payments ?? []).map(rowFromPayment))) payments.markUntouched();
    loadDeposits(latest);
  } catch (error) {
    // บันทึกทั้งก้อนสำเร็จแล้ว แต่กล่องนี้ยังถือข้อมูลเก่า
    console.error("โหลดข้อมูลหลังแก้เงินทั้งก้อนไม่สำเร็จ", error);
    conflict.value = "changed";
    emit("reload");
  }
};
</script>

<template>
  <UiDialog :model-value="isOpen" :title="isUploadStep ? 'บันทึกข้อมูลรับเงินแล้ว' : 'ข้อมูลรับเงิน'" form :busy="isSaving || upload.status.value === 'uploading'" @close="close" @closed="onClosed" @submit="save">
    <template v-if="summaryText" #head>
      <div class="copy">
        <UiButton variant="ghost" size="sm" icon="mdi-content-copy" aria-label="คัดลอกสรุปให้ลูกค้า" :disabled="hasUnsavedChanges || isSaving" :aria-describedby="hasUnsavedChanges ? 'copy-hint' : undefined" @click="copySummary(summaryText)"><span>คัดลอกสรุป<span class="copy__more">ให้ลูกค้า</span></span></UiButton>
        <span v-if="hasUnsavedChanges" id="copy-hint" class="rbc-hint">บันทึกก่อนแล้วจึงคัดลอก</span>
      </div>
    </template>
    <SlipUploadStatus v-if="isUploadStep" :upload="upload" text="บันทึกข้อมูลรับเงินแล้ว" />
    <div v-else-if="order" ref="panel" class="rbc-stack">
      <ProductStrip :product="order.product_snapshot ?? {}"> · ขาย {{ formatDateShort(order.sold_at, "ไม่มีวันที่") }} · <b>{{ formatMoney(price) }} บาท</b></ProductStrip>
      <UiNotice v-if="conflict === 'changed'" tone="danger">
        รายการนี้ถูกแก้จากเครื่องอื่นไปแล้ว จึงยังไม่ได้บันทึก โหลดข้อมูลล่าสุดแล้วแก้อีกครั้ง
        <template #actions><UiButton size="sm" icon="mdi-refresh" :loading="isReloading" @click="reload">โหลดข้อมูลล่าสุด</UiButton></template>
      </UiNotice>
      <UiNotice v-else-if="conflict" tone="danger">การขายนี้ถูกยกเลิกแล้ว จึงบันทึกข้อมูลรับเงินไม่ได้</UiNotice>
      <PaymentRows
        :form="payments"
        :deposits="deposits"
        :note="order.payments ? '' : 'การขายนี้บันทึกไว้ก่อนมีระบบรับเงิน เติมข้อมูลแล้วยอดจะไปอยู่ในเดือนของวันที่เงินเข้า'"
        @edit-deposit="editDeposit"
        @retry-deposit="(id) => loadDeposit(id, deposits[id]!.month)"
      />
    </div>
    <template #footer>
      <SlipUploadActions v-if="isUploadStep" :upload="upload" />
      <template v-else>
        <UiButton :disabled="isSaving" @click="close">{{ conflict === "cancelled" ? "ปิด" : "ยกเลิก" }}</UiButton>
        <UiButton type="submit" variant="primary" icon="mdi-check" :loading="isSaving" loading-text="กำลังบันทึก" :disabled="Boolean(conflict)">บันทึก</UiButton>
      </template>
    </template>
  </UiDialog>
  <ConfirmDialog
    :model-value="isCloseConfirmOpen || leaveDialogOpen"
    title="ออกโดยไม่บันทึก?"
    text="ข้อมูลรับเงินที่แก้ไว้ยังไม่ได้บันทึก ถ้าออกตอนนี้ข้อมูลจะหายไป"
    confirm-label="ออกโดยไม่บันทึก"
    cancel-label="แก้ต่อ"
    @confirm="settleClose(true)"
    @cancel="settleClose(false)"
  />
  <DepositDialog ref="depositDialog" :bank-accounts="bankAccounts" @saved="onDepositSaved" @reload="reload" />
</template>

<style scoped>
.copy { position: relative; margin-left: auto; }
/* อยู่ใต้ปุ่มโดยไม่ดันเนื้อหา กล่องจะได้ไม่ขยับระหว่างพิมพ์ */
.copy .rbc-hint { position: absolute; top: 100%; right: 0; margin-top: -4px; font-size: 12px; line-height: 1.3; white-space: nowrap; }
@media (max-width: 720px) {
  .copy { white-space: nowrap; }
  .copy__more { display: none; }
}
</style>
