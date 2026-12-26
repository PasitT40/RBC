import type {
  BankAccountRecord, InstallmentMonths, OrderPayment, OrderPaymentInput, OrderRecord, PaymentAccountSnapshot, PaymentMethod, SavePaymentSlipsInput,
} from "../composables/firestore/types";
import { BANK_LABELS, PAYMENT_METHOD_LABELS, arePaymentsEqual, describeMethod, isPaymentDate, toSatang } from "./payments";
import { formatMoney } from "./format";
import { toDateKey, toLocalDate } from "./salesPeriod";

/** เงินหนึ่งก้อนในฟอร์ม ใช้ร่วมกันทั้งกล่องขายและกล่องแก้ข้อมูลรับเงิน */
export type PaymentRow = {
  id: string;
  /** มีอยู่ในการขายที่บันทึกแล้ว */
  isSaved: boolean;
  method: PaymentMethod;
  /** ใช้เฉพาะบัตรเครดิต null = ไม่ผ่อน */
  installment: InstallmentMonths | null;
  /** undefined = ยังไม่ได้เลือกเอง ใช้บัญชีตั้งต้นของวิธีนั้น, null = ยังไม่ระบุบัญชี */
  accountId: string | null | undefined;
  /** บัญชีที่บันทึกไว้เดิม ใช้แสดงและบันทึกซ้ำได้แม้โหลดบัญชีไม่สำเร็จ */
  savedAccount: { id: string; account: PaymentAccountSnapshot } | null;
  /** null = ส่วนที่เหลือจากก้อนอื่น คิดให้เอง */
  amount: string | null;
  isReceived: boolean;
  /** null = ตามวันที่ขาย */
  date: string | null;
  fee: string;
  /** ค่าส่ง ค่าน้ำมัน ที่ร้านจ่ายเอง ใส่ได้ทุกวิธีรับเงิน */
  extraCost: string;
  /** แสดงระหว่างบันทึกการขายเท่านั้น ไม่ถูกเก็บ */
  tag: "" | "มัดจำ" | "ส่วนที่เหลือ";
  isDateGuess: boolean;
  slipFile: File | null;
  slipUrl: string;
  savedSlip: string | null;
  removesSlip: boolean;
  depositId: string | null;
  leavesDeposit: boolean;
};

export type RowErrors = { amount?: string; date?: string; fee?: string; extraCost?: string };
export type PaymentErrors = { isTotalWrong: boolean; rows: Record<string, RowErrors> };

/** บัตรและ COD เงินเข้าทีหลัง ส่วนโอนและเงินสดรับแล้วตอนขาย */
export const isPaidLater = (method: PaymentMethod) => method === "CREDIT_CARD" || method === "COD";

export const newPaymentRow = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  id: crypto.randomUUID(), isSaved: false, method: "TRANSFER", installment: null, accountId: undefined, savedAccount: null, amount: null,
  isReceived: !isPaidLater(over.method ?? "TRANSFER"), date: null, fee: "", extraCost: "", tag: "", isDateGuess: false,
  slipFile: null, slipUrl: "", savedSlip: null, removesSlip: false, depositId: null, leavesDeposit: false,
  ...over,
});

export const rowFromPayment = (payment: OrderPayment): PaymentRow => newPaymentRow({
  id: payment.id,
  isSaved: true,
  method: payment.method,
  installment: payment.installment_months ?? null,
  accountId: payment.account_id,
  savedAccount: payment.account_id && payment.account ? { id: payment.account_id, account: payment.account } : null,
  amount: String(payment.amount),
  isReceived: payment.received_date !== null,
  date: payment.received_date,
  fee: payment.fee ? String(payment.fee) : "",
  extraCost: payment.extra_cost ? String(payment.extra_cost) : "",
  savedSlip: payment.slip_path ?? null,
  depositId: payment.bank_deposit_id ?? null,
});

/**
 * รับ "5000", "5,000.50" และเลขไทย ว่าง = undefined นอกนั้น = NaN
 * ลูกน้ำต้องคั่นถูกหลัก "5,00" อาจตั้งใจพิมพ์ 500 หรือ 5,000 ก็ได้ จึงไม่เดาให้
 */
export const parseMoney = (value: unknown): number | undefined => {
  const text = String(value ?? "").trim().replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50));
  if (!text) return undefined;
  return /^(\d+|\d{1,3}(,\d{3})+)(\.\d{0,2})?$/.test(text) ? Number(text.replaceAll(",", "")) : NaN;
};
export const MONEY_FORMAT_HINT = "ใส่เป็นตัวเลข เช่น 5,000 หรือ 5000.50";

/** เติมก้อนมัดจำเฉพาะเมื่อยอดใช้ได้จริง ใช้แค่ยอดกับวันที่ ไม่แตะชื่อ เบอร์ หรือหมายเหตุของผู้จอง */
export const buildDepositRows = (deposit: unknown, listPrice: unknown, reservedOn: string): PaymentRow[] | null => {
  if (typeof deposit !== "number" || typeof listPrice !== "number" || !(deposit > 0) || !(deposit < listPrice)) return null;
  return [
    newPaymentRow({ amount: String(deposit), date: reservedOn, tag: "มัดจำ", isDateGuess: Boolean(reservedOn) }),
    newPaymentRow({ tag: "ส่วนที่เหลือ" }),
  ];
};

/** คิดเป็นสตางค์ทั้งหมด difference > 0 คือยังขาด */
export const calcPayments = (rows: PaymentRow[], price: number | undefined) => {
  const typed = rows.map((row) => {
    const satang = row.amount === null ? 0 : toSatang(parseMoney(row.amount));
    return Number.isSafeInteger(satang) && satang > 0 ? satang : 0;
  });
  const target = toSatang(price);
  const rest = Math.max(0, target - typed.reduce((sum, satang) => sum + satang, 0));
  const amounts = rows.map((row, index) => (row.amount === null ? rest : typed[index]!));
  const total = amounts.reduce((sum, satang) => sum + satang, 0);
  return {
    amounts: amounts.map((satang) => satang / 100),
    /** ก้อนที่อ่านยอดไม่ได้หรือเป็น 0 ถูกคิดเป็น 0 ก้อนสุดท้ายจึงเติมให้ครบพอดีได้ ทั้งที่ยังบันทึกไม่ได้ */
    hasInvalid: target > 0 && rows.some((row, index) => (rows.length > 1 || (row.amount ?? "") !== "") && !(amounts[index]! > 0)),
    total: total / 100,
    difference: price === undefined ? 0 : (target - total) / 100,
  };
};

export const validatePayments = (rows: PaymentRow[], price: number | undefined, options: {
  baseDate: string;
  /** วันที่ขายมีช่องและข้อผิดพลาดของตัวเองอยู่แล้ว */
  hasBaseDateField?: boolean;
  today?: string;
}): PaymentErrors => {
  const { baseDate, hasBaseDateField = false, today = toDateKey(new Date()) } = options;
  const { amounts, difference } = calcPayments(rows, price);
  const errors: PaymentErrors = { isTotalWrong: price !== undefined && difference !== 0, rows: {} };
  rows.forEach((row, index) => {
    const found: RowErrors = {};
    const amount = amounts[index]!;
    const typed = parseMoney(row.amount);
    if (Number.isNaN(typed)) found.amount = MONEY_FORMAT_HINT;
    else if (typed !== undefined && !Number.isSafeInteger(toSatang(typed))) found.amount = "จำนวนเงินสูงเกินกว่าที่ระบบรับได้";
    else if (rows.length > 1 && price !== undefined && !(amount > 0)) found.amount = "ใส่จำนวนเงิน หรือลบก้อนนี้ออก";
    if (row.isReceived) {
      const date = row.date ?? baseDate;
      if (row.date !== null || !hasBaseDateField) {
        if (date > today) found.date = "วันที่เงินเข้าต้องไม่เกินวันนี้";
        else if (!isPaymentDate(date, today)) found.date = "กรุณาเลือกวันที่เงินเข้า";
      }
      const fee = parseMoney(row.fee) ?? 0;
      if (!Number.isFinite(fee) || fee < 0) found.fee = "ค่าธรรมเนียมต้องเป็นตัวเลข 0 ขึ้นไป เช่น 120 หรือ 120.50";
      else if (toSatang(fee) > toSatang(amount)) found.fee = "ค่าธรรมเนียมต้องไม่เกินจำนวนเงินของก้อนนี้";
    }
    if (!Number.isSafeInteger(toSatang(parseMoney(row.extraCost)))) found.extraCost = "ค่าธรรมเนียมที่ร้านจ่ายต้องเป็นตัวเลข 0 ขึ้นไป เช่น 120 หรือ 120.50";
    if (Object.keys(found).length) errors.rows[row.id] = found;
  });
  return errors;
};
export const hasPaymentErrors = (errors: PaymentErrors) => errors.isTotalWrong || Object.keys(errors.rows).length > 0;

/* ---------- บัญชี ---------- */

export type RememberedAccounts = Partial<Record<PaymentMethod, string>>;

/** บัญชีที่ใช้ล่าสุดกับวิธีนั้น ถ้าปิดใช้ไปแล้วเลือกบัญชีแรกที่เปิดใช้แทนและต้องบอกผู้ใช้ */
export const getDefaultAccount = (method: PaymentMethod, accounts: BankAccountRecord[], remembered: RememberedAccounts) => {
  if (method === "CASH") return { id: null, isReplaced: false };
  const last = accounts.find((account) => account.id === (remembered[method] ?? remembered.TRANSFER));
  if (last?.is_active) return { id: last.id, isReplaced: false };
  const first = accounts.find((account) => account.is_active);
  return { id: first?.id ?? null, isReplaced: Boolean(last && first) };
};

export const accountLabel = (account: Pick<PaymentAccountSnapshot, "name" | "last4">) =>
  account.last4 ? `${account.name} ••${account.last4}` : account.name;

/** ข้อมูลบัญชีปัจจุบันก่อน ถ้าไม่มีค่อยใช้สำเนาตอนบันทึก ให้ตรงกับที่ payments.ts ใช้รวมยอด */
export const resolvePaymentAccount = (payment: Pick<OrderPayment, "account_id" | "account">, accounts: BankAccountRecord[]): PaymentAccountSnapshot | null =>
  accounts.find((account) => account.id === payment.account_id) ?? payment.account;

export const toPaymentInputs = (
  rows: PaymentRow[],
  price: number,
  baseDate: string,
  accounts: BankAccountRecord[],
  getAccountId: (row: PaymentRow) => string | null,
): OrderPaymentInput[] => {
  // ขาย 0 บาทไม่มีเงินให้ลงบัญชี
  if (toSatang(price) === 0) return [];
  const { amounts } = calcPayments(rows, price);
  return rows.map((row, index) => {
    const accountId = row.method === "CASH" ? null : getAccountId(row);
    const account = !accountId ? null
      : row.savedAccount?.id === accountId ? row.savedAccount.account
        : accounts.find((item) => item.id === accountId) ?? null;
    return {
      id: row.id,
      method: row.method,
      amount: amounts[index]!,
      fee: row.isReceived && row.method !== "CASH" ? parseMoney(row.fee) ?? 0 : 0,
      account_id: account ? accountId : null,
      account,
      received_date: row.isReceived ? row.date ?? baseDate : null,
      ...(parseMoney(row.extraCost) ? { extra_cost: parseMoney(row.extraCost) } : {}),
      ...(row.method === "CREDIT_CARD" && row.installment ? { installment_months: row.installment } : {}),
      ...(row.leavesDeposit ? { leaves_deposit: true } : {}),
    };
  });
};

/* ---------- เทียบกับที่บันทึกไว้จริง ---------- */

/** "" = ใช้ต่อได้, changed = แก้จากเครื่องอื่น, cancelled = ยกเลิกการขายไปแล้ว */
export type OrderConflict = "" | "changed" | "cancelled";

/**
 * ฟอร์มที่เปิดอยู่ยังตรงกับรายการล่าสุดหรือไม่ ถ้ารับข้อมูลที่คนอื่นแก้มาเฉย ๆ การบันทึกครั้งถัดไปจะทับของเขา
 * depositId = เงินก้อนที่กล่องนี้เพิ่งแก้ เลขรอบจึงเพิ่มได้หนึ่ง รวมถึงตอนที่คำตอบของการกดครั้งก่อนหาย
 * แต่ข้อมูลอื่นทุกช่องนอกจากบัญชี วันที่ และค่าธรรมเนียมของก้อนนั้นต้องเหมือนเดิม
 */
export const checkFreshOrder = (
  current: Pick<OrderRecord, "payments_rev" | "payments">, latest: Pick<OrderRecord, "payments_rev" | "payments" | "status"> | undefined, depositId = "",
): OrderConflict => {
  if (latest && latest.status !== "CONFIRMED") return "cancelled";
  const step = latest ? (latest.payments_rev ?? 0) - (current.payments_rev ?? 0) : -1;
  if (step === 0) return "";
  if (step !== 1 || !depositId) return "changed";
  const expected = (current.payments ?? []).map((payment) => {
    const saved = payment.bank_deposit_id === depositId ? latest?.payments?.find(({ id }) => id === payment.id) : undefined;
    return saved ? { ...payment, account_id: saved.account_id, received_date: saved.received_date, fee: saved.fee, extra_cost: saved.extra_cost } : payment;
  });
  return arePaymentsEqual(expected, latest?.payments) ? "" : "changed";
};

type Slips = SavePaymentSlipsInput["slips"];

/**
 * การขายถูกบันทึกไว้ตั้งแต่ครั้งก่อน แต่ฟอร์มอาจถูกแก้หลังจากนั้น ของจริงคือที่บันทึกไว้
 * สลิปเป็นหลักฐานของเงินก้อนนั้น จึงแนบเฉพาะก้อนเดิมที่วิธีและยอดยังตรงกันและยังไม่มีสลิป
 */
export const matchSavedSale = (
  sent: { price: number; soldAt: Date; channel: string; payments: OrderPaymentInput[]; slips: Slips },
  saved: Pick<OrderRecord, "sold_price" | "sold_at" | "sold_channel" | "payments">,
) => {
  const savedPayments = saved.payments ?? [];
  const isSameMoney = (a: OrderPaymentInput, b: OrderPaymentInput) => a.method === b.method && toSatang(a.amount) === toSatang(b.amount);
  const slips = sent.slips.filter(({ paymentId, file }) => {
    const payment = savedPayments.find(({ id }) => id === paymentId);
    const typed = sent.payments.find(({ id }) => id === paymentId);
    return Boolean(file && payment && typed && payment.method !== "CASH" && !payment.slip_path && isSameMoney(typed, payment));
  });
  const savedDate = toLocalDate(saved.sold_at);
  const isSame = toSatang(sent.price) === toSatang(saved.sold_price) && sent.channel === saved.sold_channel
    && savedDate !== null && toDateKey(savedDate) === toDateKey(sent.soldAt)
    && sent.payments.length === savedPayments.length
    && sent.payments.every((payment, index) => {
      const other = savedPayments[index]!;
      return isSameMoney(payment, other) && toSatang(payment.fee) === toSatang(other.fee)
        && toSatang(payment.extra_cost) === toSatang(other.extra_cost)
        && payment.account_id === other.account_id && payment.received_date === other.received_date
        && (payment.installment_months ?? null) === (other.installment_months ?? null);
    });
  return { isSame, slips, skippedSlips: sent.slips.length - slips.length };
};

/** คำตอบของการแนบสลิปหายระหว่างทาง ชื่อไฟล์มี uploadKey จึงรู้แน่ว่าเป็นรูปที่ส่งไป ไม่ใช่รูปจากเครื่องอื่น */
export const areSlipsSaved = (order: Pick<OrderRecord, "payments" | "payments_rev">, expectedRev: number, slips: Slips): boolean =>
  order.payments_rev === expectedRev + 1 && slips.every(({ paymentId, file, uploadKey }) => {
    const payment = order.payments?.find(({ id }) => id === paymentId);
    if (!payment) return false;
    return file ? Boolean(uploadKey && payment.slip_path?.endsWith(`_${uploadKey}.jpg`)) : !payment.slip_path;
  });

/* ---------- ข้อความสรุป ---------- */

const UNSPECIFIED_ACCOUNT = "ยังไม่ระบุบัญชี";

/** "โอน · บัญชีร้าน ••4821" ต่อท้ายข้อความหลังบันทึกการขาย */
export const summarizeSavedPayments = (payments: OrderPaymentInput[], accounts: BankAccountRecord[] = []): string => {
  const [first] = payments;
  if (!first) return "";
  const pending = payments.filter((payment) => payment.received_date === null).reduce((sum, payment) => sum + toSatang(payment.amount), 0) / 100;
  if (payments.length > 1) return `แบ่ง ${payments.length} ก้อน${pending ? ` · รอเงินเข้า ${formatMoney(pending)} บาท` : ""}`;
  if (first.method === "CASH") return PAYMENT_METHOD_LABELS.CASH;
  const account = resolvePaymentAccount(first, accounts);
  return `${describeMethod(first)} · ${account ? accountLabel(account) : UNSPECIFIED_ACCOUNT}${pending ? " · รอเงินเข้า" : ""}`;
};

/** ข้อความในคอลัมน์รับเงินและ CSV การขาย เงินสดไม่มีสลิปจึงไม่นับ */
export const describeOrderPayments = (order: Pick<OrderRecord, "payments">, accounts: BankAccountRecord[] = []) => {
  const payments = order.payments;
  if (!payments) return { text: "ยังไม่ระบุ", isMissing: true, isPending: false, slips: 0, slipSlots: 0, csv: ["ยังไม่ระบุ", "ยังไม่ระบุ", "ยังไม่ระบุ", "ไม่มี"] };
  const names = payments.flatMap((payment) => (payment.method === "CASH" ? [] : [resolvePaymentAccount(payment, accounts)]));
  const slots = payments.filter((payment) => payment.method !== "CASH");
  const slips = slots.filter((payment) => payment.slip_path).length;
  const isPending = payments.some((payment) => payment.received_date === null);
  const [first] = payments;
  const text = !first ? "ไม่มียอดรับ"
    : payments.length > 1 ? `แบ่ง ${payments.length} ก้อน`
      : first.method === "CASH" ? PAYMENT_METHOD_LABELS.CASH
        : `${describeMethod(first)} · ${names[0]?.name ?? UNSPECIFIED_ACCOUNT}`;
  const joinUnique = (values: string[]) => [...new Set(values)].join(" + ");
  return {
    text, isMissing: false, isPending, slips, slipSlots: slots.length,
    csv: [
      joinUnique(payments.map(describeMethod)) || "ไม่มียอดรับ",
      joinUnique(names.map((account) => (account ? accountLabel(account) : UNSPECIFIED_ACCOUNT))),
      isPending ? "รอเงินเข้า" : "เข้าแล้ว",
      !slips ? "ไม่มี" : slots.length > 1 ? `${slips}/${slots.length}` : "มี",
    ],
  };
};

export const bankAndHolder = (account: PaymentAccountSnapshot) => `${BANK_LABELS[account.bank]} · ${account.holder_name}`;

/* ---------- สลิป ---------- */

/**
 * ที่เก็บรูปยังไม่ได้ตั้งค่า CORS เบราว์เซอร์จะบล็อกและ SDK รายงานเหมือนเน็ตหลุด
 * จึงต้องไม่ใช้ข้อความกลาง ที่จะบอกว่าไม่มีอินเทอร์เน็ต
 */
export const describeSlipReadError = (error: unknown, isOnline: boolean): string => {
  const code = String((error as { code?: unknown })?.code ?? "");
  if (/object-not-found$/.test(code)) return "ไม่พบรูปสลิปนี้ อาจถูกลบไปแล้ว";
  if (/unauthorized$|unauthenticated$/.test(code)) return "บัญชีนี้ไม่มีสิทธิ์เปิดสลิป ลองออกจากระบบแล้วเข้าใหม่";
  if (!isOnline) return "เครื่องนี้ไม่ได้ต่ออินเทอร์เน็ต ต่อแล้วลองเปิดอีกครั้ง";
  return "ยังเปิดรูปสลิปบนหน้านี้ไม่ได้ ข้อมูลรับเงินไม่ได้รับผลกระทบ ลองอีกครั้ง ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบตรวจการตั้งค่าที่เก็บรูป (CORS)";
};
