import type { ProductRecord, ReservationRecord } from "./firestore/types";
import { getDisplayStatus } from "~/utils/productState";

type ProductRef = Pick<ProductRecord, "id" | "status" | "is_deleted" | "reservation_id">;

/**
 * ข้อมูลผู้จองโหลดแยกจากสินค้า ถ้าโหลดไม่ได้ (เช่น ยังไม่ได้ขึ้น rules)
 * หน้าสินค้าและการขายต้องยังใช้ได้ตามปกติ
 */
export function useReservationRecords() {
  const { getReservations } = useReservationsFirestore();
  const records = shallowRef(new Map<string, ReservationRecord>());
  const status = ref<"loading" | "ready" | "error">("loading");

  const load = async () => {
    status.value = "loading";
    try {
      records.value = new Map((await getReservations()).map((record) => [record.id, record]));
      status.value = "ready";
    } catch (error) {
      console.error("โหลดข้อมูลการจองไม่สำเร็จ", error);
      status.value = "error";
    }
  };

  const isLinked = (product: ProductRef, record: ReservationRecord) =>
    getDisplayStatus(product) === "RESERVED" && product.reservation_id === record.id && record.product_id === product.id;

  const find = (product: ProductRef | null | undefined): ReservationRecord | null => {
    const record = product?.reservation_id ? records.value.get(product.reservation_id) : undefined;
    return product && record && isLinked(product, record) ? record : null;
  };

  /** ข้อมูลที่ค้างอยู่ทั้งที่ขายหรือยกเลิกจองไปแล้ว ต้องส่งรายการสินค้าที่โหลดมาครบทุกชิ้น */
  const findLeftovers = (products: ProductRef[]) => {
    if (status.value !== "ready") return [];
    const byId = new Map(products.map((product) => [product.id, product]));
    return [...records.value.values()].filter((record) => {
      const product = byId.get(record.product_id);
      return !product || !isLinked(product, record);
    });
  };

  const put = (record: ReservationRecord) => { records.value = new Map(records.value).set(record.id, record); };
  const remove = (id: string | null | undefined) => {
    if (!id || !records.value.has(id)) return;
    const next = new Map(records.value);
    next.delete(id);
    records.value = next;
  };

  return { records, status, load, find, findLeftovers, put, remove };
}

export type ReservationRecords = ReturnType<typeof useReservationRecords>;

/** ลบข้อมูลผู้จองที่ลบพลาดหลังขายหรือยกเลิกจอง */
export function useReservationCleanupRetry() {
  const { releaseReservation } = useReservationsFirestore();
  const toast = useAppToast();

  const retry = async (id: string) => {
    try {
      await releaseReservation(id);
      toast.success("ลบข้อมูลผู้จองแล้ว");
    } catch (error) {
      console.error("ลบข้อมูลผู้จองไม่สำเร็จ", error);
      toast.error(error, "ลบข้อมูลผู้จองไม่สำเร็จ");
    }
  };

  return { warnFailed: (doneText: string, id: string) =>
    toast.warning(`${doneText} แต่ลบข้อมูลผู้จองไม่สำเร็จ`, { label: "ลบอีกครั้ง", run: () => { void retry(id); } }) };
}
