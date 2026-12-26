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
  "Product is not reserved": "สินค้านี้ไม่ได้อยู่ในสถานะจองแล้ว ลองรีเฟรชหน้ารายการสินค้า",
  "Reservation has changed": "การจองนี้ถูกแก้จากที่อื่นแล้ว รีเฟรชหน้าแล้วลองใหม่",
  "Reservation detail is too long": "ข้อมูลผู้จองยาวเกินไป",
  "Invalid deposit amount": "มัดจำต้องเป็นตัวเลข 0 หรือมากกว่า",
  "Invalid due date": "วันครบกำหนดไม่ถูกต้อง",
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
  "Order is not confirmed": "การขายนี้ถูกยกเลิกไปแล้ว รีเฟรชหน้าแล้วลองใหม่",
  "Payments have changed": "ข้อมูลรับเงินถูกแก้จากที่อื่นแล้ว รีเฟรชหน้าแล้วลองใหม่",
  "Payment is already received": "มีรายการที่บันทึกว่ารับเงินแล้ว รีเฟรชหน้าแล้วเลือกใหม่",
  "Payments do not match sold price": "ยอดรับเงินรวมต้องเท่ากับราคาขาย",
  "Too many payments": "แบ่งจ่ายได้ไม่เกิน 10 ก้อนต่อหนึ่งการขาย",
  "Invalid payment id": "ข้อมูลรับเงินไม่ถูกต้อง ปิดกล่องแล้วเปิดใหม่อีกครั้ง",
  "Invalid payment method": "กรุณาเลือกวิธีรับเงิน",
  "Invalid installment": "จำนวนเดือนที่ผ่อนไม่ถูกต้อง เลือก 3, 6 หรือ 10 เดือน และใช้กับบัตรเครดิตเท่านั้น",
  "Invalid payment amount": "จำนวนเงินต้องมากกว่า 0",
  "Invalid extra cost": "ค่าธรรมเนียมที่ร้านจ่ายต้องเป็นตัวเลข 0 ขึ้นไป",
  "Invalid payment fee": "ค่าธรรมเนียมที่ถูกหักต้องไม่ติดลบและไม่เกินยอดรับเงิน",
  "Invalid payment date": "วันที่เงินเข้าไม่ถูกต้อง และต้องไม่เกินวันนี้",
  "Invalid cash payment": "เงินสดต้องมีวันที่รับเงิน และไม่ต้องเลือกบัญชีหรือใส่ค่าธรรมเนียมที่ถูกหัก",
  "Invalid bank account": "ข้อมูลบัญชีรับเงินไม่ครบหรือไม่ถูกต้อง",
  "Bank account not found": "ไม่พบบัญชีรับเงินนี้ รีเฟรชหน้าแล้วลองใหม่",
  "Bank account already saved": "บัญชีนี้บันทึกไว้แล้วตั้งแต่ครั้งแรก เปลี่ยนธนาคารหรือประเภทบัญชีไม่ได้ ปิดกล่องนี้แล้วตรวจที่รายการบัญชี",
  "Invalid deposit selection": "กรุณาเลือกรายการที่เงินเข้าอย่างน้อย 1 รายการ",
  "Too many orders in one deposit": "ยืนยันเงินเข้าได้ครั้งละไม่เกิน 50 การขาย",
  "Slip image cannot be read": "เปิดรูปสลิปนี้ไม่ได้ ใช้ไฟล์ JPG, PNG หรือ WebP",
  "Slip image is too large": "รูปสลิปใหญ่เกิน 5 MB",
  "Slip not found": "ไม่พบรูปสลิปนี้",
  "Payment period is too long": "เลือกช่วงเวลาได้ไม่เกิน 12 เดือน",
  "fromMonth must be <= toMonth": "เดือนเริ่มต้นต้องไม่อยู่หลังเดือนสิ้นสุด",
};

const KNOWN_PATTERNS: Array<[RegExp, string]> = [
  [/must be in YYYY-MM format$/, "รูปแบบเดือนไม่ถูกต้อง"],
  [/^Unsupported product status/, "สถานะสินค้านี้ใช้กับการทำรายการนี้ไม่ได้"],
  [/^storage\/object-not-found$/, "ไม่พบรูปสลิปนี้"],
  [/^storage\/(unauthorized|unauthenticated)$/, "บัญชีนี้ไม่มีสิทธิ์เปิดหรือแก้ไฟล์นี้ ลองออกจากระบบแล้วเข้าใหม่"],
  [/^storage\/retry-limit-exceeded$/, "เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบสัญญาณแล้วลองใหม่"],
  [/Missing or insufficient permissions/i, "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ ลองออกจากระบบแล้วเข้าใหม่"],
  [/client is offline|network-request-failed|Failed to fetch|^(firestore\/)?unavailable$/i, "เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบสัญญาณแล้วลองใหม่"],
];

/** ข้อความที่ไม่รู้จักยังต้องอ่านออก และมีรายละเอียดสั้น ๆ ไว้แจ้งผู้ดูแลระบบ */
const toThaiMessage = (message: string, code = "") => {
  const known = KNOWN_ERRORS[message] ?? KNOWN_PATTERNS.find(([pattern]) => pattern.test(message) || pattern.test(code))?.[1];
  if (known) return known;
  return /[ก-๙]/.test(message) ? message : `ลองใหม่อีกครั้ง ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ (${code || message.slice(0, 80)})`;
};

// iziToast แสดงข้อความเป็น HTML ชื่อที่ผู้ใช้พิมพ์จึงต้อง escape เหลือไว้เฉพาะ <br> ที่ระบบใช้ขึ้นบรรทัดใหม่
const HTML_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const toSafeHtml = (message: string) =>
  message.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char).replaceAll("&lt;br&gt;", "<br>");

type ToastAction = { label: string; run: () => void };

export function useAppToast() {
  const toast = useToast();

  const resolveErrorMessage = (input: unknown, fallback = "เกิดข้อผิดพลาด") => {
    if (input instanceof Error && input.message.trim()) return toThaiMessage(input.message.trim(), String((input as { code?: unknown }).code ?? ""));
    if (typeof input === "string" && input.trim()) return toThaiMessage(input.trim());
    return fallback;
  };

  // มือถือมีแถบบันทึกอยู่ล่างจอ และกล่องมีปุ่มอยู่ด้านล่าง ข้อความจึงขึ้นด้านบนแทนเพื่อไม่ให้บังปุ่ม
  const isTop = () => window.matchMedia("(max-width: 720px)").matches || Boolean(document.querySelector(".v-overlay--active .rbc-dialog"));

  /** คืนฟังก์ชันสำหรับซ่อนข้อความนี้ก่อนหมดเวลา */
  const show = (kind: "success" | "error" | "warning", message: string, icon: string, action?: ToastAction) => {
    let element: HTMLDivElement | null = null;
    let isHidden = false;
    // รอให้กล่องที่เพิ่งสั่งปิดปิดก่อน จึงจะรู้ว่ายังมีกล่องเปิดอยู่หรือไม่
    void nextTick(() => {
      if (isHidden) return;
      toast[kind]({
        onOpening: (_settings: unknown, opened: HTMLDivElement) => { element = opened; },
        title: "",
        message: toSafeHtml(message),
        icon: `mdi ${icon}`,
        position: isTop() ? "topCenter" : "bottomCenter",
        // ข้อความที่ต้องอ่านหรือกดต่อต้องค้างนานกว่าข้อความสำเร็จ
        timeout: action ? 12000 : kind === "success" ? 3500 : 7000,
        ...(action
          ? {
              buttons: [[
                `<button type="button">${toSafeHtml(action.label)}</button>`,
                (instance: any, element: any) => {
                  instance.hide({}, element);
                  action.run();
                },
                false,
              ]],
            }
          : {}),
      } as any);
    });
    return () => {
      isHidden = true;
      if (element?.isConnected && !element.classList.contains("iziToast-closing")) toast.hide({}, element);
    };
  };

  const success = (message: string, action?: ToastAction) => show("success", message, "mdi-check", action);
  const warning = (message: string, action?: ToastAction) => show("warning", message, "mdi-alert-outline", action);

  /** ถ้าส่ง fallback มาด้วย จะขึ้นต้นด้วยสิ่งที่ทำไม่สำเร็จ แล้วตามด้วยสาเหตุ */
  const error = (input: unknown, fallback?: string) => {
    const reason = resolveErrorMessage(input, fallback);
    return show("error", fallback && reason !== fallback ? `${fallback}: ${reason}` : reason, "mdi-alert-circle-outline");
  };

  return { success, warning, error, resolveErrorMessage };
}
