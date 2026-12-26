<script setup lang="ts">
import AccountSelect from "./AccountSelect.vue";
import ExtraCostField from "./ExtraCostField.vue";
import InstallmentPicker from "./InstallmentPicker.vue";
import MethodPicker from "./MethodPicker.vue";
import SlipPickButton from "./SlipPickButton.vue";
import SlipRow from "./SlipRow.vue";
import SlipViewer from "./SlipViewer.vue";
import type { PaymentForm } from "~/composables/usePaymentForm";
import { formatDateShort, formatMoney } from "~/utils/format";
import { MAX_PAYMENTS_PER_ORDER } from "~/utils/payments";
import { accountLabel, isPaidLater, type PaymentRow } from "~/utils/paymentForm";
import { toDateKey } from "~/utils/salesPeriod";

/** รายการอื่นที่เข้าบัญชีมาเป็นเงินก้อนเดียวกัน */
export type DepositInfo = { status: "loading" | "ready" | "error"; others: number };

const props = defineProps<{ form: PaymentForm; note?: string; deposits?: Record<string, DepositInfo> }>();
const emit = defineEmits<{ (e: "edit-deposit" | "retry-deposit", depositId: string): void }>();

// form เป็นชุด ref ชุดเดียวตลอดอายุของกล่อง
const {
  rows, isDetailed, errors, price, baseDate, amounts, bankAccounts, canAdd, accountIdOf, defaultAccount,
  setMethod, setReceived, clearError, addRow, removeRow, fillRest, setSlip, removeSlip,
} = props.form;

const panel = ref<HTMLElement | null>(null);
const viewer = ref<InstanceType<typeof SlipViewer> | null>(null);
const today = () => toDateKey(new Date());

const single = computed(() => (!isDetailed.value && rows.value.length === 1 ? rows.value[0]! : null));
const isSplit = computed(() => rows.value.length > 1);
const hasDepositTag = computed(() => rows.value.some((row) => row.tag === "มัดจำ"));

/* ---------- บัญชี ---------- */
const needsAccount = computed(() => rows.value.some((row) => row.method !== "CASH"));
const hasActiveAccount = computed(() => bankAccounts.accounts.value.some((account) => account.is_active));
const replacedAccount = computed(() => {
  const row = rows.value.find((item) => item.accountId === undefined && defaultAccount(item.method).isReplaced);
  return row ? bankAccounts.accounts.value.find((account) => account.id === accountIdOf(row)) : undefined;
});

/* ---------- เงินก้อนเดียวกับรายการอื่น ---------- */
const depositOf = (row: PaymentRow): DepositInfo | null => {
  if (!row.depositId || row.leavesDeposit) return null;
  const info = props.deposits?.[row.depositId];
  return info && (info.status !== "ready" || info.others > 0) ? info : null;
};

const dateOf = (row: PaymentRow) => row.date ?? baseDate.value;
const setDate = (row: PaymentRow, value: string) => {
  row.date = value;
  row.isDateGuess = false;
  clearError(row, "date");
};
const setAmount = (row: PaymentRow, value: string) => {
  row.amount = value;
  clearError(row, "amount");
};
const setFee = (row: PaymentRow, value: string) => {
  row.fee = value;
  clearError(row, "fee");
};
const setExtraCost = (row: PaymentRow, value: string) => {
  row.extraCost = value;
  clearError(row, "extraCost");
};
/** ค่าส่งของ COD มักถูกหักจากยอดที่โอนมา ถ้าใส่ที่นี่ด้วยกำไรจะถูกหักสองครั้ง */
const extraHint = (row: PaymentRow, index = 0) => (index > 0 ? "ถ้าใส่ที่ก้อนอื่นแล้ว ไม่ต้องใส่ซ้ำ"
  : row.method === "COD" ? "เฉพาะที่ร้านจ่ายแยกเอง เช่น ค่าน้ำมัน ส่วนที่ขนส่งหักจากยอด COD ระบบคิดให้ตอนยืนยันเงินเข้า"
    : row.method === "CREDIT_CARD" ? "เช่น ค่าส่ง + ค่าน้ำมัน ไม่ต้องใส่ค่าธรรมเนียมบัตรที่ธนาคารหัก"
      : undefined);
const showsFee = (row: PaymentRow) => row.isReceived && row.method !== "CASH" && (isPaidLater(row.method) || row.fee !== "");

const focus = async (selector: string) => {
  await nextTick();
  const target = panel.value?.querySelector<HTMLElement>(selector);
  target?.focus();
  if (target instanceof HTMLInputElement && target.type === "text") target.select();
};
const showDetail = () => {
  isDetailed.value = true;
  void focus(rows.value[0]?.isReceived ? "input[type=date]" : ".rbc-sw");
};
const add = () => {
  const id = addRow();
  void focus(`[data-amount="${id}"]`);
};
const remove = (row: PaymentRow) => {
  removeRow(row);
  void focus("[data-add]");
};
const pickSlip = (row: PaymentRow, file: File) => setSlip(row, file);

const totalText = computed(() => {
  const { total, difference, hasInvalid } = amounts.value;
  if (price.value === undefined) return "ใส่ราคาที่ขายได้จริงก่อน ระบบจะคิดยอดให้";
  if (hasInvalid) return "จำนวนเงินบางก้อนยังไม่ถูกต้อง ตรวจแต่ละก้อนก่อนบันทึก";
  if (!difference) return `รวม ${formatMoney(total)} บาท ครบตามราคาขาย`;
  return difference > 0
    ? `ยอดรับเงินรวม ${formatMoney(total)} บาท ยังขาด ${formatMoney(difference)} บาท จากราคาขาย ${formatMoney(price.value)} บาท`
    : `ยอดรับเงินรวม ${formatMoney(total)} บาท เกินราคาขาย ${formatMoney(-difference)} บาท`;
});
const totalTone = computed(() => (price.value !== undefined && !amounts.value.difference && !amounts.value.hasInvalid ? "ok" : errors.value.isTotalWrong ? "err" : "warn"));
</script>

<template>
  <div ref="panel" class="pay" role="group" aria-labelledby="pay-label">
    <div class="pay__head">
      <span id="pay-label" class="rbc-label">รับเงิน</span>
      <span v-if="single && price" :class="['rbc-badge rbc-num', single.isReceived ? 'rbc-badge--ok' : 'rbc-badge--warn']">{{ single.isReceived ? "รับครบ" : "รอเงินเข้า" }} {{ formatMoney(amounts.total) }} บาท</span>
    </div>

    <div v-if="price === 0" class="rbc-hint">ราคา 0 บาท จึงไม่มีเงินให้ลงบัญชี</div>
    <template v-else>
      <div v-if="note || hasDepositTag" class="rbc-hint">{{ note || `เติมมัดจำ ${formatMoney(amounts.amounts[rows.findIndex((row) => row.tag === "มัดจำ")])} บาทให้แล้ว ตรวจวันที่และบัญชีของก้อนมัดจำก่อนบันทึก` }}</div>

      <template v-if="single">
        <MethodPicker :model-value="single.method" label="วิธีรับเงิน" @update:model-value="setMethod(single, $event)" />
        <div v-if="single.method === 'CREDIT_CARD'" class="pay__months">
          <span class="rbc-label">ผ่อนกับบัตร</span>
          <InstallmentPicker v-model="single.installment" label="ผ่อนกับบัตร" />
        </div>
        <AccountSelect :row="single" :bank-accounts="bankAccounts" :model-value="accountIdOf(single)" aria-label="เข้าบัญชี" @update:model-value="single.accountId = $event" />
      </template>

      <template v-if="needsAccount">
        <div v-if="replacedAccount" class="rbc-hint">บัญชีที่ใช้ครั้งก่อนปิดใช้แล้ว จึงเลือก {{ accountLabel(replacedAccount) }} ให้แทน</div>
        <div v-if="bankAccounts.status.value === 'error'" class="pay__warn" role="status">
          <v-icon icon="mdi-alert-outline" size="16" />
          <span>โหลดบัญชีรับเงินไม่สำเร็จ ยังบันทึกการขายได้ ระบบจะลงเป็น “ยังไม่ระบุบัญชี” <button type="button" class="rbc-link" @click="bankAccounts.load">ลองโหลดอีกครั้ง</button></span>
        </div>
        <div v-else-if="bankAccounts.status.value === 'ready' && !hasActiveAccount" class="rbc-hint">{{ bankAccounts.accounts.value.length ? "ไม่มีบัญชีรับเงินที่เปิดใช้อยู่" : "ยังไม่ได้เพิ่มบัญชีรับเงิน" }} บันทึกการขายได้ตามปกติ แล้วเติมบัญชีทีหลังได้ที่หน้ารายงาน</div>
      </template>

      <template v-if="single">
        <div class="pay__line">
          <template v-if="single.isReceived"><span>เงินเข้าแล้ว <b class="rbc-num">{{ formatDateShort(dateOf(single), "ยังไม่มีวันที่") }}</b></span><button type="button" class="rbc-link" aria-label="แก้วันที่เงินเข้า" @click="showDetail">แก้วันที่</button></template>
          <template v-else><span>ยืนยันเมื่อเงินเข้าได้ที่หน้ารายงาน</span><button type="button" class="rbc-link" @click="showDetail">แก้ไข</button></template>
        </div>
        <ExtraCostField :hint="extraHint(single)" :model-value="single.extraCost" :error="errors.rows[single.id]?.extraCost" @update:model-value="setExtraCost(single, $event)" />
        <div class="pay__line">
          <template v-if="single.method !== 'CASH'">
            <button v-if="single.slipFile" type="button" class="rbc-btn slip-on" aria-label="ดูสลิปที่แนบ" @click="viewer?.open(single)"><img :src="single.slipUrl" alt="">สลิป</button>
            <SlipPickButton v-else icon="mdi-receipt" @pick="pickSlip(single, $event)">แนบสลิป</SlipPickButton>
          </template>
          <button type="button" class="rbc-link pay__split" @click="add">+ แบ่งจ่าย</button>
        </div>
      </template>

      <template v-else>
        <div v-for="(row, index) in rows" :key="row.id" class="part">
          <div class="part__head">
            <span>{{ isSplit ? `ก้อนที่ ${index + 1}` : "รายละเอียดรับเงิน" }}</span>
            <span v-if="row.tag && isSplit" class="rbc-badge rbc-badge--plain rbc-badge--hold">{{ row.tag }}</span>
            <UiButton v-if="isSplit" class="part__delete" variant="ghost" size="sm" icon-only icon="mdi-trash-can-outline" :aria-label="`ลบก้อนที่ ${index + 1}`" @click="remove(row)" />
          </div>
          <MethodPicker :model-value="row.method" :label="isSplit ? `วิธีรับเงิน ก้อนที่ ${index + 1}` : 'วิธีรับเงิน'" :disabled-methods="depositOf(row) ? ['CASH'] : []" @update:model-value="setMethod(row, $event)" />
          <div v-if="row.method === 'CREDIT_CARD'" class="pay__months">
            <span class="rbc-label">ผ่อนกับบัตร</span>
            <InstallmentPicker v-model="row.installment" :label="isSplit ? `ผ่อนกับบัตร ก้อนที่ ${index + 1}` : 'ผ่อนกับบัตร'" />
          </div>
          <div class="part__grid">
            <UiField v-slot="{ id }" class="part__full" label="เข้าบัญชี">
              <AccountSelect :id="id" :row="row" :bank-accounts="bankAccounts" :model-value="accountIdOf(row)" :disabled="Boolean(depositOf(row))" @update:model-value="row.accountId = $event" />
            </UiField>
            <UiField v-slot="{ id, describedBy, invalid }" label="จำนวน (บาท)" :error="errors.rows[row.id]?.amount" :hint="row.amount === null && isSplit ? 'ส่วนที่เหลือ คิดให้เอง' : ''">
              <div class="rbc-inwrap">
                <input :id="id" class="rbc-input rbc-num part__money" type="text" inputmode="decimal" autocomplete="off" placeholder="0" :data-amount="row.id" :value="row.amount ?? (price === undefined ? '' : amounts.amounts[index])" :aria-invalid="invalid" :aria-describedby="describedBy" @input="setAmount(row, ($event.target as HTMLInputElement).value)">
                <span class="rbc-suffix">บาท</span>
              </div>
            </UiField>
            <div class="part__status"><UiSwitch :model-value="row.isReceived" on-text="เงินเข้าแล้ว" off-text="รอเงินเข้า" :disabled="Boolean(depositOf(row)) || row.method === 'CASH'" @update:model-value="setReceived(row, $event)" /></div>
            <UiField v-if="row.isReceived" v-slot="{ id, describedBy, invalid }" label="วันที่เงินเข้า" :error="errors.rows[row.id]?.date">
              <input :id="id" class="rbc-input" type="date" :max="today()" :value="dateOf(row)" :disabled="Boolean(depositOf(row))" :aria-invalid="invalid" :aria-describedby="describedBy" @change="setDate(row, ($event.target as HTMLInputElement).value)">
              <span v-if="row.isDateGuess && !invalid" class="rbc-hint rbc-text-warn part__guess">มาจากวันที่บันทึกการจอง ตรวจว่าตรงกับวันรับมัดจำ</span>
            </UiField>
            <div v-else class="rbc-hint part__full">ยืนยันเมื่อเงินเข้าได้ที่หน้ารายงาน › เงินเข้าบัญชี</div>
            <UiField v-if="showsFee(row)" v-slot="{ id, describedBy, invalid }" class="part__full" label="ค่าธรรมเนียมที่ถูกหักก่อนเงินเข้า (ถ้ามี)" :error="errors.rows[row.id]?.fee" :hint="depositOf(row) ? 'ส่วนแบ่งจากค่าธรรมเนียมรวมของเงินก้อนนี้ หักจากกำไร' : 'ธนาคารหรือขนส่งหักไว้ หักจากกำไร'">
              <div class="rbc-inwrap">
                <input :id="id" class="rbc-input rbc-num part__money" type="text" inputmode="decimal" autocomplete="off" placeholder="0" :value="row.fee" :aria-invalid="invalid" :aria-describedby="describedBy" @input="setFee(row, ($event.target as HTMLInputElement).value)">
                <span class="rbc-suffix">บาท</span>
              </div>
            </UiField>
            <ExtraCostField class="part__full" :hint="extraHint(row, index)" :model-value="row.extraCost" :error="errors.rows[row.id]?.extraCost" @update:model-value="setExtraCost(row, $event)" />
            <div v-if="depositOf(row)" class="rbc-hint part__full" role="status">
              <template v-if="depositOf(row)!.status === 'loading'">กำลังตรวจรายการที่เข้าเป็นเงินก้อนเดียวกัน…</template>
              <template v-else-if="depositOf(row)!.status === 'error'">โหลดรายการในเงินก้อนเดียวกันไม่สำเร็จ จึงยังแก้วันที่และบัญชีไม่ได้ <button type="button" class="rbc-link" @click="emit('retry-deposit', row.depositId!)">ลองใหม่</button></template>
              <template v-else>เข้าบัญชีเป็นเงินก้อนเดียวกับอีก {{ depositOf(row)!.others }} รายการ วันที่และบัญชีต้องแก้ทั้งก้อน
                <span class="part__links"><button type="button" class="rbc-link" @click="emit('edit-deposit', row.depositId!)">แก้เงินทั้งก้อน</button><button type="button" class="rbc-link" @click="row.leavesDeposit = true">แยกออกจากก้อน</button></span>
              </template>
            </div>
            <div v-else-if="row.leavesDeposit" class="rbc-hint part__full" role="status">จะแยกออกจากเงินก้อนเดิมเมื่อกดบันทึก และนับเป็นเงินเข้าอีก 1 ครั้ง</div>
            <SlipRow v-if="row.method !== 'CASH' || row.savedSlip" class="part__full" :row="row" @pick="pickSlip(row, $event)" @remove="removeSlip(row)" @keep="row.removesSlip = false" @view="viewer?.open(row)" />
          </div>
        </div>
        <UiButton data-add class="pay__add" variant="accent" size="sm" icon="mdi-plus" :disabled="!canAdd" @click="add">{{ isSplit ? "แบ่งจ่ายอีกก้อน" : "แบ่งจ่าย" }}</UiButton>
        <div v-if="!canAdd" class="rbc-hint">แบ่งจ่ายได้ไม่เกิน {{ MAX_PAYMENTS_PER_ORDER }} ก้อน</div>
        <div :class="['pay__total rbc-num', `pay__total--${totalTone}`]" :role="totalTone === 'err' ? 'alert' : 'status'" :data-pay-error="totalTone === 'err' || undefined" tabindex="-1">
          <v-icon :icon="totalTone === 'ok' ? 'mdi-check' : totalTone === 'err' ? 'mdi-alert-circle-outline' : 'mdi-alert-outline'" size="18" />
          <span>{{ totalText }}</span>
          <UiButton v-if="price !== undefined && amounts.difference > 0" size="sm" @click="fillRest">ใส่ส่วนที่ขาดในก้อนสุดท้าย</UiButton>
        </div>
      </template>
    </template>

    <SlipViewer ref="viewer" @pick="pickSlip" @remove="removeSlip" />
  </div>
</template>

<style scoped>
.pay { display: grid; gap: 8px; min-width: 0; }
.pay__head { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.pay__head .rbc-badge { margin-left: auto; }
.pay__line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 13px; line-height: 1.5; color: var(--rbc-ink-2); }
.pay__line .rbc-link { justify-content: center; min-width: 44px; font-size: 13px; }
.pay__months { display: grid; min-width: 0; margin: -6px 0 -2px; }
.pay__split { margin-left: auto; }
.pay__warn { display: flex; align-items: flex-start; gap: 6px; font-size: 12.5px; font-weight: 600; line-height: 1.5; color: var(--rbc-warn-text); }
.pay__warn .rbc-link { font-size: 12.5px; }
.pay__add { justify-self: start; }
.pay__total { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border-radius: var(--rbc-r-md); font-size: 13.5px; font-weight: 600; line-height: 1.5; }
.pay__total > span { flex: 1; min-width: 180px; }
.pay__total--ok { background: var(--rbc-ok-bg); color: var(--rbc-ok-text); }
.pay__total--warn { background: var(--rbc-warn-bg); color: var(--rbc-warn-text); }
.pay__total--err { background: var(--rbc-danger-bg); color: var(--rbc-danger-text); box-shadow: inset 0 0 0 1px var(--rbc-danger-line); }
.slip-on { padding-left: 4px; border-color: transparent; background: var(--rbc-ok-bg); color: var(--rbc-ok-text); }
.slip-on:hover { background: var(--rbc-ok-bg); filter: brightness(.97); }
.slip-on img { width: calc(var(--rbc-ctl) - 10px); height: calc(var(--rbc-ctl) - 10px); border-radius: 5px; object-fit: cover; }
.part { display: grid; gap: 10px; min-width: 0; padding: 10px 12px 12px; border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-md); background: var(--rbc-surface-2); }
.part__head { display: flex; align-items: center; gap: 8px; min-height: 34px; font-weight: 600; }
.part__delete { margin-left: auto; }
.part__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; align-items: start; }
.part__full { grid-column: 1 / -1; }
.part__status { display: flex; align-items: center; min-height: var(--rbc-ctl); margin-top: 26px; }
.rbc-inwrap > .part__money { padding-left: 12px; padding-right: 44px; }
.part__guess { font-weight: 600; }
.part__links { display: flex; flex-wrap: wrap; gap: 0 16px; }
</style>
