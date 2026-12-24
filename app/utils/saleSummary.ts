import type { OrderPayment } from "../composables/firestore/types";
import { formatDateShort, formatMoney } from "./format";
import { toSatang } from "./payments";

type SummaryPayment = Pick<OrderPayment, "method" | "amount" | "received_date">;
export type SaleSummarySource = { name: unknown; sku: unknown; price: unknown; soldAt: unknown; payments: readonly SummaryPayment[] | undefined };

const oneLine = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

/**
 * ข้อความนี้ออกไปถึงลูกค้า จึงเลือกทีละ field ที่เปิดเผยได้เท่านั้น
 * ห้ามเพิ่มราคาทุน กำไร ค่าธรรมเนียม บัญชี สลิป หรือข้อมูลผู้จอง และห้ามเรียกว่าใบเสร็จ
 * ว่าง = ไม่มีอะไรให้คัดลอก (ขาย 0 บาท)
 */
export const buildSaleSummary = ({ name, sku, price, soldAt, payments }: SaleSummarySource): string => {
  if (!(toSatang(price) > 0)) return "";
  const sum = (isIncluded: (payment: SummaryPayment) => boolean) =>
    (payments ?? []).filter(isIncluded).reduce((total, payment) => total + toSatang(payment.amount), 0) / 100;
  // รูดบัตรแล้วลูกค้าจ่ายครบ แม้ธนาคารยังไม่โอนเข้าร้าน
  const isPaid = (payment: SummaryPayment) => payment.received_date !== null || payment.method === "CREDIT_CARD";
  const paid = sum(isPaid);
  const onDelivery = sum((payment) => !isPaid(payment) && payment.method === "COD");
  const left = sum((payment) => !isPaid(payment) && payment.method !== "COD");
  return [
    "สรุปการซื้อ RB Camera",
    `สินค้า: ${oneLine(name)}`,
    oneLine(sku) ? `รหัส: ${oneLine(sku)}` : "",
    `ราคา: ${formatMoney(price)} บาท`,
    `วันที่ขาย: ${formatDateShort(soldAt)}`,
    paid ? `ชำระแล้ว: ${formatMoney(paid)} บาท${onDelivery || left ? "" : " (ครบแล้ว)"}` : "",
    onDelivery ? `เก็บปลายทาง: ${formatMoney(onDelivery)} บาท` : "",
    left ? `ยอดที่เหลือ: ${formatMoney(left)} บาท` : "",
    "ขอบคุณที่อุดหนุน RB Camera",
  ].filter(Boolean).join("\n");
};
