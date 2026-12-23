export type ProductDisplayStatus = "ACTIVE" | "RESERVED" | "SOLD" | "DELETED";

/** ป้ายและสีสถานะสินค้าชุดเดียวที่ใช้ทั้งหน้ารายการและหน้าแก้ไข */
export const PRODUCT_STATUS_META: Record<ProductDisplayStatus, { label: string; badgeClass: string; rank: number }> = {
  ACTIVE: { label: "พร้อมขาย", badgeClass: "rbc-badge--green", rank: 0 },
  RESERVED: { label: "จอง", badgeClass: "rbc-badge--blue", rank: 1 },
  SOLD: { label: "ขายแล้ว", badgeClass: "rbc-badge--orange", rank: 2 },
  DELETED: { label: "ลบแล้ว", badgeClass: "rbc-badge--gray", rank: 3 },
};
