/** ร่างของหน้าเพิ่มสินค้า เก็บเฉพาะข้อความในเครื่องนี้ ไม่เก็บไฟล์รูป */
export const DRAFT_PREFIX = "rbc-product-draft:";
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const DRAFT_FIELDS = [
  "name", "category_id", "brand_id", "condition", "shutter", "cost_price", "sell_price",
  "defect_detail", "free_gift_detail", "tiktok_url", "seo_title", "seo_description", "seo_image",
  // ต้องจำด้วย ไม่อย่างนั้นสินค้าที่ตั้งใจซ่อนไว้จะกลับมาเปิดแสดงบนหน้าเว็บ
  "show",
] as const;

export type ProductDraft = { saved_at: number; values: Partial<Record<(typeof DRAFT_FIELDS)[number], string | number | boolean>> };
type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** dev กับ prod อาจเปิดจากที่อยู่เดียวกัน จึงต้องแยกตามฐานข้อมูลด้วย */
export const draftKey = (databaseId: string, uid: string) => `${DRAFT_PREFIX}${databaseId || "default"}:${uid}`;

export const pickDraftValues = (source: Record<string, unknown>): ProductDraft["values"] => {
  const values: ProductDraft["values"] = {};
  for (const field of DRAFT_FIELDS) {
    const value = source[field];
    if (typeof value === "string" ? value.trim() : typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
      values[field] = value as string | number | boolean;
    }
  }
  return values;
};

export const parseDraft = (raw: string | null, now = Date.now()): ProductDraft | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const savedAt = Number(parsed?.saved_at);
    if (!savedAt || now - savedAt > DRAFT_MAX_AGE_MS || savedAt > now + 60_000) return null;
    const values = pickDraftValues(parsed.values ?? {});
    return Object.keys(values).length ? { saved_at: savedAt, values } : null;
  } catch {
    return null;
  }
};

export const removeAllDrafts = (storage: DraftStorage) => {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
  for (const key of keys) if (key?.startsWith(DRAFT_PREFIX)) storage.removeItem(key);
};
