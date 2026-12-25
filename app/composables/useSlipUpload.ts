import type { OrderPaymentFields, SavePaymentSlipsInput } from "./firestore/types";
import { areSlipsSaved } from "~/utils/paymentForm";

const UPLOAD_TIMEOUT_MS = 45_000;

export type SlipUploadItem = { paymentId: string; url: string; text: string };
type SlipJob = SavePaymentSlipsInput & {
  items: SlipUploadItem[];
  /** เรียกทุกครั้งที่บันทึกสำเร็จ แม้จะเสร็จหลังผู้ใช้ปิดกล่องไปแล้ว */
  onSaved: (fields: OrderPaymentFields) => void;
  /** ปิดกล่องได้แล้ว false = ไว้แนบทีหลัง */
  onDone: (isSaved: boolean) => void;
};

/**
 * อัปโหลดสลิปหลังบันทึกการขายแล้ว จึงลองใหม่ได้โดยไม่บันทึกการขายซ้ำ
 * ครั้งที่หมดเวลาอาจสำเร็จทีหลัง payments_rev ทำให้บันทึกได้แค่ครั้งเดียว และครั้งไหนสำเร็จก็นับว่าสำเร็จ
 */
export function useSlipUpload() {
  const { getOrder, savePaymentSlips } = useOrdersFirestore();
  const toast = useAppToast();

  const status = ref<"idle" | "uploading" | "failed">("idle");
  const items = shallowRef<SlipUploadItem[]>([]);
  /** ว่าง = น่าจะเป็นที่อินเทอร์เน็ต */
  const reason = ref("");
  let job: SlipJob | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** ออกจากหน้าไปแล้ว ไม่มีกล่องให้กดลองใหม่ */
  let isGone = false;

  const fail = (error?: unknown) => {
    clearTimeout(timer);
    const isConnection = !error || /retry-limit-exceeded|unavailable/.test(String((error as { code?: unknown }).code ?? ""));
    reason.value = isConnection ? "" : toast.resolveErrorMessage(error);
    status.value = "failed";
    if (isGone) later();
  };

  /** ครั้งก่อนอาจบันทึกไปแล้วแต่คำตอบหาย เลขรอบเปลี่ยนเพราะเราเอง ไม่ใช่เครื่องอื่น */
  const save = async ({ orderId, expectedRev, slips }: SlipJob): Promise<OrderPaymentFields> => {
    try {
      return await savePaymentSlips({ orderId, expectedRev, slips });
    } catch (error) {
      if ((error as Error)?.message !== "Payments have changed") throw error;
      const { payments = [], payment_months = [], has_pending_payment = false, payments_rev = 0 } = await getOrder(orderId);
      if (!areSlipsSaved({ payments, payments_rev }, expectedRev, slips)) throw error;
      return { payments, payment_months, has_pending_payment, payments_rev };
    }
  };

  let finished: SlipJob | null = null;
  const run = () => {
    const current = job;
    if (!current) return;
    const id = ++attempt;
    status.value = "uploading";
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (job === current && id === attempt) fail();
    }, UPLOAD_TIMEOUT_MS);

    save(current).then((fields) => {
      // สองครั้งที่ลองอาจได้คำตอบว่าสำเร็จทั้งคู่
      if (finished === current) return;
      finished = current;
      current.onSaved(fields);
      if (job !== current) {
        toast.success("สลิปที่ค้างไว้อัปโหลดเสร็จแล้ว");
        return;
      }
      clearTimeout(timer);
      job = null;
      status.value = "idle";
      current.onDone(true);
    }, (error) => {
      console.error("อัปโหลดสลิปไม่สำเร็จ", error);
      if (job === current && id === attempt) fail(error);
    });
  };

  const start = (next: SlipJob) => {
    job = { ...next, slips: next.slips.map((slip) => (slip.file ? { ...slip, uploadKey: crypto.randomUUID() } : slip)) };
    items.value = next.items;
    run();
  };

  const later = () => {
    const current = job;
    clearTimeout(timer);
    job = null;
    status.value = "idle";
    current?.onDone(false);
  };

  // กดย้อนกลับระหว่างอัปโหลด งานยังเดินต่อ ถ้าไม่สำเร็จต้องยังบอกว่าไม่มีสลิป
  onBeforeUnmount(() => {
    isGone = true;
    if (status.value === "failed") later();
  });

  return { status, items, reason, start, retry: run, later };
}
export type SlipUpload = ReturnType<typeof useSlipUpload>;
