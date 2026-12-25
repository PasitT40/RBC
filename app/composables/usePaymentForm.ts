import type { BankAccountList } from "./useBankAccountList";
import type { OrderPaymentInput, PaymentMethod, SavePaymentSlipsInput } from "./firestore/types";
import { MAX_PAYMENTS_PER_ORDER } from "~/utils/payments";
import {
  calcPayments, getDefaultAccount, hasPaymentErrors, isPaidLater, newPaymentRow, toPaymentInputs, validatePayments,
  type PaymentErrors, type PaymentRow, type RememberedAccounts, type RowErrors,
} from "~/utils/paymentForm";
import { toDateKey } from "~/utils/salesPeriod";

const STORAGE_KEY = "rbc-payment-accounts";

const readRemembered = (): RememberedAccounts => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
};

const noErrors = (): PaymentErrors => ({ isTotalWrong: false, rows: {} });

/** สถานะของส่วน "รับเงิน" แยกจาก component เพราะกล่องที่ครอบอยู่เป็นคนบันทึก */
export function usePaymentForm(bankAccounts: BankAccountList, source: { price: () => number | undefined; baseDate: () => string; isEditing?: boolean }) {
  const rows = ref<PaymentRow[]>([]);
  const isDetailed = ref(false);
  const errors = ref<PaymentErrors>(noErrors());
  const remembered = shallowRef<RememberedAccounts>({});
  const untouched = ref("");

  const isEditing = Boolean(source.isEditing);
  const price = computed(source.price);
  const baseDate = computed(source.baseDate);
  const amounts = computed(() => calcPayments(rows.value, price.value));

  watch(price, () => { errors.value.isTotalWrong = false; });

  const defaultAccount = (method: PaymentMethod) => getDefaultAccount(method, bankAccounts.accounts.value, remembered.value);
  const accountIdOf = (row: PaymentRow) => (row.accountId === undefined ? defaultAccount(row.method).id : row.accountId);

  /** บันทึกก่อนบัญชีโหลดเสร็จ บัญชีตั้งต้นจะกลายเป็น "ยังไม่ระบุบัญชี" โดยไม่มีใครเลือก */
  const waitForAccounts = async () => {
    if (price.value !== 0 && rows.value.some((row) => row.method !== "CASH" && row.accountId === undefined)) await bankAccounts.waitUntilLoaded();
  };

  const releaseSlip = (row: PaymentRow) => {
    if (row.slipUrl) URL.revokeObjectURL(row.slipUrl);
    row.slipUrl = "";
    row.slipFile = null;
  };

  const isUntouched = () => JSON.stringify(rows.value) === untouched.value;
  const markUntouched = () => { untouched.value = JSON.stringify(rows.value); };

  const reset = (next: PaymentRow[] = [], detailed = false) => {
    rows.value.forEach(releaseSlip);
    beforeCash.clear();
    rows.value = next;
    isDetailed.value = detailed;
    errors.value = noErrors();
    remembered.value = readRemembered();
    markUntouched();
  };


  const beforeCash = new Map<string, Pick<PaymentRow, "isReceived" | "fee">>();
  /** แก้ย้อนหลัง เงินที่เพิ่งเปลี่ยนเป็นเข้าแล้วเริ่มที่วันนี้เสมอ */
  const receive = (row: PaymentRow, value: boolean) => {
    if (value && !row.isReceived && isEditing) row.date = toDateKey(new Date());
    row.isReceived = value;
  };

  /** ก้อนที่บันทึกไว้แล้ว เปลี่ยนวิธีรับเงินไม่ได้แปลว่าวันที่หรือค่าธรรมเนียมเปลี่ยน */
  const setMethod = (row: PaymentRow, method: PaymentMethod) => {
    if (row.method === method) return;
    const wasCash = row.method === "CASH";
    if (wasCash) row.accountId = undefined;
    row.method = method;
    // อยู่ในเงินก้อนเดียวกับรายการอื่น วันที่และสถานะต้องแก้ทั้งก้อน
    if (row.depositId && !row.leavesDeposit) return;
    if (method === "CASH") {
      beforeCash.set(row.id, { isReceived: row.isReceived, fee: row.fee });
      receive(row, true);
      row.fee = "";
      releaseSlip(row);
    } else if (!row.isSaved) {
      receive(row, !isPaidLater(method));
      row.fee = "";
    } else if (wasCash && beforeCash.has(row.id)) {
      // แตะเงินสดพลาดแล้วเปลี่ยนกลับ เงินที่รออยู่ต้องไม่กลายเป็นเข้าแล้ว
      const before = beforeCash.get(row.id)!;
      receive(row, before.isReceived);
      row.fee = before.fee;
    }
  };

  const setReceived = (row: PaymentRow, value: boolean) => {
    row.date = null;
    receive(row, value);
    if (!value) row.fee = "";
    row.isDateGuess = false;
    clearError(row, "date");
  };

  const clearError = (row: PaymentRow, field: keyof RowErrors) => {
    delete errors.value.rows[row.id]?.[field];
    errors.value.isTotalWrong = false;
  };

  const canAdd = computed(() => rows.value.length < MAX_PAYMENTS_PER_ORDER);
  /** คืน id ของก้อนที่ต้องกรอกยอดต่อ */
  const addRow = (): string => {
    const last = rows.value[rows.value.length - 1]!;
    if (last.amount === null) last.amount = rows.value.length === 1 ? "" : String(amounts.value.amounts[rows.value.length - 1]);
    rows.value.push(newPaymentRow());
    isDetailed.value = true;
    errors.value.isTotalWrong = false;
    return last.id;
  };
  const removeRow = (row: PaymentRow) => {
    releaseSlip(row);
    rows.value = rows.value.filter((item) => item.id !== row.id);
    if (rows.value.length === 1) rows.value[0]!.amount = null;
    errors.value.isTotalWrong = false;
  };
  const fillRest = () => {
    rows.value[rows.value.length - 1]!.amount = null;
    errors.value.isTotalWrong = false;
  };

  const setSlip = (row: PaymentRow, file: File) => {
    releaseSlip(row);
    row.slipFile = file;
    row.slipUrl = URL.createObjectURL(file);
    row.removesSlip = false;
  };
  const removeSlip = (row: PaymentRow) => {
    if (row.slipFile) releaseSlip(row);
    else if (row.savedSlip) row.removesSlip = true;
  };

  const validate = () => {
    if (price.value === 0) return true;
    errors.value = validatePayments(rows.value, price.value, { baseDate: baseDate.value, hasBaseDateField: !isEditing });
    const isValid = !hasPaymentErrors(errors.value);
    if (!isValid) isDetailed.value = true;
    return isValid;
  };

  const toInputs = (): OrderPaymentInput[] =>
    toPaymentInputs(rows.value, price.value ?? 0, baseDate.value, bankAccounts.accounts.value, accountIdOf);

  /** file = รูปใหม่, null = ลบรูปเดิม เงินสดไม่มีสลิป */
  const slipChanges = (): SavePaymentSlipsInput["slips"] => (price.value === 0 ? [] : rows.value.flatMap((row) => {
    const file = row.method === "CASH" ? null : row.slipFile as File | null;
    const isRemoved = Boolean(row.savedSlip) && (row.method === "CASH" || row.removesSlip);
    return file || isRemoved ? [{ paymentId: row.id, file }] : [];
  }));

  const remember = (payments: OrderPaymentInput[]) => {
    const used = Object.fromEntries(payments.flatMap((payment) => (payment.account_id ? [[payment.method, payment.account_id]] : [])));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readRemembered(), ...used }));
    } catch {
      // เบราว์เซอร์ปิด storage ไว้ ครั้งหน้าใช้บัญชีแรกแทน
    }
  };

  onBeforeUnmount(() => rows.value.forEach(releaseSlip));

  return {
    rows, isDetailed, errors, price, baseDate, amounts, isEditing, bankAccounts, canAdd,
    accountIdOf, defaultAccount, reset, isUntouched, markUntouched, setMethod, setReceived, clearError, addRow, removeRow, fillRest,
    setSlip, removeSlip, validate, waitForAccounts, toInputs, slipChanges, remember,
  };
}
export type PaymentForm = ReturnType<typeof usePaymentForm>;
