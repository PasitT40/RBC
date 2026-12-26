import { Timestamp, collection, doc, getDocFromServer, getDocs, increment, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, where, type QueryConstraint, type Transaction } from "firebase/firestore";
import type {
  ConfirmBankDepositInput, ConfirmSaleInput, DeleteCancelledSlipInput, OrderPayment, OrderPaymentFields, OrderRecord, OrderStatus, PageCursor, PageResult, PaymentOrdersResult,
  ProductRecord, ProductStatus, ReportPageInput, SaveOrderPaymentsInput, SavePaymentSlipsInput,
} from "./firestore/types";
import { cleanupPaymentSlips, deletePaymentSlip, deletePaymentSlips, readPaymentSlip, uploadPaymentSlip } from "./firestore/media";
import { assertSellableProduct, getProductStatus } from "./firestore/products";
import { cleanupReservation } from "./firestore/reservations";
import { globalRef, monthKey, normalizeDashboardPeriod } from "./firestore/utils";
import { MAX_DEPOSIT_ORDERS, arePaymentsEqual, buildPaymentFields, calcSaleProfit, derivePaymentFields, isPaymentDate, listMonths, listSlipPaths, splitExtraCost, splitFee, toAccountSnapshot, toSatang, withExtraCost } from "../utils/payments";

const MAX_RECEIVED_ORDERS = 5000;
const MAX_PENDING_ORDERS = 1000;
const MAX_CANCELLED_ORDERS = 1000;
/** The Storage SDK retries for two minutes, too long for someone waiting on a button. */
const SLIP_DELETE_TIMEOUT_MS = 25_000;

/** The message is shown to the owner; orderIds lets the page mark the rows that failed. */
const paymentError = (message: string, orderIds: string[]) => Object.assign(new Error(message), { orderIds });

export function useOrdersFirestore() {
  const { $db, $storage } = useNuxtApp() as { $db: any; $storage: any };
  const { track } = useGlobalLoading();

  const buildLedgerPayload = (type: "SALE_APPLIED" | "SALE_REVERTED", orderId: string, productId: string) => ({
    type,
    ref_id: orderId,
    entity_type: "order",
    entity_id: orderId,
    operation_key: `${type}_${orderId}`,
    product_id: productId,
    created_at: serverTimestamp(),
  });

  const normalizeSoldAt = (value?: Date) => {
    const soldAt = value instanceof Date ? value : new Date();
    if (Number.isNaN(soldAt.getTime())) throw new Error("Invalid sold date");
    return soldAt;
  };

  const getReportPage = async (input: ReportPageInput = {}): Promise<PageResult<OrderRecord>> => {
    const pageSize = input.pageSize ?? 20;
    const constraints: QueryConstraint[] = [];

    const status = input.status ?? "CONFIRMED";
    constraints.push(where("status", "==", status));
    const period = normalizeDashboardPeriod({
      month: input.month,
      fromMonth: input.fromMonth,
      toMonth: input.toMonth,
    });

    if (period.kind === "month") {
      constraints.push(where("sold_yyyymm", "==", period.month));
    } else if (period.kind === "range") {
      constraints.push(where("sold_yyyymm", ">=", period.fromMonth));
      constraints.push(where("sold_yyyymm", "<=", period.toMonth));
    }

    if (input.brandId) constraints.push(where("brand_id", "==", input.brandId));
    if (input.soldChannel) constraints.push(where("sold_channel", "==", input.soldChannel));
    // Only these shapes have an index; a month range keeps its stored order.
    if (input.orderBySoldAt && period.kind !== "range" && !input.brandId && !input.soldChannel) {
      constraints.push(orderBy("sold_at", "desc"));
    }
    constraints.push(limit(pageSize));
    if (input.cursor) constraints.push(startAfter(input.cursor));

    const q = query(collection($db, "orders"), ...constraints);
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as OrderRecord))
      .sort((a, b) => {
        const aTime = typeof (a.sold_at as { toDate?: () => Date })?.toDate === "function"
          ? (a.sold_at as { toDate: () => Date }).toDate().getTime()
          : new Date(a.sold_at as string | number | Date | undefined ?? 0).getTime();
        const bTime = typeof (b.sold_at as { toDate?: () => Date })?.toDate === "function"
          ? (b.sold_at as { toDate: () => Date }).toDate().getTime()
          : new Date(b.sold_at as string | number | Date | undefined ?? 0).getTime();
        return bTime - aTime;
      });
    const nextCursor: PageCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

    return {
      items,
      nextCursor,
      hasMore: snap.docs.length === pageSize,
    };
  };

  /** Always from the server: used to pick up an edit made on another device. */
  const getOrder = async (orderId: string): Promise<OrderRecord> => {
    const snap = await getDocFromServer(doc($db, "orders", orderId));
    if (!snap.exists()) throw new Error("Order not found");
    return { id: snap.id, ...snap.data() } as OrderRecord;
  };

  const confirmSale = async (payload: ConfirmSaleInput) => {
    const orderId = payload.idempotencyKey || undefined;
    const orderRef = orderId ? doc($db, "orders", orderId) : doc(collection($db, "orders"));
    const soldAt = normalizeSoldAt(payload.sold_at);
    const soldAtTimestamp = Timestamp.fromDate(soldAt);
    const soldMonthKey = monthKey(soldAt);
    // Checked before the transaction. Without payments no new key may reach the order.
    const paymentFields: Partial<OrderPaymentFields> = payload.payments
      ? buildPaymentFields({ payments: payload.payments, soldPrice: Number(payload.sold_price), rev: 1 })
      : {};

    const { reservationId, ...result } = await runTransaction($db, async (tx) => {
      const ledgerRef = doc($db, "stats_ledger", `SALE_APPLIED_${orderRef.id}`);
      const ledgerSnap = await tx.get(ledgerRef);
      if (ledgerSnap.exists()) {
        return { orderId: orderRef.id, applied: false, reservationId: null };
      }

      const existingOrderSnap = await tx.get(orderRef);
      if (existingOrderSnap.exists()) {
        const existingStatus = (existingOrderSnap.data() as Record<string, any>).status as OrderStatus;
        if (existingStatus === "CONFIRMED") return { orderId: orderRef.id, applied: false, reservationId: null };
        throw new Error("Order id already exists with non-confirmed state");
      }

      const pRef = doc($db, "products", payload.productId);
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists()) throw new Error("Product not found");

      const product = { id: pSnap.id, ...pSnap.data() } as ProductRecord;
      assertSellableProduct(product);

      const prevStatus = getProductStatus(product);
      const soldPrice = Number(payload.sold_price);
      const costAtSale = Number(product.cost_price ?? 0);
      const profit = calcSaleProfit(soldPrice, costAtSale, paymentFields.payments);

      tx.set(orderRef, {
        status: "CONFIRMED",
        product_id: payload.productId,
        previous_product_status: prevStatus,
        category_id: product.category_id,
        brand_id: product.brand_id,
        brand_name: product.brand_name ?? "",
        sold_channel: payload.sold_channel,
        sold_price: soldPrice,
        sold_yyyymm: soldMonthKey,
        cost_price_at_sale: costAtSale,
        profit,
        sold_at: soldAtTimestamp,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
        product_snapshot: {
          sku: product.sku ?? "",
          name: product.name,
          slug: product.slug,
          cover_image: product.cover_image ?? "",
          category_name: product.category_name ?? "",
          brand_name: product.brand_name ?? "",
        },
        ...paymentFields,
      });

      tx.update(pRef, {
        status: "SOLD",
        is_sellable: false,
        last_status_before_sold: prevStatus,
        sold_at: soldAtTimestamp,
        sold_price: soldPrice,
        sold_channel: payload.sold_channel,
        sold_ref: orderRef.id,
        ...(product.reservation_id ? { reservation_id: null } : {}),
        updated_at: serverTimestamp(),
      });

      tx.set(
        globalRef($db),
        {
          sold_products: increment(1),
          active_products: increment(prevStatus === "ACTIVE" ? -1 : 0),
          reserved_products: increment(prevStatus === "RESERVED" ? -1 : 0),
          total_sales_count: increment(1),
          total_sales_amount: increment(soldPrice),
          total_cost_amount: increment(costAtSale),
          total_profit_amount: increment(profit),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      tx.set(
        doc($db, "dashboard_brand_stats", String(product.brand_id)),
        {
          brand_id: product.brand_id,
          brand_name: product.brand_name ?? "",
          sales_count: increment(1),
          sales_amount: increment(soldPrice),
          cost_amount: increment(costAtSale),
          profit_amount: increment(profit),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      tx.set(ledgerRef, buildLedgerPayload("SALE_APPLIED", orderRef.id, payload.productId), { merge: true });

      return { orderId: orderRef.id, applied: true, reservationId: product.reservation_id ?? null };
    });

    // The sale is already saved: a failed cleanup is reported, never thrown.
    return { ...result, cleanup: await cleanupReservation($db, reservationId) };
  };

  const undoSale = async (orderId: string) => {
    return runTransaction($db, async (tx) => {
      const oRef = doc($db, "orders", orderId);
      const oSnap = await tx.get(oRef);
      if (!oSnap.exists()) throw new Error("Order not found");

      const order = { id: oSnap.id, ...oSnap.data() } as OrderRecord;
      if (order.status === "CANCELLED") {
        return { orderId, reverted: false };
      }

      const ledgerRef = doc($db, "stats_ledger", `SALE_REVERTED_${orderId}`);
      const ledgerSnap = await tx.get(ledgerRef);
      if (ledgerSnap.exists()) {
        return { orderId, reverted: false };
      }

      const pRef = doc($db, "products", String(order.product_id));
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists()) throw new Error("Product not found");

      const product = { id: pSnap.id, ...pSnap.data() } as ProductRecord;
      const restoreStatus = order.previous_product_status
        ?? (product.last_status_before_sold as ProductStatus | null)
        ?? "ACTIVE";

      tx.update(oRef, { status: "CANCELLED", updated_at: serverTimestamp() });

      tx.update(pRef, {
        status: restoreStatus,
        is_sellable: restoreStatus === "ACTIVE",
        last_status_before_sold: null,
        sold_at: null,
        sold_price: null,
        sold_channel: null,
        sold_ref: null,
        updated_at: serverTimestamp(),
      });

      tx.set(
        globalRef($db),
        {
          sold_products: increment(-1),
          active_products: increment(restoreStatus === "ACTIVE" ? 1 : 0),
          reserved_products: increment(restoreStatus === "RESERVED" ? 1 : 0),
          total_sales_count: increment(-1),
          total_sales_amount: increment(-Number(order.sold_price ?? 0)),
          total_cost_amount: increment(-Number(order.cost_price_at_sale ?? 0)),
          total_profit_amount: increment(-Number(order.profit ?? 0)),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      tx.set(
        doc($db, "dashboard_brand_stats", String(order.brand_id)),
        {
          brand_id: order.brand_id,
          brand_name: order.brand_name ?? "",
          sales_count: increment(-1),
          sales_amount: increment(-Number(order.sold_price ?? 0)),
          cost_amount: increment(-Number(order.cost_price_at_sale ?? 0)),
          profit_amount: increment(-Number(order.profit ?? 0)),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      tx.set(ledgerRef, buildLedgerPayload("SALE_REVERTED", orderId, String(order.product_id)), { merge: true });

      return { orderId, reverted: true };
    });
  };

  /**
   * Orders with money received in these months, cancelled sales included. An order can also hold
   * payments from other months, so add up with the helpers in utils/payments. No status filter,
   * orderBy or range here: each would need a composite index.
   */
  const getReceivedPaymentOrders = async (fromMonth: string, toMonth: string): Promise<PaymentOrdersResult> => {
    normalizeDashboardPeriod({ fromMonth, toMonth });
    const snap = await getDocs(query(
      collection($db, "orders"),
      where("payment_months", "array-contains-any", listMonths(fromMonth, toMonth)),
      limit(MAX_RECEIVED_ORDERS),
    ));
    return { items: snap.docs.map((d) => ({ id: d.id, ...d.data() } as OrderRecord)), truncated: snap.size >= MAX_RECEIVED_ORDERS };
  };

  const getPendingPaymentOrders = async (): Promise<PaymentOrdersResult> => {
    const snap = await getDocs(query(
      collection($db, "orders"),
      where("status", "==", "CONFIRMED"),
      where("has_pending_payment", "==", true),
      limit(MAX_PENDING_ORDERS),
    ));
    return { items: snap.docs.map((d) => ({ id: d.id, ...d.data() } as OrderRecord)), truncated: snap.size >= MAX_PENDING_ORDERS };
  };

  /**
   * Cancelled sales that still hold payment data, whatever the period. One equality filter needs no composite
   * index, and it also finds a slip on money that never arrived, which has no payment month.
   */
  const getCancelledPaymentOrders = async (): Promise<PaymentOrdersResult> => {
    const snap = await getDocs(query(collection($db, "orders"), where("status", "==", "CANCELLED"), limit(MAX_CANCELLED_ORDERS)));
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as OrderRecord));
    return { items: items.filter((order) => order.payments?.length), truncated: snap.size >= MAX_CANCELLED_ORDERS };
  };

  /**
   * Fees are part of profit, so an edit moves the totals by the difference from the profit stored on each order.
   * Safe to retry: the caller has compared payments_rev in the same transaction. Each totals document is written once.
   */
  const applyProfitChanges = (tx: Transaction, changes: { order: OrderRecord; profit: number }[]) => {
    const byBrand = new Map<string, number>();
    let total = 0;
    for (const { order, profit } of changes) {
      const delta = toSatang(profit) - toSatang(order.profit);
      const brandId = String(order.brand_id ?? "");
      total += delta;
      if (delta && brandId) byBrand.set(brandId, (byBrand.get(brandId) ?? 0) + delta);
    }
    if (total) tx.set(globalRef($db), { total_profit_amount: increment(total / 100), updated_at: serverTimestamp() }, { merge: true });
    for (const [brandId, delta] of byBrand) {
      if (delta) tx.set(doc($db, "dashboard_brand_stats", brandId), { profit_amount: increment(delta / 100), updated_at: serverTimestamp() }, { merge: true });
    }
  };
  const profitOf = (order: OrderRecord, payments: OrderPayment[]) => calcSaleProfit(order.sold_price, order.cost_price_at_sale, payments);

  // Payment edits compare payments_rev, not updated_at: a cost edit also changes updated_at.
  const saveOrderPayments = async (input: SaveOrderPaymentsInput) => {
    // Slips the write leaves without a payment. Set only by the run that writes: a later run sees the saved order.
    let removedSlips: string[] | null = null;
    const save = () => runTransaction($db, async (tx) => {
      const oRef = doc($db, "orders", input.orderId);
      const oSnap = await tx.get(oRef);
      if (!oSnap.exists()) throw new Error("Order not found");
      const order = oSnap.data() as OrderRecord;
      if (order.status !== "CONFIRMED") throw new Error("Order is not confirmed");
      const rev = order.payments_rev ?? 0;
      const build = (nextRev: number, previous: OrderPayment[] | undefined) => buildPaymentFields({
        payments: input.payments, soldPrice: Number(order.sold_price ?? 0), rev: nextRev, previous,
      });
      // The SDK runs this again when the commit went through but its answer was lost. Built from what the user saw:
      // built from the stored payments, a slip added on another device would look like part of this save.
      if (rev === input.expectedRev + 1) {
        const saved = build(rev, input.previous);
        if (arePaymentsEqual(saved.payments, order.payments)) return { ...saved, profit: Number(order.profit ?? 0) };
      }
      if (rev !== input.expectedRev) throw new Error("Payments have changed");

      const fields = build(rev + 1, order.payments);
      const next = { ...fields, profit: profitOf(order, fields.payments) };
      applyProfitChanges(tx, [{ order, profit: next.profit }]);
      tx.update(oRef, { ...next, updated_at: serverTimestamp() });
      const kept = listSlipPaths(next.payments);
      removedSlips = listSlipPaths(order.payments).filter((path) => !kept.includes(path));
      return next;
    });

    const fields = await save().catch(async (error) => {
      // The write may still have gone through.
      if (removedSlips?.length) await deleteUnusedSlips(input.orderId, removedSlips);
      throw error;
    });
    // A removed payment takes its slip with it.
    if (removedSlips) await deletePaymentSlips($storage, removedSlips);
    else await cleanupPaymentSlips($storage, input.orderId, listSlipPaths(fields.payments));
    return fields;
  };

  /** After a save that failed or lost its answer: deletes these files only when the server says the order does not use them. */
  const deleteUnusedSlips = async (orderId: string, paths: string[]) => {
    try {
      const snap = await getDocFromServer(doc($db, "orders", orderId));
      const used = snap.exists() ? listSlipPaths((snap.data() as OrderRecord).payments) : [];
      await deletePaymentSlips($storage, paths.filter((path) => !used.includes(path)));
    } catch (error) {
      // Not known whether the save went through: a leftover file is better than a lost slip.
      console.warn("Kept payment slips after a failed save:", error);
    }
  };

  /**
   * Adds, replaces or removes slips of payments that are already saved. All slips change, or none.
   * Runs after confirmSale, so a failed upload can never stop a sale.
   * A cancelled sale keeps its slips: none can be added, and deleteCancelledSlip removes them.
   */
  const savePaymentSlips = async ({ orderId, expectedRev, slips }: SavePaymentSlipsInput) => {
    if (!orderId || !slips.length || new Set(slips.map((slip) => slip.paymentId)).size !== slips.length) throw new Error("Invalid payment id");

    const uploads = await Promise.allSettled(slips.map(({ file, uploadKey }) => (file ? uploadPaymentSlip($storage, orderId, file, uploadKey) : null)));
    const uploaded = uploads.flatMap((upload) => (upload.status === "fulfilled" && upload.value ? [upload.value] : []));
    const failure = uploads.find((upload) => upload.status === "rejected");
    if (failure) {
      await deletePaymentSlips($storage, uploaded);
      throw failure.reason;
    }
    const pathByPayment = new Map(slips.map(({ paymentId }, index) => {
      const upload = uploads[index]!;
      return [paymentId, upload.status === "fulfilled" ? upload.value : null];
    }));

    let replaced: string[] = [];
    const save = () => runTransaction($db, async (tx) => {
      const oRef = doc($db, "orders", orderId);
      const oSnap = await tx.get(oRef);
      if (!oSnap.exists()) throw new Error("Order not found");
      const order = oSnap.data() as OrderRecord;
      const rev = order.payments_rev ?? 0;
      const current = order.payments ?? [];
      // The SDK runs this again when the commit went through but its answer was lost.
      const isSaved = rev === expectedRev + 1 && slips.every(({ paymentId }) => {
        const payment = current.find(({ id }) => id === paymentId);
        return payment && (payment.slip_path ?? null) === pathByPayment.get(paymentId);
      });
      if (isSaved) return derivePaymentFields(current, rev);
      if (order.status !== "CONFIRMED") throw new Error("Order is not confirmed");
      if (rev !== expectedRev || slips.some(({ paymentId }) => !current.some(({ id }) => id === paymentId))) throw new Error("Payments have changed");

      const next = derivePaymentFields(current.map((payment) => (pathByPayment.has(payment.id)
        ? { ...payment, slip_path: pathByPayment.get(payment.id) ?? null }
        : payment)), rev + 1);
      tx.update(oRef, { ...next, updated_at: serverTimestamp() });
      replaced = listSlipPaths(current.filter((payment) => pathByPayment.has(payment.id)));
      return next;
    });

    const fields = await save().catch(async (error) => {
      await deleteUnusedSlips(orderId, uploaded);
      throw error;
    });
    await deletePaymentSlips($storage, replaced);
    await cleanupPaymentSlips($storage, orderId, listSlipPaths(fields.payments));
    return fields;
  };

  /**
   * The file goes first, because a cancelled sale has no later save that could clean it up. The path stays until the
   * file is gone, so after any failure the owner still sees the slip and can press again.
   */
  const deleteCancelledSlip = async ({ orderId, paymentId, path }: DeleteCancelledSlipInput) => {
    const check = (order: OrderRecord) => {
      const payment = order.payments?.find(({ id }) => id === paymentId);
      if (order.status !== "CANCELLED" || !payment || (payment.slip_path && payment.slip_path !== path)) throw new Error("Payments have changed");
      return Boolean(payment.slip_path);
    };
    if (!path.startsWith(`payment_slips/${orderId}/`)) throw new Error("Slip not found");
    check(await getOrder(orderId));
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      deletePaymentSlip($storage, path),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("Slip delete timed out"), { code: "storage/retry-limit-exceeded" })), SLIP_DELETE_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));

    const fields = await runTransaction($db, async (tx) => {
      const oRef = doc($db, "orders", orderId);
      const oSnap = await tx.get(oRef);
      if (!oSnap.exists()) throw new Error("Order not found");
      const order = oSnap.data() as OrderRecord;
      const rev = order.payments_rev ?? 0;
      const current = order.payments ?? [];
      // Cleared by an earlier try whose answer was lost.
      if (!check(order)) return derivePaymentFields(current, rev);
      const next = derivePaymentFields(current.map((payment) => (payment.id === paymentId ? { ...payment, slip_path: null } : payment)), rev + 1);
      tx.update(oRef, { ...next, updated_at: serverTimestamp() });
      return next;
    });
    await cleanupPaymentSlips($storage, orderId, listSlipPaths(fields.payments));
    return fields;
  };

  /** Marks payments of many sales as one bank credit, or corrects a saved one. All orders change, or none. */
  const confirmBankDeposit = async (input: ConfirmBankDepositInput) => {
    const { bankDepositId, accountId, receivedDate, totalFee, totalExtraCost } = input;
    const targets = [...input.targets].sort((a, b) => (a.orderId < b.orderId ? -1 : 1));
    if (!bankDepositId || !targets.length || new Set(targets.map((target) => target.orderId)).size !== targets.length
      || targets.some(({ paymentIds }) => !paymentIds.length || new Set(paymentIds).size !== paymentIds.length)) {
      throw new Error("Invalid deposit selection");
    }
    if (targets.length > MAX_DEPOSIT_ORDERS) throw new Error("Too many orders in one deposit");
    if (!accountId) throw new Error("Invalid bank account");
    if (!isPaymentDate(receivedDate)) throw new Error("Invalid payment date");
    const account = toAccountSnapshot(input.account);

    return runTransaction($db, async (tx) => {
      const snaps = await Promise.all(targets.map((target) => tx.get(doc($db, "orders", target.orderId))));
      const rows = targets.map((target, index) => {
        const snap = snaps[index]!;
        if (!snap.exists()) throw paymentError("Order not found", [target.orderId]);
        const order = snap.data() as OrderRecord;
        const all = order.payments ?? [];
        return { ...target, order, all, ref: snap.ref, selected: all.filter((payment) => target.paymentIds.includes(payment.id)) };
      });
      const failed = (test: (row: (typeof rows)[number]) => boolean) => rows.filter(test).map((row) => row.orderId);

      const missing = failed((row) => row.selected.length !== row.paymentIds.length);
      if (missing.length) throw paymentError("Payments have changed", missing);

      const selected = rows.flatMap((row) => row.selected.map((payment) => ({ orderId: row.orderId, payment })));
      const fees = splitFee(totalFee, selected.map(({ payment }) => payment.amount));
      const extraCosts = totalExtraCost === undefined ? null : splitExtraCost(totalExtraCost, selected.map(({ payment }) => payment.amount));
      const extraByPayment = new Map(selected.map(({ orderId, payment }, index) => [`${orderId}:${payment.id}`, extraCosts?.[index] ?? payment.extra_cost ?? 0]));
      const extraOf = (orderId: string, payment: OrderPayment) => extraByPayment.get(`${orderId}:${payment.id}`)!;
      const feeByPayment = new Map(selected.map(({ orderId, payment }, index) => [`${orderId}:${payment.id}`, fees[index]!]));
      const feeOf = (orderId: string, payment: OrderPayment) => feeByPayment.get(`${orderId}:${payment.id}`)!;

      // The answer to an earlier attempt may have been lost: the same deposit is not saved twice.
      const isSaved = selected.every(({ orderId, payment }) => payment.bank_deposit_id === bankDepositId
        && payment.account_id === accountId && payment.received_date === receivedDate && payment.fee === feeOf(orderId, payment)
        && (payment.extra_cost ?? 0) === extraOf(orderId, payment));
      if (isSaved) return { bankDepositId, applied: false };

      const cancelled = failed((row) => row.order.status !== "CONFIRMED");
      if (cancelled.length) throw paymentError("Order is not confirmed", cancelled);
      const changed = failed((row) => (row.order.payments_rev ?? 0) !== row.expectedRev);
      if (changed.length) throw paymentError("Payments have changed", changed);
      const received = failed((row) => row.selected.some((payment) =>
        payment.method === "CASH" || (payment.received_date !== null && payment.bank_deposit_id !== bankDepositId)));
      if (received.length) throw paymentError("Payment is already received", received);

      const changes: { order: OrderRecord; profit: number }[] = [];
      for (const row of rows) {
        const payments = row.all.map((payment) => (row.paymentIds.includes(payment.id)
          ? { ...withExtraCost(payment, extraOf(row.orderId, payment)), fee: feeOf(row.orderId, payment), account_id: accountId, account, received_date: receivedDate, bank_deposit_id: bankDepositId }
          : payment));
        const profit = profitOf(row.order, payments);
        changes.push({ order: row.order, profit });
        tx.update(row.ref, { ...derivePaymentFields(payments, row.expectedRev + 1), profit, updated_at: serverTimestamp() });
      }
      applyProfitChanges(tx, changes);
      return { bankDepositId, applied: true };
    });
  };

  return {
    getOrder: (orderId: string) => track(() => getOrder(orderId), "กำลังโหลดข้อมูลรับเงิน...", { blocking: false }),
    getReceivedPaymentOrders: (fromMonth: string, toMonth: string) =>
      track(() => getReceivedPaymentOrders(fromMonth, toMonth), "กำลังโหลดเงินเข้าบัญชี...", { blocking: false }),
    getPendingPaymentOrders: () => track(getPendingPaymentOrders, "กำลังโหลดรายการรอเงินเข้า...", { blocking: false }),
    getCancelledPaymentOrders: () => track(getCancelledPaymentOrders, "กำลังโหลดการขายที่ยกเลิก...", { blocking: false }),
    saveOrderPayments: (input: SaveOrderPaymentsInput) => track(() => saveOrderPayments(input), "กำลังบันทึกการรับเงิน..."),
    // Not blocking: an upload on a weak connection can take minutes, and the sale is already saved.
    savePaymentSlips: (input: SavePaymentSlipsInput) => track(() => savePaymentSlips(input), "กำลังบันทึกสลิป...", { blocking: false }),
    deleteCancelledSlip: (input: DeleteCancelledSlipInput) => track(() => deleteCancelledSlip(input), "กำลังลบสลิป...", { blocking: false }),
    readPaymentSlip: (path: string) => track(() => readPaymentSlip($storage, path), "กำลังเปิดสลิป...", { blocking: false }),
    confirmBankDeposit: (input: ConfirmBankDepositInput) => track(() => confirmBankDeposit(input), "กำลังยืนยันเงินเข้า..."),
    getReportPage: (input?: ReportPageInput) => track(() => getReportPage(input), "กำลังโหลดรายงาน...", { blocking: false }),
    confirmSale: (payload: ConfirmSaleInput) => track(() => confirmSale(payload), "กำลังบันทึกการขาย..."),
    undoSale: (orderId: string) => track(() => undoSale(orderId), "กำลังยกเลิกการขาย..."),
  };
}
