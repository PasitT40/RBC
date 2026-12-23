/** ช่องตัวเลขคืนค่าเป็นข้อความหลังผู้ใช้พิมพ์ ช่องว่างต้องนับเป็น "ยังไม่กรอก" ไม่ใช่ 0 */
export const parsePriceInput = (value: unknown): number | undefined => {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

/** ภาพถ่ายของค่าในฟอร์มไว้เทียบว่ามีการแก้หรือไม่ (100 กับ "100" และ null กับ "" ถือว่าเท่ากัน) */
export const snapshotForm = (value: unknown): string =>
  JSON.stringify(value, (_key, entry) => {
    if (entry instanceof File) return `file:${entry.name}:${entry.size}:${entry.lastModified}`;
    if (entry === null || entry === undefined) return "";
    if (typeof entry === "number") return String(entry);
    return entry;
  });
