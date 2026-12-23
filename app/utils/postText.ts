import type { ProductRecord } from "../composables/firestore/types";

type PostProduct = Pick<ProductRecord, "name" | "slug" | "sell_price" | "condition" | "shutter" | "defect_detail" | "free_gift_detail" | "show" | "is_deleted">;

const text = (value: unknown) => String(value ?? "").trim();

export const buildProductUrl = (product: Partial<PostProduct>, storefrontUrl: string): string => {
  const base = text(storefrontUrl).replace(/\/+$/, "");
  const slug = text(product.slug);
  // ลิงก์ของสินค้าที่ซ่อนอยู่เปิดไม่ได้ จึงไม่ใส่
  if (!/^https?:\/\//.test(base) || !slug || product.show !== true || product.is_deleted) return "";
  return `${base}/products/${encodeURIComponent(slug)}`;
};

/**
 * ข้อความนี้ออกไปถึงลูกค้า จึงเลือกทีละ field ที่เปิดเผยได้เท่านั้น
 * ห้ามเพิ่มราคาทุน กำไร หรือข้อมูลผู้จอง
 */
export const buildPostText = (product: Partial<PostProduct>, storefrontUrl = ""): string => {
  const price = Number(product.sell_price);
  const condition = text(product.condition);
  const shutterText = text(product.shutter);
  const shutter = /^\d+$/.test(shutterText) ? Number(shutterText).toLocaleString("en-US") : shutterText;
  const url = buildProductUrl(product, storefrontUrl);

  const defect = text(product.defect_detail);
  const gift = text(product.free_gift_detail);

  const lines = (values: string[]) => values.filter(Boolean).join("\n");
  return [
    lines([text(product.name), Number.isFinite(price) && price > 0 ? `ราคา ${price.toLocaleString("en-US")} บาท` : ""]),
    lines([
      condition && Number.isFinite(Number(condition)) ? `สภาพ ${Number(condition)}/5` : "",
      shutter ? `ชัตเตอร์ ${shutter} ครั้ง` : "",
      defect ? `ตำหนิ: ${defect}` : "",
      gift ? `ของแถม: ${gift}` : "",
    ]),
    url ? `ดูรูปและรายละเอียด: ${url}` : "",
  ].filter(Boolean).join("\n\n");
};
