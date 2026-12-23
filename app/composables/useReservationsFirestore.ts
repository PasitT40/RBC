import type { ReservationInput } from "./firestore/types";
import { getAllReservations, releaseReservation, saveReservationDetails } from "./firestore/reservations";

export function useReservationsFirestore() {
  const { $db } = useNuxtApp() as { $db: any };
  const { track } = useGlobalLoading();

  return {
    getReservations: () => track(() => getAllReservations($db), "กำลังโหลดข้อมูลการจอง...", { blocking: false }),
    saveReservationDetails: (productId: string, details: ReservationInput, expectedReservationId: string | null) =>
      track(() => saveReservationDetails($db, productId, details, expectedReservationId), "กำลังบันทึกข้อมูลการจอง..."),
    releaseReservation: (id: string) => track(() => releaseReservation($db, id), "กำลังลบข้อมูลผู้จอง..."),
  };
}
