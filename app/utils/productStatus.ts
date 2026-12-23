export type ProductDisplayStatus = "ACTIVE" | "RESERVED" | "SOLD" | "DELETED";

/** ป้ายสถานะสินค้าชุดเดียวที่ใช้ทุกหน้า แต่ละป้ายมีรูปทรงต่างกัน ไม่ได้บอกด้วยสีอย่างเดียว */
export const PRODUCT_STATUS_META: Record<ProductDisplayStatus, { label: string; badgeClass: string; rank: number }> = {
  ACTIVE: { label: "พร้อมขาย", badgeClass: "rbc-badge--ok", rank: 0 },
  RESERVED: { label: "จอง", badgeClass: "rbc-badge--hold", rank: 1 },
  SOLD: { label: "ขายแล้ว", badgeClass: "rbc-badge--sold", rank: 2 },
  DELETED: { label: "ลบแล้ว", badgeClass: "rbc-badge--del", rank: 3 },
};
