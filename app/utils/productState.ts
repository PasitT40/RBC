import type { ProductRecord } from "../composables/firestore/types";
import type { ProductDisplayStatus } from "./productStatus";
import { toLocalDate } from "./salesPeriod";

const DAY_MS = 24 * 60 * 60 * 1000;
export const LONG_STOCK_DAYS = 90;

/** หน้าภาพรวมและหน้าสินค้าต้องนับเหมือนกัน จึงใช้ฟังก์ชันชุดนี้ร่วมกัน */
export const getDisplayStatus = (item: Partial<ProductRecord>): ProductDisplayStatus =>
  item.is_deleted ? "DELETED" : (item.status ?? "ACTIVE");

export const isInStock = (item: Partial<ProductRecord>) => {
  const status = getDisplayStatus(item);
  return status === "ACTIVE" || status === "RESERVED";
};

/** จำนวนวันที่ค้างสต็อก นับจากวันที่สร้าง เฉพาะสินค้าที่ยังไม่ขายและไม่ถูกลบ */
export const getStockAgeDays = (item: Partial<ProductRecord>, now = Date.now()): number | null => {
  if (!isInStock(item)) return null;
  const createdAt = toLocalDate(item.created_at);
  return createdAt ? Math.max(0, Math.floor((now - createdAt.getTime()) / DAY_MS)) : null;
};

export const isStockOlderThan = (item: Partial<ProductRecord>, days: number, now = Date.now()) => {
  const age = getStockAgeDays(item, now);
  return age !== null && age > days;
};

export const isHiddenInStock = (item: Partial<ProductRecord>) => isInStock(item) && item.show !== true;
