import { collection, doc, getDocs, runTransaction, serverTimestamp, type Firestore } from "firebase/firestore";
import type { ProductRecord, ReservationCleanup, ReservationInput, ReservationRecord } from "./types";
import { getProductStatus, isSoftDeletedProduct } from "./products";

// Customer details live in their own owner-only collection. The public API reads
// `products` with admin rights, so a name or phone number must never be stored there.
// Keep the limits in step with isValidReservation() in firestore.rules.
export const RESERVATION_LIMITS = { customer_name: 120, customer_phone: 40, note: 1000 } as const;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const cleanText = (value: unknown, maxLength: number): string | null => {
  const text = String(value ?? "").trim();
  if (text.length > maxLength) throw new Error("Reservation detail is too long");
  return text || null;
};

/**
 * Returns null when nothing was entered. Otherwise every field is present, with null for
 * a blank one, because the security rules refuse a document with a missing field.
 */
export const normalizeReservation = (input: ReservationInput | null | undefined) => {
  const rawDeposit = input?.deposit_amount;
  const deposit = rawDeposit === null || rawDeposit === undefined || String(rawDeposit).trim() === "" ? null : Number(rawDeposit);
  if (deposit !== null && (!Number.isFinite(deposit) || deposit < 0)) throw new Error("Invalid deposit amount");

  const dueDate = String(input?.due_date ?? "").trim() || null;
  if (dueDate && !DATE_KEY_RE.test(dueDate)) throw new Error("Invalid due date");

  const details = {
    customer_name: cleanText(input?.customer_name, RESERVATION_LIMITS.customer_name),
    customer_phone: cleanText(input?.customer_phone, RESERVATION_LIMITS.customer_phone),
    deposit_amount: deposit,
    due_date: dueDate,
    note: cleanText(input?.note, RESERVATION_LIMITS.note),
  };
  return Object.values(details).some((value) => value !== null) ? details : null;
};

export const newReservationRef = (db: Firestore) => doc(collection(db, "reservations"));

export const buildReservationDoc = (productId: string, details: NonNullable<ReturnType<typeof normalizeReservation>>) => ({
  product_id: productId,
  ...details,
  created_at: serverTimestamp(),
  updated_at: serverTimestamp(),
});

/**
 * Deletes a reservation only when no live reservation uses it. The product is read again
 * inside the transaction, because another tab may have reserved it a moment ago.
 */
export const releaseReservation = (db: Firestore, id: string): Promise<"gone" | "in-use" | "deleted"> =>
  runTransaction(db, async (tx) => {
    const reservationRef = doc(db, "reservations", id);
    const reservationSnap = await tx.get(reservationRef);
    if (!reservationSnap.exists()) return "gone";

    const productId = String(reservationSnap.data().product_id ?? "");
    const productRef = productId ? doc(db, "products", productId) : null;
    const productSnap = productRef ? await tx.get(productRef) : null;
    const product = productSnap?.exists() ? ({ id: productSnap.id, ...productSnap.data() } as ProductRecord) : null;
    const isLinked = product?.reservation_id === id;
    if (product && isLinked && getProductStatus(product) === "RESERVED" && !isSoftDeletedProduct(product)) return "in-use";

    tx.delete(reservationRef);
    // No updated_at here: it is the storefront's default sort order.
    if (productRef && isLinked) tx.update(productRef, { reservation_id: null });
    return "deleted";
  });

/** Runs after a sale or cancellation has already succeeded, so it must never throw. */
export const cleanupReservation = async (db: Firestore, id: string | null | undefined): Promise<ReservationCleanup> => {
  if (!id) return "none";
  try {
    await releaseReservation(db, id);
    return "done";
  } catch (error) {
    console.error("Reservation cleanup failed", error);
    return "failed";
  }
};

export const saveReservationDetails = (
  db: Firestore,
  productId: string,
  input: ReservationInput,
  expectedReservationId: string | null,
): Promise<string | null> => {
  const details = normalizeReservation(input);
  const newRef = newReservationRef(db);

  return runTransaction(db, async (tx) => {
    const productRef = doc(db, "products", productId);
    const productSnap = await tx.get(productRef);
    if (!productSnap.exists()) throw new Error("Product not found");
    const product = { id: productSnap.id, ...productSnap.data() } as ProductRecord;
    if (isSoftDeletedProduct(product) || getProductStatus(product) !== "RESERVED") throw new Error("Product is not reserved");

    const currentId = product.reservation_id ?? null;
    if (currentId !== expectedReservationId) throw new Error("Reservation has changed");

    const currentRef = currentId ? doc(db, "reservations", currentId) : null;
    const currentSnap = currentRef ? await tx.get(currentRef) : null;

    if (!details) {
      if (currentRef && currentSnap?.exists()) tx.delete(currentRef);
      if (currentId) tx.update(productRef, { reservation_id: null });
      return null;
    }

    if (currentRef && currentSnap?.exists()) {
      tx.update(currentRef, { ...details, updated_at: serverTimestamp() });
      return currentId;
    }

    tx.set(newRef, buildReservationDoc(productId, details));
    tx.update(productRef, { reservation_id: newRef.id });
    return newRef.id;
  });
};

/** Holds live reservations plus leftovers only, so reading all of it beats one read per row. */
export const getAllReservations = async (db: Firestore): Promise<ReservationRecord[]> => {
  const snap = await getDocs(collection(db, "reservations"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ReservationRecord));
};
