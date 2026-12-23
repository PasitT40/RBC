// ข้อความ error ภาษาอังกฤษจาก composables / Firebase -> ภาษาไทยที่บอกว่าต้องทำอะไรต่อ
const KNOWN_ERRORS: Record<string, string> = {
  "Product not found": "ไม่พบสินค้านี้ อาจถูกลบไปแล้ว ลองรีเฟรชหน้ารายการสินค้า",
  "Product id is required": "ไม่พบรหัสสินค้า ลองเปิดหน้าแก้ไขใหม่อีกครั้ง",
  "Product slug is required": "สร้างลิงก์สินค้าไม่ได้ ชื่อสินค้าต้องมีตัวอักษรภาษาอังกฤษหรือตัวเลข",
  "Product slug already exists": "มีสินค้าอื่นใช้ลิงก์นี้อยู่แล้ว กรุณาเปลี่ยนชื่อสินค้า",
  "Product category-brand mapping is required": "กรุณาเลือกประเภทสินค้าและแบรนด์ให้ครบ",
  "Product category-brand mapping not found": "แบรนด์นี้ไม่ได้อยู่ในหมวดหมู่ที่เลือก กรุณาเลือกแบรนด์ใหม่",
  "Product category-brand mapping is inactive": "แบรนด์นี้ถูกปิดใช้งานในหมวดหมู่ที่เลือก กรุณาเปิดใช้งานที่หน้าหมวดหมู่ก่อน",
  "Product is not sellable": "สินค้านี้ยังขายไม่ได้ในตอนนี้",
  "Product already sold": "สินค้านี้ถูกบันทึกขายไปแล้ว",
  "Cannot sell deleted product": "สินค้านี้ถูกลบแล้ว จึงบันทึกการขายไม่ได้",
  "Cannot reserve deleted product": "สินค้านี้ถูกลบแล้ว จึงตั้งเป็นจองไม่ได้",
  "Cannot reserve sold product": "สินค้านี้ขายแล้ว จึงตั้งเป็นจองไม่ได้",
  "Only active products can be reserved": "ตั้งเป็นจองได้เฉพาะสินค้าที่พร้อมขาย",
  "Cannot activate deleted product": "สินค้านี้ถูกลบแล้ว จึงตั้งเป็นพร้อมขายไม่ได้",
  "Cannot set active for sold product": "สินค้านี้ขายแล้ว หากต้องการนำกลับมาขายให้ยกเลิกการขายก่อน",
  "Only reserved products can be set active": "ตั้งเป็นพร้อมขายได้เฉพาะสินค้าที่จองอยู่",
  "Only active products can be deleted": "ลบได้เฉพาะสินค้าที่พร้อมขาย",
  "Order not found": "ไม่พบรายการขายนี้",
  "Order id already exists with non-confirmed state": "รายการขายนี้เคยถูกยกเลิกไปแล้ว กรุณาบันทึกการขายใหม่",
  "Invalid sold date": "วันที่ขายไม่ถูกต้อง",
  "Category not found": "ไม่พบหมวดหมู่นี้ อาจถูกลบไปแล้ว",
  "Category is required": "กรุณาเลือกหมวดหมู่",
  "Category image upload failed": "รูปหมวดหมู่อัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "Subcategory not found": "ไม่พบแบรนด์นี้ อาจถูกลบไปแล้ว",
  "Subcategory name is required": "กรุณากรอกชื่อแบรนด์",
  "Brand image upload failed": "รูปแบรนด์อัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "Duplicate brand name in the selected category": "มีแบรนด์ชื่อนี้ในหมวดหมู่ที่เลือกแล้ว",
  "fromMonth must be <= toMonth": "เดือนเริ่มต้นต้องไม่อยู่หลังเดือนสิ้นสุด",
};

const KNOWN_PATTERNS: Array<[RegExp, string]> = [
  [/must be in YYYY-MM format$/, "รูปแบบเดือนไม่ถูกต้อง"],
  [/^Unsupported product status/, "สถานะสินค้านี้ใช้กับการทำรายการนี้ไม่ได้"],
  [/Missing or insufficient permissions/i, "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ ลองออกจากระบบแล้วเข้าใหม่"],
  [/client is offline|network-request-failed|Failed to fetch/i, "เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบสัญญาณแล้วลองใหม่"],
];

const toThaiMessage = (message: string) =>
  KNOWN_ERRORS[message] ?? KNOWN_PATTERNS.find(([pattern]) => pattern.test(message))?.[1] ?? message;

// iziToast แสดงข้อความเป็น HTML ชื่อที่ผู้ใช้พิมพ์จึงต้อง escape เหลือไว้เฉพาะ <br> ที่ระบบใช้ขึ้นบรรทัดใหม่
const HTML_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const toSafeHtml = (message: string) =>
  message.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char).replaceAll("&lt;br&gt;", "<br>");

export function useAppToast() {
  const toast = useToast();
  const position = "topRight" as const;

  const resolveErrorMessage = (input: unknown, fallback = "เกิดข้อผิดพลาด") => {
    if (input instanceof Error && input.message.trim()) return toThaiMessage(input.message.trim());
    if (typeof input === "string" && input.trim()) return toThaiMessage(input.trim());
    return fallback;
  };

  const success = (message: string) => {
    toast.success({
      title: "สำเร็จ",
      message: toSafeHtml(message),
      position,
    });
  };

  const error = (input: unknown, fallback?: string) => {
    toast.error({
      title: "เกิดข้อผิดพลาด",
      message: toSafeHtml(resolveErrorMessage(input, fallback)),
      position,
    });
  };

  return {
    success,
    error,
    resolveErrorMessage,
  };
}
