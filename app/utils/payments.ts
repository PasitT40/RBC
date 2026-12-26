import type {
  BankAccountInput, BankAccountRecord, BankCode, OrderPayment, OrderPaymentFields, OrderPaymentInput, OrderRecord,
  InstallmentMonths, PaymentAccountSnapshot, PaymentMethod,
} from "../composables/firestore/types";
import { toDateKey } from "./salesPeriod";

export const PAYMENT_METHODS = ["TRANSFER", "CREDIT_CARD", "COD", "CASH"] as const satisfies readonly PaymentMethod[];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  TRANSFER: "โอน", CREDIT_CARD: "บัตรเครดิต", COD: "COD", CASH: "เงินสด",
};
export const INSTALLMENT_MONTHS = [3, 6, 10] as const satisfies readonly InstallmentMonths[];
/** "บัตรเครดิต ผ่อน 6 เดือน" ใช้ทุกที่ที่บอกวิธีรับเงินของก้อนหนึ่ง */
export const describeMethod = ({ method, installment_months: months }: Pick<OrderPayment, "method" | "installment_months">): string =>
  months ? `${PAYMENT_METHOD_LABELS[method]} ผ่อน ${months} เดือน` : PAYMENT_METHOD_LABELS[method];
export const BANK_LABELS: Record<BankCode, string> = {
  KBANK: "กสิกรไทย", SCB: "ไทยพาณิชย์", BBL: "กรุงเทพ", KTB: "กรุงไทย", BAY: "กรุงศรีอยุธยา", TTB: "ทหารไทยธนชาต",
  GSB: "ออมสิน", BAAC: "ธ.ก.ส.", GHB: "อาคารสงเคราะห์", UOB: "ยูโอบี", CIMBT: "ซีไอเอ็มบี ไทย", KKP: "เกียรตินาคินภัทร",
  TISCO: "ทิสโก้", LHB: "แลนด์ แอนด์ เฮ้าส์", CLICX: "คลิกซ์ (CLICX)", OTHER: "อื่น ๆ",
};

export const MAX_PAYMENTS_PER_ORDER = 10;
// Every order written in a transaction runs the owner check in firestore.rules, which has a call limit.
export const MAX_DEPOSIT_ORDERS = 50;
export const MAX_PAYMENT_MONTHS = 12;

// When a bank must report a holder to the Revenue Department. Two alternative conditions, both inclusive:
// REPORTING_COUNT_ALONE times, or REPORTING_COUNT_WITH_AMOUNT times together with REPORTING_AMOUNT_WITH_COUNT baht.
// Per bank and holder, 1 January to 31 December. Card machine payments count one by one at the amount paid.
// Checked 24 Dec 2026. A ministerial regulation may raise the figures; it was not established that none has.
// - Revenue Code section 3 septdecies (มาตรา 3 สัตตรส): https://rd.go.th/5951.html
// - Revenue Department Q&A: https://www.rd.go.th/fileadmin/download/Q%26A_271162.pdf
// - Ministerial Regulation 355, clauses 1, 2 and 4: https://www.rd.go.th/fileadmin/user_upload/kormor/newlaw/mr355.pdf
export const REPORTING_COUNT_ALONE = 3000;
export const REPORTING_COUNT_WITH_AMOUNT = 400;
export const REPORTING_AMOUNT_WITH_COUNT = 2_000_000;
/** เตือนล่วงหน้าเมื่อถึงสัดส่วนนี้ของเงื่อนไขใดเงื่อนไขหนึ่ง เป็นค่าที่ร้านเลือกเอง ไม่ได้มาจากกฎหมาย */
export const REPORTING_NEAR_RATIO = 0.8;

export type ReportingLevel = "empty" | "below" | "near" | "reached";
const formatCount = (value: number) => value.toLocaleString("en-US");
/** Every sentence about the reporting limits lives here and in describeReporting, nowhere else. */
export const REPORTING_COPY = {
  rule: `ธนาคารส่งข้อมูลให้กรมสรรพากรเมื่อบัญชีของเจ้าของคนเดียวกันในธนาคารเดียวกัน มีเงินเข้าในหนึ่งปี ${formatCount(REPORTING_COUNT_ALONE)} ครั้งขึ้นไป หรือ ${formatCount(REPORTING_COUNT_WITH_AMOUNT)} ครั้งขึ้นไปและยอดรวม ${formatCount(REPORTING_AMOUNT_WITH_COUNT)} บาทขึ้นไป`,
  note: "การถูกส่งข้อมูลไม่ได้แปลว่าต้องเสียภาษีเสมอไป และเกณฑ์อาจเปลี่ยนได้ภายหลัง",
  source: { label: "ดูเกณฑ์จากกรมสรรพากร", url: "https://rd.go.th/5951.html" },
  disclaimer: "นับเฉพาะเงินจากการขายในระบบ ธนาคารนับเงินเข้าอื่นด้วย และไม่ใช่คำแนะนำด้านภาษี",
  levels: { empty: "ยังไม่มีเงินเข้า", below: "ยังไม่ถึงเกณฑ์", near: "ใกล้ถึงเกณฑ์", reached: "ถึงเกณฑ์แล้ว" } satisfies Record<ReportingLevel, string>,
};

/* ---------- เงินและวันที่ ---------- */

/** รวมเงินเป็นสตางค์เสมอ กันเศษทศนิยมอย่าง 0.1 + 0.2 */
export const toSatang = (baht: unknown): number => Math.round(Number(baht ?? 0) * 100);
const toBaht = (satang: number) => satang / 100;

const FIRST_DATE = "2000-01-01";
export const isPaymentDate = (key: unknown, today = toDateKey(new Date())): key is string => {
  const match = typeof key === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(key) : null;
  if (!match) return false;
  // วันที่ที่ไม่มีจริงอย่าง 2026-02-30 จะเลื่อนไปเดือนถัดไปและไม่เท่าค่าเดิม
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return toDateKey(date) === key && key! >= FIRST_DATE && key! <= today;
};

export const listMonths = (fromMonth: string, toMonth: string): string[] => {
  const months: string[] = [];
  let [year = 0, month = 0] = fromMonth.split("-").map(Number);
  for (let key = fromMonth; key <= toMonth; key = `${year}-${String(month).padStart(2, "0")}`) {
    if (months.length === MAX_PAYMENT_MONTHS) throw new Error("Payment period is too long");
    months.push(key);
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
  }
  return months;
};

/* ---------- บัญชีรับเงิน ---------- */

const cleanText = (value: unknown, maxLength: number) => {
  const text = String(value ?? "").trim();
  if (!text || text.length > maxLength) throw new Error("Invalid bank account");
  return text;
};

export const normalizeBankAccount = (input: BankAccountInput): BankAccountInput => {
  const last4 = String(input.last4 ?? "").trim() || null;
  const order = Number(input.order ?? 0);
  if (!Object.hasOwn(BANK_LABELS, input.bank) || !["PERSONAL", "COMPANY"].includes(input.holder_type)
    || (last4 !== null && !/^\d{4}$/.test(last4)) || !Number.isFinite(order)) throw new Error("Invalid bank account");
  return {
    bank: input.bank,
    name: cleanText(input.name, 80),
    last4,
    holder_name: cleanText(input.holder_name, 120),
    holder_type: input.holder_type,
    is_active: input.is_active !== false,
    order,
  };
};

export const toAccountSnapshot = (account: PaymentAccountSnapshot): PaymentAccountSnapshot => {
  const { bank, name, last4, holder_name, holder_type } = normalizeBankAccount({ ...account, is_active: true, order: 0 });
  return { bank, name, last4, holder_name, holder_type };
};

/* ---------- ข้อมูลที่บันทึกลง order ---------- */

/** ค่าที่ใช้ query ต้องมาจาก payments เสมอ ทุกทางที่เขียนจึงผ่านฟังก์ชันนี้ */
export const derivePaymentFields = (payments: OrderPayment[], rev: number): OrderPaymentFields => ({
  payments,
  payment_months: [...new Set(payments.flatMap(({ received_date: date }) => (date ? [date.slice(0, 7)] : [])))].sort(),
  has_pending_payment: payments.some((payment) => payment.received_date === null),
  payments_rev: rev,
});

const normalizePayment = (input: OrderPaymentInput, previous: OrderPayment | undefined, today: string): OrderPayment => {
  if (!PAYMENT_METHODS.includes(input.method)) throw new Error("Invalid payment method");
  const amount = toSatang(input.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Invalid payment amount");
  const fee = toSatang(input.fee);
  if (!Number.isSafeInteger(fee) || fee < 0 || fee > amount) throw new Error("Invalid payment fee");
  const extraCost = toSatang(input.extra_cost);
  if (!Number.isSafeInteger(extraCost) || extraCost < 0) throw new Error("Invalid extra cost");
  const receivedDate = input.received_date ?? null;
  if (receivedDate !== null && !isPaymentDate(receivedDate, today)) throw new Error("Invalid payment date");
  const accountId = input.account_id || null;
  if (accountId && !input.account) throw new Error("Invalid bank account");
  if (input.method === "CASH" && (accountId || fee || !receivedDate)) throw new Error("Invalid cash payment");
  const months = input.installment_months ?? null;
  if (months !== null && (input.method !== "CREDIT_CARD" || !INSTALLMENT_MONTHS.includes(months))) throw new Error("Invalid installment");

  // ย้ายวันหรือบัญชีแล้วไม่ใช่เงินก้อนเดิมอีกต่อไป และผู้เรียกกำหนดก้อนเองไม่ได้
  const isSameCredit = !input.leaves_deposit && input.method !== "CASH" && receivedDate !== null
    && previous?.received_date === receivedDate && previous.account_id === accountId;
  return {
    id: input.id,
    method: input.method,
    amount: toBaht(amount),
    fee: toBaht(fee),
    account_id: accountId,
    account: accountId ? toAccountSnapshot(input.account!) : null,
    received_date: receivedDate,
    bank_deposit_id: isSameCredit ? previous.bank_deposit_id ?? null : null,
    // เปลี่ยนสลิปได้ทาง savePaymentSlips เท่านั้น
    slip_path: previous?.slip_path ?? null,
    ...(extraCost ? { extra_cost: toBaht(extraCost) } : {}),
    ...(months ? { installment_months: months } : {}),
  };
};

export const buildPaymentFields = (input: {
  payments: OrderPaymentInput[];
  soldPrice: number;
  rev: number;
  previous?: OrderPayment[];
  today?: string;
}): OrderPaymentFields => {
  const { payments, soldPrice, rev, previous = [], today = toDateKey(new Date()) } = input;
  if (payments.length > MAX_PAYMENTS_PER_ORDER) throw new Error("Too many payments");
  if (payments.some(({ id }) => typeof id !== "string" || !id) || new Set(payments.map(({ id }) => id)).size !== payments.length) {
    throw new Error("Invalid payment id");
  }
  const rows = payments.map((payment) => normalizePayment(payment, previous.find(({ id }) => id === payment.id), today));
  if (rows.reduce((sum, row) => sum + toSatang(row.amount), 0) !== toSatang(soldPrice)) throw new Error("Payments do not match sold price");
  return derivePaymentFields(rows, rev);
};

const COMPARED_FIELDS = ["id", "method", "amount", "fee", "extra_cost", "account_id", "received_date", "bank_deposit_id", "slip_path", "installment_months"] as const;
/** เทียบทีละช่อง เพราะ Firestore ไม่รักษาลำดับ key */
export const arePaymentsEqual = (a: OrderPayment[], b: OrderPayment[] = []): boolean =>
  a.length === b.length && a.every((payment, index) => COMPARED_FIELDS.every((field) => (payment[field] ?? null) === (b[index]![field] ?? null)));

/** ค่าธรรมเนียมทั้งหมดของการขาย: ที่ถูกหักก่อนเงินเข้า กับที่ร้านจ่ายเอง */
export const sumPaymentCosts = (payments: OrderPayment[] | undefined): number =>
  toBaht((payments ?? []).reduce((sum, payment) => sum + toSatang(payment.fee) + toSatang(payment.extra_cost), 0));

/** กำไร = ราคาขาย − ราคาทุน − ค่าธรรมเนียม ทุกที่ที่เขียนกำไรต้องใช้ฟังก์ชันนี้ */
export const calcSaleProfit = (soldPrice: unknown, costPrice: unknown, payments: OrderPayment[] | undefined): number =>
  toBaht(toSatang(soldPrice) - toSatang(costPrice) - toSatang(sumPaymentCosts(payments)));

export const listSlipPaths = (payments: OrderPayment[] | undefined): string[] =>
  (payments ?? []).flatMap((payment) => (payment.slip_path ? [payment.slip_path] : []));

/** แบ่งค่าธรรมเนียมทั้งก้อนตามสัดส่วนยอด ผลรวมเท่าเดิมทุกสตางค์และไม่เกินยอดของแต่ละรายการ */
export const splitFee = (totalFee: number, amounts: number[]): number[] => {
  const fee = toSatang(totalFee);
  const weights = amounts.map(toSatang);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!Number.isSafeInteger(fee) || fee < 0 || fee > total) throw new Error("Invalid payment fee");
  if (!fee) return amounts.map(() => 0);
  const shares = weights.map((weight, index) => ({ index, value: Math.floor((fee * weight) / total), rest: (fee * weight) % total }));
  let left = fee - shares.reduce((sum, share) => sum + share.value, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest || a.index - b.index)) {
    if (left <= 0) break;
    share.value += 1;
    left -= 1;
  }
  return shares.map((share) => toBaht(share.value));
};

/** ค่าธรรมเนียมที่ร้านจ่ายเองของหลายรายการรวมกัน แบ่งตามสัดส่วนยอด รายการเดียวใส่เกินยอดได้ */
export const splitExtraCost = (total: number, amounts: number[]): number[] => {
  const cost = toSatang(total);
  if (!Number.isSafeInteger(cost) || cost < 0) throw new Error("Invalid extra cost");
  return amounts.length === 1 ? [toBaht(cost)] : splitFee(total, amounts);
};
export const withExtraCost = ({ extra_cost: _previous, ...payment }: OrderPayment, cost: number): OrderPayment =>
  (cost ? { ...payment, extra_cost: cost } : payment);

/* ---------- รวมยอด ---------- */

export type PaymentOrder = Pick<OrderRecord, "id" | "status" | "payments">;
export type MonthRange = { fromMonth: string; toMonth: string };
export type CreditMember = { orderId: string; payment: OrderPayment };

/** เงินเข้าหนึ่งครั้ง ยอดนับเฉพาะ members ส่วนขายที่ยกเลิกแยกไว้ใน cancelledMembers */
export type BankCredit = {
  key: string;
  bank_deposit_id: string | null;
  account_id: string | null;
  received_date: string;
  gross: number;
  fee: number;
  net: number;
  members: CreditMember[];
  cancelledMembers: CreditMember[];
};

/** payments = จำนวนรายการรับเงิน ไม่ใช่จำนวนครั้งที่เงินเข้า */
export type PaymentFigures = { payments: number; gross: number; fee: number; net: number };

const sumPayments = (payments: OrderPayment[]): PaymentFigures => {
  const gross = payments.reduce((sum, payment) => sum + toSatang(payment.amount), 0);
  const fee = payments.reduce((sum, payment) => sum + toSatang(payment.fee), 0);
  return { payments: payments.length, gross: toBaht(gross), fee: toBaht(fee), net: toBaht(gross - fee) };
};
const toPayments = (members: CreditMember[]) => members.map((member) => member.payment);

/** order หนึ่งรับเงินได้หลายเดือน จึงต้องกรองที่รายการรับเงิน ไม่ใช่ที่ order */
const receivedInRange = (orders: PaymentOrder[], { fromMonth, toMonth }: MonthRange) =>
  orders.flatMap((order) => (order.payments ?? []).flatMap((payment) => {
    const month = payment.received_date?.slice(0, 7);
    return month && month >= fromMonth && month <= toMonth ? [{ orderId: order.id, isCancelled: order.status !== "CONFIRMED", payment }] : [];
  }));

export const listBankCredits = (orders: PaymentOrder[], range: MonthRange): BankCredit[] => {
  const credits = new Map<string, BankCredit>();
  for (const { orderId, isCancelled, payment } of receivedInRange(orders, range)) {
    if (payment.method === "CASH") continue;
    // รวมบัญชีและวันที่ในคีย์ เผื่อรายการในก้อนเดียวกันข้อมูลไม่ตรงกัน จะได้ไม่นับขาด
    const key = payment.bank_deposit_id
      ? `${payment.bank_deposit_id}|${payment.account_id}|${payment.received_date}`
      : `${orderId}:${payment.id}`;
    const credit = credits.get(key) ?? {
      key, bank_deposit_id: payment.bank_deposit_id, account_id: payment.account_id, received_date: payment.received_date!,
      gross: 0, fee: 0, net: 0, members: [], cancelledMembers: [],
    };
    (isCancelled ? credit.cancelledMembers : credit.members).push({ orderId, payment });
    credits.set(key, credit);
  }
  return [...credits.values()]
    .map((credit) => {
      const { gross, fee, net } = sumPayments(toPayments(credit.members));
      return { ...credit, gross, fee, net };
    })
    .sort((a, b) => b.received_date.localeCompare(a.received_date) || a.key.localeCompare(b.key));
};

export type AccountSummary = PaymentFigures & { account_id: string | null; account: PaymentAccountSnapshot | null; credits: number };

const findAccount = (accounts: BankAccountRecord[], id: string | null, fallback: PaymentAccountSnapshot | null) =>
  accounts.find((account) => account.id === id) ?? fallback;

/** ยอดเข้าบัญชีตามที่เห็นใน statement: ยอดสุทธิ และเงินก้อนเดียวนับ 1 ครั้ง */
export const summarizeAccounts = (orders: PaymentOrder[], range: MonthRange, accounts: BankAccountRecord[] = []) => {
  const credits = listBankCredits(orders, range);
  const groups = new Map<string | null, BankCredit[]>();
  for (const credit of credits) {
    if (credit.members.length) groups.set(credit.account_id, [...(groups.get(credit.account_id) ?? []), credit]);
  }
  const rows = [...groups].map(([accountId, items]): AccountSummary => ({
    account_id: accountId,
    account: findAccount(accounts, accountId, items[0]!.members[0]!.payment.account),
    // หักค่าธรรมเนียมจนเหลือ 0 คือไม่มีเงินเข้าบัญชี
    credits: items.filter((credit) => credit.net > 0).length,
    ...sumPayments(items.flatMap((credit) => toPayments(credit.members))),
  }));
  const cash = receivedInRange(orders, range).filter(({ payment }) => payment.method === "CASH");
  return {
    accounts: rows.filter((row) => row.account_id !== null).sort((a, b) => b.net - a.net),
    unassigned: rows.find((row) => row.account_id === null) ?? null,
    cash: sumPayments(toPayments(cash.filter((item) => !item.isCancelled))),
    /** รับเงินแล้วแต่ยกเลิกการขาย ไม่รวมในยอดข้างบน */
    cancelled: {
      bank: sumPayments(credits.flatMap((credit) => toPayments(credit.cancelledMembers))),
      cash: sumPayments(toPayments(cash.filter((item) => item.isCancelled))),
    },
  };
};

export const checkReportingLimits = (count: number, amount: number) => {
  const reachesCountAlone = count >= REPORTING_COUNT_ALONE;
  const reachesCountAndAmount = count >= REPORTING_COUNT_WITH_AMOUNT && toSatang(amount) >= toSatang(REPORTING_AMOUNT_WITH_COUNT);
  return { reachesCountAlone, reachesCountAndAmount, isReached: reachesCountAlone || reachesCountAndAmount };
};

export const getReportingLevel = (count: number, amount: number): ReportingLevel => {
  if (!count) return "empty";
  if (checkReportingLimits(count, amount).isReached) return "reached";
  const isNear = count >= REPORTING_COUNT_ALONE * REPORTING_NEAR_RATIO
    || (count >= REPORTING_COUNT_WITH_AMOUNT * REPORTING_NEAR_RATIO && amount >= REPORTING_AMOUNT_WITH_COUNT * REPORTING_NEAR_RATIO);
  return isNear ? "near" : "below";
};

/** บอกว่าเหลืออีกเท่าไรจึงถึงเกณฑ์ มีสองทาง: จำนวนครั้งกับยอดพร้อมกัน หรือจำนวนครั้งอย่างเดียว */
export const describeReporting = (count: number, amount: number): string => {
  if (!count) return "";
  const { reachesCountAlone, reachesCountAndAmount } = checkReportingLimits(count, amount);
  const [alone, withAmount, target] = [REPORTING_COUNT_ALONE, REPORTING_COUNT_WITH_AMOUNT, REPORTING_AMOUNT_WITH_COUNT].map(formatCount);
  if (reachesCountAlone) return `ครบ ${alone} ครั้งแล้ว ถึงเกณฑ์จากจำนวนครั้งอย่างเดียว`;
  if (reachesCountAndAmount) return `ครบทั้ง ${withAmount} ครั้งและ ${target} บาทแล้ว`;

  const countLeft = REPORTING_COUNT_WITH_AMOUNT - count;
  // ปัดขึ้น ไม่อย่างนั้นขาดไม่ถึงบาทจะขึ้นว่าเหลือ 0 บาท
  const amountLeft = Math.ceil((toSatang(REPORTING_AMOUNT_WITH_COUNT) - toSatang(amount)) / 100);
  const text = countLeft <= 0 ? `ครบ ${withAmount} ครั้งแล้ว เหลืออีก ${formatCount(amountLeft)} บาทถึงเกณฑ์`
    : amountLeft <= 0 ? `ครบ ${target} บาทแล้ว เหลืออีก ${formatCount(countLeft)} ครั้งถึงเกณฑ์`
      : `เหลืออีก ${formatCount(countLeft)} ครั้งและ ${formatCount(amountLeft)} บาทถึงเกณฑ์`;
  return count >= REPORTING_COUNT_ALONE * REPORTING_NEAR_RATIO
    ? `${text} หรืออีก ${formatCount(REPORTING_COUNT_ALONE - count)} ครั้งครบ ${alone} ครั้ง` : text;
};

const cleanHolder = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ");

/** บัญชีที่คีย์เดียวกันนับรวมกันในสรุปรายปี ธนาคารอื่น ๆ ไม่รู้ว่าเป็นที่เดียวกันหรือไม่ จึงแยกทุกบัญชี */
export const getReportingKey = (account: PaymentAccountSnapshot, accountId: string) =>
  `${account.bank === "OTHER" ? `OTHER:${accountId}` : account.bank}|${account.holder_type}|${cleanHolder(account.holder_name).toLowerCase()}`;

/**
 * เทียบเกณฑ์รายงานของธนาคาร รายปี ต่อธนาคารและเจ้าของบัญชี
 * กฎกระทรวง 355 ข้อ 4(2): เงินที่รับผ่านเครื่องรับบัตรนับทุกครั้งตามยอดที่รูด ไม่ใช่ตามยอดที่โอนรวมเข้าบัญชี
 */
export const summarizeReporting = (orders: PaymentOrder[], year: number, accounts: BankAccountRecord[] = []) => {
  const range = { fromMonth: `${year}-01`, toMonth: `${year}-12` };
  const groups = new Map<string, { account: PaymentAccountSnapshot; accountIds: Set<string>; count: number; satang: number }>();
  for (const credit of listBankCredits(orders, range)) {
    const account = findAccount(accounts, credit.account_id, credit.members[0]?.payment.account ?? null);
    if (!credit.account_id || !account || !credit.members.length) continue;
    const key = getReportingKey(account, credit.account_id);
    const group = groups.get(key) ?? { account, accountIds: new Set<string>(), count: 0, satang: 0 };
    const payments = toPayments(credit.members);
    const cards = payments.filter((payment) => payment.method === "CREDIT_CARD");
    const otherNet = toSatang(sumPayments(payments.filter((payment) => payment.method !== "CREDIT_CARD")).net);
    group.accountIds.add(credit.account_id);
    group.count += cards.length + (otherNet > 0 ? 1 : 0);
    group.satang += toSatang(sumPayments(cards).gross) + otherNet;
    groups.set(key, group);
  }
  const { unassigned, cancelled } = summarizeAccounts(orders, range, accounts);
  return {
    groups: [...groups].map(([key, { account, accountIds, count, satang }]) => ({
      key,
      bank: account.bank,
      holder_type: account.holder_type,
      holder_name: cleanHolder(account.holder_name),
      account_ids: [...accountIds],
      count,
      amount: toBaht(satang),
      ...checkReportingLimits(count, toBaht(satang)),
    })).sort((a, b) => b.count - a.count || b.amount - a.amount),
    /** ไม่ได้นับในเกณฑ์ ต้องบอกบนหน้าจอ */
    unassigned,
    cancelled: cancelled.bank,
  };
};

export const summarizePending = (orders: PaymentOrder[]) => {
  const items = orders.filter((order) => order.status === "CONFIRMED").flatMap((order) =>
    (order.payments ?? []).filter((payment) => payment.received_date === null).map((payment) => ({ orderId: order.id, payment })));
  return { items, ...sumPayments(toPayments(items)) };
};
