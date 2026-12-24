import type { OrderPaymentFields, SavePaymentSlipsInput } from "./firestore/types";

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
  const { savePaymentSlips } = useOrdersFirestore();
  const toast = useAppToast();

  const status = ref<"idle" | "uploading" | "failed">("idle");
  const items = shallowRef<SlipUploadItem[]>([]);
  /** ว่าง = น่าจะเป็นที่อินเทอร์เน็ต */
  const reason = ref("");
  let job: SlipJob | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const fail = (error?: unknown) => {
    clearTimeout(timer);
    const isConnection = !error || /retry-limit-exceeded|unavailable/.test(String((error as { code?: unknown }).code ?? ""));
    reason.value = isConnection ? "" : toast.resolveErrorMessage(error);
    status.value = "failed";
  };

  const run = () => {
    const current = job;
    if (!current) return;
    const id = ++attempt;
    status.value = "uploading";
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (job === current && id === attempt) fail();
    }, UPLOAD_TIMEOUT_MS);

    savePaymentSlips({ orderId: current.orderId, expectedRev: current.expectedRev, slips: current.slips }).then((fields) => {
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
    job = next;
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

  onBeforeUnmount(() => clearTimeout(timer));

  return { status, items, reason, start, retry: run, later };
}
export type SlipUpload = ReturnType<typeof useSlipUpload>;
