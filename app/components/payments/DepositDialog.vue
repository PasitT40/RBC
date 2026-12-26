<script setup lang="ts">
import type { OrderPayment, OrderRecord } from "~/composables/firestore/types";
import type { BankAccountList } from "~/composables/useBankAccountList";
import ExtraCostField from "./ExtraCostField.vue";
import { formatDateShort, formatMoney } from "~/utils/format";
import { BANK_LABELS, describeMethod, toSatang } from "~/utils/payments";
import { MONEY_FORMAT_HINT, accountLabel, parseMoney } from "~/utils/paymentForm";
import { toDateKey } from "~/utils/salesPeriod";

export type DepositItem = { order: OrderRecord; payment: OrderPayment };

const props = defineProps<{ bankAccounts: BankAccountList }>();
const emit = defineEmits<{
  (e: "saved", result: { orderIds: string[]; receivedDate: string; depositId: string }): void;
  /** ข้อมูลที่แสดงอยู่อาจไม่ใช่ล่าสุดแล้ว */
  (e: "reload"): void;
}>();

const { confirmBankDeposit } = useOrdersFirestore();
const toast = useAppToast();

const items = shallowRef<DepositItem[]>([]);
const isOpen = ref(false);
const isSaving = ref(false);
/** ข้อความของการกดครั้งก่อนต้องไม่ค้างอยู่คู่กับผลของครั้งใหม่ */
let hideLastError = () => {};
const isEditing = ref(false);
const isMixed = ref(false);
const form = reactive({ date: "", accountId: "", actual: "", extraCost: "" });
const errors = reactive({ date: "", accountId: "", actual: "", extraCost: "" });
const failedIds = ref<string[]>([]);
const failure = ref("");
/** สร้างครั้งเดียวต่อการเปิดกล่อง กดซ้ำหลังเน็ตหลุดจะได้ไม่นับเป็นเงินอีกก้อน */
let bankDepositId = "";
let isResultUnknown = false;
/** ไม่ได้แก้ช่องนี้ ต้องไม่เฉลี่ยค่าธรรมเนียมของแต่ละรายการใหม่ */
let openedExtraCost = 0;
/** เคยส่งค่าใหม่ไปแล้วและอาจบันทึกสำเร็จ แก้กลับเป็นค่าเดิมจึงต้องส่งด้วย */
let hasSentExtraCost = false;

const sum = (pick: (payment: OrderPayment) => number) => items.value.reduce((total, { payment }) => total + toSatang(pick(payment)), 0) / 100;
const total = computed(() => sum((payment) => payment.amount));
const isMany = computed(() => items.value.length > 1);

/** บัญชีที่เลือกได้: ที่เปิดใช้อยู่ กับบัญชีเดิมของรายการ แม้จะปิดใช้หรือโหลดบัญชีไม่สำเร็จ */
const options = computed(() => {
  const accounts = props.bankAccounts.accounts.value;
  const used = new Map(items.value.flatMap(({ payment }) => (payment.account_id && payment.account ? [[payment.account_id, payment.account] as const] : [])));
  return [
    ...accounts.filter((account) => account.is_active || used.has(account.id)).map((account) => ({ id: account.id, account, isClosed: !account.is_active })),
    ...[...used].filter(([id]) => !accounts.some((account) => account.id === id)).map(([id, account]) => ({ id, account, isClosed: false })),
  ];
});

const isClosedAccount = computed(() => Boolean(options.value.find((option) => option.id === form.accountId)?.isClosed));

const open = (selected: DepositItem[], editingDepositId = "") => {
  items.value = selected;
  isEditing.value = Boolean(editingDepositId);
  bankDepositId = editingDepositId || crypto.randomUUID();
  isResultUnknown = false;
  failedIds.value = [];
  failure.value = "";
  Object.assign(errors, { date: "", accountId: "", actual: "", extraCost: "" });
  const accountIds = new Set(selected.map(({ payment }) => payment.account_id ?? ""));
  isMixed.value = accountIds.size > 1;
  form.accountId = accountIds.size === 1 ? [...accountIds][0]! : "";
  form.date = (editingDepositId && selected[0]?.payment.received_date) || toDateKey(new Date());
  form.actual = String((toSatang(total.value) - toSatang(sum((payment) => (editingDepositId ? payment.fee : 0)))) / 100);
  const savedExtraCost = sum((payment) => payment.extra_cost ?? 0);
  form.extraCost = savedExtraCost ? String(savedExtraCost) : "";
  openedExtraCost = savedExtraCost;
  hasSentExtraCost = false;
  isOpen.value = true;
};
defineExpose({ open });

const close = () => {
  isOpen.value = false;
  if (isResultUnknown || failedIds.value.length) emit("reload");
};

const actual = computed(() => parseMoney(form.actual));
const isActualValid = computed(() => actual.value !== undefined && actual.value > 0 && toSatang(actual.value) <= toSatang(total.value));
const fee = computed(() => (isActualValid.value ? (toSatang(total.value) - toSatang(actual.value)) / 100 : 0));

const extraTyped = computed(() => parseMoney(form.extraCost) || 0);

const panel = ref<HTMLElement | null>(null);
const selectAll = (event: FocusEvent) => (event.target as HTMLInputElement).select();

const save = async () => {
  if (isSaving.value || failure.value) return;
  const account = options.value.find((option) => option.id === form.accountId)?.account;
  errors.date = !form.date ? "กรุณาเลือกวันที่เงินเข้า" : form.date > toDateKey(new Date()) ? "วันที่เงินเข้าต้องไม่เกินวันนี้" : "";
  errors.accountId = account ? "" : "กรุณาเลือกบัญชีที่เงินเข้า";
  errors.actual = isActualValid.value ? ""
    : actual.value !== undefined && toSatang(actual.value) > toSatang(total.value) ? `ยอดที่เข้าจริงต้องไม่เกิน${isEditing.value ? "ยอดเต็ม" : "ยอดที่รอ"} ${formatMoney(total.value)} บาท`
      : Number.isNaN(actual.value) ? MONEY_FORMAT_HINT : "กรุณากรอกยอดที่เข้าบัญชีจริง";
  const extraCost = parseMoney(form.extraCost) ?? 0;
  const sendsExtraCost = hasSentExtraCost || toSatang(extraCost) !== toSatang(openedExtraCost);
  errors.extraCost = !Number.isSafeInteger(toSatang(extraCost)) ? MONEY_FORMAT_HINT
    : sendsExtraCost && isMany.value && toSatang(extraCost) > toSatang(total.value) ? "ค่าธรรมเนียมรวมต้องไม่เกินยอดเงินทั้งก้อน" : "";
  if (!account || errors.date || errors.actual || errors.extraCost) {
    await nextTick();
    panel.value?.querySelector<HTMLElement>(".rbc-err input, .rbc-err select")?.focus();
    return;
  }

  // การขายเดียวอาจมีหลายก้อนที่เข้าพร้อมกัน ต้องส่งเป็นรายการเดียว
  const targets = new Map<string, { orderId: string; expectedRev: number; paymentIds: string[] }>();
  for (const { order, payment } of items.value) {
    const target = targets.get(order.id) ?? { orderId: order.id, expectedRev: order.payments_rev ?? 0, paymentIds: [] };
    target.paymentIds.push(payment.id);
    targets.set(order.id, target);
  }

  hideLastError();
  isSaving.value = true;
  hasSentExtraCost = sendsExtraCost;
  try {
    await confirmBankDeposit({ bankDepositId, accountId: form.accountId, account, receivedDate: form.date, totalFee: fee.value, ...(sendsExtraCost ? { totalExtraCost: extraCost } : {}), targets: [...targets.values()] });
    isOpen.value = false;
    toast.success(isEditing.value ? `แก้เงินทั้งก้อนแล้ว ${items.value.length} รายการ`
      : isMany.value ? `ยืนยันเงินเข้าแล้ว ${items.value.length} รายการ นับเป็น 1 ครั้ง` : "ยืนยันเงินเข้าแล้ว");
    emit("saved", { orderIds: [...targets.keys()], receivedDate: form.date, depositId: bankDepositId });
  } catch (error) {
    console.error("ยืนยันเงินเข้าไม่สำเร็จ", error);
    const orderIds = (error as { orderIds?: string[] }).orderIds;
    if (orderIds?.length) {
      failedIds.value = orderIds;
      failure.value = {
        "Order is not confirmed": "การขายที่ทำเครื่องหมายไว้ถูกยกเลิกแล้ว",
        "Payment is already received": "รายการที่ทำเครื่องหมายไว้บันทึกว่าเงินเข้าแล้ว",
      }[(error as Error).message] ?? "รายการที่ทำเครื่องหมายไว้ถูกแก้จากที่อื่นไปแล้ว";
    } else {
      isResultUnknown = true;
      hideLastError = toast.error(error, isEditing.value ? "แก้เงินทั้งก้อนไม่สำเร็จ" : "ยืนยันเงินเข้าไม่สำเร็จ");
    }
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <UiDialog :model-value="isOpen" :title="isEditing ? 'แก้เงินทั้งก้อน' : isMany ? 'ยืนยันเป็นเงินก้อนเดียว' : 'ยืนยันเงินเข้า'" form :busy="isSaving" initial-focus="input" @close="close" @submit="save">
    <div ref="panel" class="rbc-stack">
      <UiNotice v-if="failure" tone="danger">
        {{ failure }} จึงยังไม่ได้บันทึกทุกรายการ โหลดข้อมูลล่าสุดแล้วลองอีกครั้ง
        <template #actions><UiButton size="sm" icon="mdi-refresh" @click="close">โหลดข้อมูลล่าสุด</UiButton></template>
      </UiNotice>
      <ul class="items">
        <li v-for="{ order, payment } in items" :key="`${order.id}:${payment.id}`" :class="failedIds.includes(order.id) && 'failed'">
          <span class="items__name rbc-truncate"><v-icon v-if="failedIds.includes(order.id)" icon="mdi-alert-circle-outline" size="16" /> {{ order.product_snapshot?.name || "ไม่มีชื่อสินค้า" }}</span>
          <b class="rbc-num">{{ formatMoney(payment.amount) }}</b>
          <span class="rbc-hint rbc-num">{{ describeMethod(payment) }} · ขาย {{ formatDateShort(order.sold_at, "ไม่มีวันที่") }}<template v-if="failedIds.includes(order.id)"> · รายการนี้มีปัญหา</template></span>
        </li>
        <li v-if="isMany" class="items__total"><b>{{ isEditing ? "ยอดเต็ม" : "ยอดที่รอ" }} {{ items.length }} รายการ</b><b class="rbc-num">{{ formatMoney(total) }}</b></li>
      </ul>
      <UiNotice v-if="isEditing" tone="info">แก้แล้วมีผลกับ<b>ทุกรายการในก้อนนี้</b> และยังนับเป็นเงินเข้า 1 ครั้ง</UiNotice>
      <UiNotice v-else-if="isMany" tone="info">เงินก้อนนี้จะนับเป็นเงินเข้า <b>1 ครั้ง</b> ใช้เมื่อเงินเข้าบัญชีมาเป็นยอดเดียว</UiNotice>

      <UiField v-slot="{ id, describedBy, invalid }" label="วันที่เงินเข้า *" :error="errors.date" hint="ดูจากวันที่ในแอปธนาคาร">
        <input :id="id" v-model="form.date" class="rbc-input" type="date" :max="toDateKey(new Date())" :aria-invalid="invalid" :aria-describedby="describedBy" @input="errors.date = ''">
      </UiField>
      <UiField label="เข้าบัญชี *" :error="errors.accountId">
        <template #default="{ id, describedBy, invalid }">
          <select :id="id" v-model="form.accountId" class="rbc-select" :disabled="!options.length" :aria-invalid="invalid" :aria-describedby="describedBy" @change="errors.accountId = ''">
            <option value="" disabled>เลือกบัญชี</option>
            <option v-for="option in options" :key="option.id" :value="option.id">{{ accountLabel(option.account) }} · {{ BANK_LABELS[option.account.bank] }}{{ option.isClosed ? " (ปิดใช้แล้ว)" : "" }}</option>
          </select>
          <div v-if="isMixed && !invalid" class="rbc-hint rbc-text-warn mixed">รายการที่เลือกตั้งบัญชีไว้ไม่เหมือนกัน เลือกบัญชีที่เงินก้อนนี้เข้าจริง</div>
          <div v-else-if="isClosedAccount && !invalid" class="rbc-hint rbc-text-warn mixed">บัญชีนี้ปิดใช้แล้ว ถ้าเงินเข้าบัญชีอื่นให้เลือกใหม่</div>
        </template>
        <template v-if="!options.length" #hint>
          <template v-if="bankAccounts.status.value === 'loading'">กำลังโหลดบัญชี…</template>
          <template v-else-if="bankAccounts.status.value === 'error'">โหลดบัญชีรับเงินไม่สำเร็จ <button type="button" class="rbc-link" @click="bankAccounts.load">ลองโหลดอีกครั้ง</button></template>
          <template v-else>ยังไม่มีบัญชีที่เปิดใช้ ต้องเพิ่มก่อนจึงยืนยันเงินเข้าได้ <NuxtLink class="rbc-link" to="/accounts">ไปหน้าบัญชีรับเงิน</NuxtLink></template>
        </template>
      </UiField>
      <UiField v-slot="{ id, describedBy, invalid }" label="ยอดที่เข้าบัญชีจริง (บาท) *" :error="errors.actual">
        <div class="rbc-inwrap">
          <input :id="id" v-model="form.actual" class="rbc-input rbc-num actual" type="text" inputmode="decimal" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" @focus="selectAll" @input="errors.actual = ''">
          <span class="rbc-suffix">บาท</span>
        </div>
        <div v-if="isActualValid && !invalid" class="rbc-hint" role="status">
          <template v-if="fee">ค่าธรรมเนียมที่ถูกหัก <b class="rbc-num">{{ formatMoney(fee) }} บาท</b> จะหักจากกำไรของการขาย</template>
          <template v-else>ถ้าเงินเข้าน้อยกว่านี้เพราะถูกหักค่าธรรมเนียม ให้แก้เป็นยอดที่เห็นในแอปธนาคาร</template>
        </div>
      </UiField>
      <ExtraCostField v-model="form.extraCost" :error="errors.extraCost" :hint="isMany ? 'รวมทุกรายการ เช่น ค่าส่ง + ค่าน้ำมัน ระบบแบ่งตามยอด หักจากกำไร' : undefined" @update:model-value="errors.extraCost = ''" />
      <div v-if="fee && extraTyped" class="rbc-hint rbc-text-warn" role="status">รวมหักจากกำไร <b class="rbc-num">{{ formatMoney((toSatang(fee) + toSatang(extraTyped)) / 100) }} บาท</b> (ถูกหัก {{ formatMoney(fee) }} + ร้านจ่าย {{ formatMoney(extraTyped) }}) ถ้าเป็นเงินก้อนเดียวกัน ให้ลบออกจากช่อง “ค่าธรรมเนียมที่ร้านจ่าย”</div>
    </div>
    <template #footer>
      <UiButton :disabled="isSaving" @click="close">ยกเลิก</UiButton>
      <UiButton type="submit" variant="primary" icon="mdi-check" :loading="isSaving" loading-text="กำลังบันทึก" :disabled="Boolean(failure)">{{ isEditing ? "บันทึกทั้งก้อน" : "ยืนยันเงินเข้า" }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.items { max-height: 232px; margin: 0; padding: 0; overflow-y: auto; border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-md); list-style: none; }
.items li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 12px; padding: 10px 12px; border-bottom: 1px solid var(--rbc-line); }
.items li:last-child { border-bottom: 0; }
.items__name, .items b { font-weight: 600; }
.items .items__total { position: sticky; bottom: 0; background: var(--rbc-surface-2); }
.items .failed { background: var(--rbc-danger-bg); color: var(--rbc-danger-text); }
.failed .rbc-hint { color: inherit; }
.mixed { font-weight: 600; }
.rbc-inwrap > .actual { height: 48px; padding-left: 12px; padding-right: 48px; font-size: 18px; font-weight: 600; }
</style>
