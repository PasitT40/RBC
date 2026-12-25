import type { OrderPayment, OrderRecord } from "./firestore/types";
import { daysUntil } from "~/utils/format";
import { summarizePending } from "~/utils/payments";
import { toDateKey, toLocalDate } from "~/utils/salesPeriod";

export type PendingItem = { key: string; order: OrderRecord; payment: OrderPayment; waitingDays: number | null };

/** รอตั้งแต่กี่วันจึงเตือน */
export const LONG_WAIT_DAYS = 7;

/** เงินจากบัตรและ COD ที่ยังไม่เข้า ทุกช่วงเวลา โหลดแยกจากส่วนอื่นของหน้า */
export function usePendingPayments() {
  const { getPendingPaymentOrders } = useOrdersFirestore();
  const orders = shallowRef<OrderRecord[]>([]);
  const status = ref<"loading" | "ready" | "error">("loading");
  /** โหลดมาไม่ครบ ห้ามแสดงยอดรวม */
  const isTruncated = ref(false);
  let latest = 0;

  const load = async () => {
    const request = ++latest;
    if (status.value === "error") status.value = "loading";
    try {
      const result = await getPendingPaymentOrders();
      if (request !== latest) return;
      orders.value = result.items;
      isTruncated.value = result.truncated;
      status.value = "ready";
    } catch (error) {
      if (request !== latest) return;
      console.error("โหลดรายการรอเงินเข้าไม่สำเร็จ", error);
      status.value = "error";
    }
  };

  const summary = computed(() => summarizePending(orders.value));
  const items = computed<PendingItem[]>(() => {
    const byId = new Map(orders.value.map((order) => [order.id, order]));
    return summary.value.items
      .map(({ orderId, payment }) => {
        const order = byId.get(orderId)!;
        const soldAt = toLocalDate(order.sold_at);
        const days = soldAt ? daysUntil(toDateKey(soldAt)) : null;
        return { key: `${orderId}:${payment.id}`, order, payment, waitingDays: days === null ? null : Math.max(0, -days) };
      })
      .sort((a, b) => (b.waitingDays ?? -1) - (a.waitingDays ?? -1));
  });
  const total = computed(() => summary.value.gross);
  const longestWait = computed(() => items.value[0]?.waitingDays ?? 0);

  return { status, isTruncated, load, items, total, longestWait };
}
export type PendingPayments = ReturnType<typeof usePendingPayments>;
