// Money received per bank account: the rules in app/utils/payments.ts, then the real composables
// against an in-memory Firestore. Security rules and indexes are not covered here.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { registerHooks } from "node:module";

const fakes = new Map([
  ["firebase/firestore", new URL("./fake-firestore.mjs", import.meta.url).href],
  ["firebase/storage", new URL("./fake-storage.mjs", import.meta.url).href],
]);
registerHooks({
  resolve: (specifier, context, next) => {
    if (fakes.has(specifier)) return { url: fakes.get(specifier), shortCircuit: true };
    return next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context);
  },
});
globalThis.useNuxtApp = () => ({ $db: {}, $storage: {} });
globalThis.useGlobalLoading = () => ({ track: (task) => task() });

// The browser image steps: a file named "broken" cannot be decoded.
globalThis.FileReader = class { readAsDataURL(file) { this.onload({ target: { result: file.name } }); } };
globalThis.Image = class {
  width = 3000;
  height = 6000;
  set src(name) { queueMicrotask(() => (name.startsWith("broken") ? this.onerror(new Error("decode")) : this.onload())); }
};
globalThis.document = {
  createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob(done, type) { done(new Blob([`${this.width}x${this.height}`], { type })); },
  }),
};

const db = await import("./fake-firestore.mjs");
const files = await import("./fake-storage.mjs");
const pay = await import("../../app/utils/payments.ts");
const { useOrdersFirestore } = await import("../../app/composables/useOrdersFirestore.ts");
const { useBankAccountsFirestore } = await import("../../app/composables/useBankAccountsFirestore.ts");
const orders = useOrdersFirestore();
const bankAccounts = useBankAccountsFirestore();

const account = (over = {}) => ({ bank: "KBANK", name: "กสิกร ร้าน", last4: "1234", holder_name: "สมชาย ใจดี", holder_type: "PERSONAL", ...over });
const row = (over = {}) => ({ id: "p1", method: "TRANSFER", amount: 1000, fee: 0, account_id: "A", account: account(), received_date: "2026-12-01", ...over });
const cash = (over = {}) => row({ method: "CASH", account_id: null, account: null, ...over });
const pending = (over = {}) => row({ method: "COD", received_date: null, ...over });
const TODAY = "2026-12-24";
const build = (payments, soldPrice, extra = {}) => pay.buildPaymentFields({ payments, soldPrice, rev: 1, today: TODAY, ...extra });
const saved = (id, payments, status = "CONFIRMED") => ({ id, status, payments: payments.map((payment) => ({ bank_deposit_id: null, ...payment })) });
const DEC = { fromMonth: "2026-12", toMonth: "2026-12" };

/* ---------- pure rules ---------- */

test("payments must add up to the sold price to the satang", () => {
  assert.equal(build([row({ amount: 0.1 }), row({ id: "p2", amount: 0.2 })], 0.3).payments.length, 2);
  assert.throws(() => build([row({ amount: 999.99 })], 1000), /do not match sold price/);
  assert.throws(() => build([], 1000), /do not match sold price/);
  assert.deepEqual(build([], 0), { payments: [], payment_months: [], has_pending_payment: false, payments_rev: 1 });
});

test("only the four payment methods are accepted", () => {
  assert.deepEqual(pay.PAYMENT_METHODS, ["TRANSFER", "CREDIT_CARD", "COD", "CASH"]);
  for (const method of ["TRANSFER", "CREDIT_CARD", "COD"]) assert.equal(build([row({ method })], 1000).payments[0].method, method);
  assert.equal(build([cash()], 1000).payments[0].account, null);
  for (const method of ["MARKETPLACE", "", "cod", undefined]) assert.throws(() => build([row({ method })], 1000), /Invalid payment method/);
});

test("rejects bad rows", () => {
  const eleven = Array.from({ length: 11 }, (_, index) => row({ id: `p${index}`, amount: 1 }));
  assert.throws(() => build(eleven, 11), /Too many payments/);
  assert.equal(build(eleven.slice(1), 10).payments.length, 10);
  assert.throws(() => build([row(), row()], 2000), /Invalid payment id/);
  for (const amount of [0, -1, NaN, 0.001]) assert.throws(() => build([row({ amount })], amount), /Invalid payment amount/);
  assert.equal(build([row({ fee: 1000 })], 1000).payments[0].fee, 1000);
  for (const fee of [1000.01, -1, NaN]) assert.throws(() => build([row({ fee })], 1000), /Invalid payment fee/);
  assert.throws(() => build([row({ account: null })], 1000), /Invalid bank account/);
  for (const over of [{ account_id: "A", account: account() }, { fee: 1 }, { received_date: null }]) {
    assert.throws(() => build([cash(over)], 1000), /Invalid cash payment/);
  }
});

test("received dates are real days up to today, and may be before the sale", () => {
  for (const received_date of ["2026-02-30", "2026-12-25", "2026-13-01", "1999-12-31", "0002-10-01", "", "24/12/2026"]) {
    assert.throws(() => build([row({ received_date })], 1000), /Invalid payment date/, received_date);
  }
  for (const received_date of [TODAY, "2024-02-29", "2025-11-30"]) assert.equal(build([row({ received_date })], 1000).payments[0].received_date, received_date);
});

test("query fields come from the payments", () => {
  const fields = build([row({ amount: 300, received_date: "2026-12-05" }), row({ id: "p2", amount: 300, received_date: "2026-11-30" }),
    row({ id: "p3", amount: 200, received_date: "2026-12-06" }), pending({ id: "p4", amount: 200 })], 1000);
  assert.deepEqual(fields.payment_months, ["2026-11", "2026-12"]);
  assert.equal(fields.has_pending_payment, true);
});

test("an account snapshot keeps only account fields", () => {
  const { account: stored } = build([row({ account: { ...account(), id: "A", is_active: true, created_at: undefined, note: "x" } })], 1000).payments[0];
  assert.deepEqual(stored, account());
});

test("moving the date or account takes a payment out of its deposit", () => {
  const previous = [{ ...row(), bank_deposit_id: "D" }];
  const edit = (over) => build([row(over)], 1000, { previous }).payments[0].bank_deposit_id;
  assert.equal(edit({ fee: 10 }), "D");
  assert.equal(edit({ received_date: "2026-12-02" }), null);
  assert.equal(edit({ account_id: "B" }), null);
  assert.equal(edit({ received_date: null }), null);
  assert.equal(build([row({ id: "new", bank_deposit_id: "FORGED" })], 1000, { previous }).payments[0].bank_deposit_id, null);
});

test("a deposit fee is split without losing a satang", () => {
  assert.deepEqual(pay.splitFee(100, [1000, 1000, 1000]), [33.34, 33.33, 33.33]);
  assert.deepEqual(pay.splitFee(30, [1000, 2000]), [10, 20]);
  assert.deepEqual(pay.splitFee(3000, [1000, 2000]), [1000, 2000]);
  assert.deepEqual(pay.splitFee(0, [1000]), [0]);
  assert.throws(() => pay.splitFee(3000.01, [1000, 2000]), /Invalid payment fee/);
  const amounts = [15990.5, 7, 0.01, 23450.75, 999.99];
  const parts = pay.splitFee(123.45, amounts);
  assert.equal(parts.reduce((sum, part) => sum + pay.toSatang(part), 0), 12345);
  assert.ok(parts.every((part, index) => part >= 0 && part <= amounts[index]));
});

test("month lists cross the year and stop at 12", () => {
  assert.deepEqual(pay.listMonths("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.equal(pay.listMonths("2026-01", "2026-12").length, 12);
  assert.throws(() => pay.listMonths("2025-12", "2026-12"), /too long/);
});

test("money counts in the month it arrived, payment by payment", () => {
  const items = [saved("o1", [row({ amount: 400, received_date: "2026-12-31" }), row({ id: "p2", amount: 600, received_date: "2027-01-02" })])];
  assert.equal(pay.summarizeAccounts(items, DEC).accounts[0].net, 400);
  assert.equal(pay.summarizeAccounts(items, { fromMonth: "2027-01", toMonth: "2027-01" }).accounts[0].net, 600);
  assert.equal(pay.summarizeReporting(items, 2027).groups[0].amount, 600);
});

test("one deposit for several sales is one credit, net of fees", () => {
  const cod = (id, over) => saved(id, [row({ method: "COD", fee: 10, bank_deposit_id: "D", ...over })]);
  const [summary] = pay.summarizeAccounts([cod("o1"), cod("o2"), cod("o3")], DEC).accounts;
  assert.deepEqual([summary.credits, summary.payments, summary.gross, summary.fee, summary.net], [1, 3, 3000, 30, 2970]);
  const same = saved("o1", [row({ bank_deposit_id: "D" }), row({ id: "p2", bank_deposit_id: "D" })]);
  assert.equal(pay.summarizeAccounts([same], DEC).accounts[0].credits, 1);
  // Members that disagree on the date are not hidden inside one credit.
  assert.equal(pay.summarizeAccounts([cod("o1"), cod("o2", { received_date: "2026-12-02" })], DEC).accounts[0].credits, 2);
  assert.equal(pay.summarizeAccounts([saved("o1", [row({ fee: 1000 })])], DEC).accounts[0].credits, 0);
});

test("reporting counts every card payment at its full amount", () => {
  const card = (id) => saved(id, [row({ method: "CREDIT_CARD", fee: 30, bank_deposit_id: "D" })]);
  const items = [card("o1"), card("o2"), card("o3")];
  const [summary] = pay.summarizeAccounts(items, DEC).accounts;
  assert.deepEqual([summary.credits, summary.net], [1, 2910]);
  const [group] = pay.summarizeReporting(items, 2026).groups;
  assert.deepEqual([group.count, group.amount], [3, 3000]);
  const [mixed] = pay.summarizeReporting([...items, saved("o4", [row({ method: "COD", fee: 100, bank_deposit_id: "D" })])], 2026).groups;
  assert.deepEqual([mixed.count, mixed.amount], [4, 3900]);
});

test("reporting groups by bank and holder, not by account", () => {
  const groups = (...accounts) => pay.summarizeReporting(
    accounts.map((over, index) => saved(`o${index}`, [row({ account_id: `A${index}`, account: account(over) })])), 2026).groups;
  assert.equal(groups({}, { name: "กสิกร 2", holder_name: " สมชาย   ใจดี " }).length, 1);
  assert.equal(groups({}, { holder_type: "COMPANY" }).length, 2);
  assert.equal(groups({}, { bank: "SCB" }).length, 2);
  assert.equal(groups({ bank: "OTHER" }, { bank: "OTHER" }).length, 2);
});

test("a corrected account name applies to old payments, and the snapshot is the fallback", () => {
  const items = [saved("o1", [row({ account: account({ holder_name: "พิมพ์ผิด" }) })]), saved("o2", [row()])];
  const current = [{ id: "A", is_active: false, order: 0, ...account({ name: "ชื่อใหม่" }) }];
  assert.equal(pay.summarizeReporting(items, 2026, current).groups.length, 1);
  assert.equal(pay.summarizeReporting(items, 2026, []).groups.length, 2);
  assert.equal(pay.summarizeAccounts(items, DEC, current).accounts[0].account.name, "ชื่อใหม่");
  assert.equal(pay.summarizeAccounts(items, DEC).accounts[0].account.holder_name, "พิมพ์ผิด");
});

test("cancelled sales, cash and unassigned money stay out of the totals", () => {
  const items = [
    saved("o1", [row({ method: "COD", fee: 10, bank_deposit_id: "D" })]),
    saved("o2", [row({ method: "COD", fee: 20, bank_deposit_id: "D" })], "CANCELLED"),
    saved("o3", [cash({ amount: 50 })]), saved("o4", [cash({ amount: 70 })], "CANCELLED"),
    saved("o5", [row({ amount: 80, account_id: null, account: null })]),
    saved("o6", [pending()]), { id: "old", status: "CONFIRMED" },
  ];
  const summary = pay.summarizeAccounts(items, DEC);
  assert.equal(summary.accounts.length, 1);
  assert.deepEqual([summary.accounts[0].credits, summary.accounts[0].net], [1, 990]);
  assert.deepEqual([summary.cash.gross, summary.unassigned.net], [50, 80]);
  assert.deepEqual(summary.cancelled, { bank: { payments: 1, gross: 1000, fee: 20, net: 980 }, cash: { payments: 1, gross: 70, fee: 0, net: 70 } });
  const deposit = pay.listBankCredits(items, DEC).find((credit) => credit.bank_deposit_id === "D");
  assert.deepEqual([deposit.members.length, deposit.cancelledMembers.length], [1, 1]);
  const report = pay.summarizeReporting(items, 2026);
  assert.deepEqual([report.groups[0].count, report.groups[0].amount, report.cancelled.net, report.unassigned.net], [1, 990, 980, 80]);
});

test("pending money ignores cancelled and old sales", () => {
  const summary = pay.summarizePending([saved("o1", [pending({ amount: 700 }), row({ id: "p2" })]), saved("o2", [pending()], "CANCELLED"), { id: "old", status: "CONFIRMED" }]);
  assert.deepEqual([summary.payments, summary.gross, summary.items[0].orderId], [1, 700, "o1"]);
});

test("reporting limits are inclusive", () => {
  const reached = (count, amount) => pay.checkReportingLimits(count, amount).isReached;
  assert.deepEqual([reached(399, 9e6), reached(400, 1_999_999.99), reached(400, 2_000_000)], [false, false, true]);
  assert.deepEqual([reached(2999, 1), reached(3000, 1)], [false, true]);
});

/* ---------- writes ---------- */

const SOLD_AT = new Date(2026, 10, 20, 12);
const PRODUCT = {
  name: "Canon AE-1", slug: "canon-ae-1", sku: "RBC-1", status: "ACTIVE", is_sellable: true, show: true, category_id: "c", category_name: "กล้อง",
  brand_id: "b", brand_name: "Canon", cover_image: "x.jpg", cost_price: 600, sell_price: 1000, condition: 4, images: ["x.jpg"], updated_at: "BEFORE",
};
const sell = (id, payments, over = {}) => orders.confirmSale({
  productId: id, sold_price: 1000, sold_channel: "LINE", sold_at: SOLD_AT, idempotencyKey: `o-${id}`, ...(payments ? { payments } : {}), ...over,
});
const newProduct = (id) => db.seed(`products/${id}`, PRODUCT);
const dump = (skip = () => false) => Object.fromEntries(db.paths().filter((path) => !skip(path)).map((path) => [path, db.read(path)]));
const PAYMENT_KEYS = ["payments", "payment_months", "has_pending_payment", "payments_rev"];
const deposit = (ids, over = {}) => ({
  bankDepositId: "D", accountId: "A", account: account(), receivedDate: "2026-12-10", totalFee: 0,
  targets: ids.map((id) => ({ orderId: `o-${id}`, expectedRev: 1, paymentIds: ["p1"] })), ...over,
});

beforeEach(() => { db.reset(); files.reset(); });

test("a sale without payments writes exactly the document it always did", async () => {
  newProduct("a");
  await sell("a");
  assert.deepEqual(db.read("orders/o-a"), {
    status: "CONFIRMED", product_id: "a", previous_product_status: "ACTIVE", category_id: "c", brand_id: "b", brand_name: "Canon",
    sold_channel: "LINE", sold_price: 1000, sold_yyyymm: "2026-11", cost_price_at_sale: 600, profit: 400,
    sold_at: { __timestamp: SOLD_AT.toISOString() }, created_at: "SERVER_TIME", updated_at: "SERVER_TIME",
    product_snapshot: { sku: "RBC-1", name: "Canon AE-1", slug: "canon-ae-1", cover_image: "x.jpg", category_name: "กล้อง", brand_name: "Canon" },
  });
});

test("payments only add their own fields to the order", async () => {
  newProduct("a");
  await sell("a");
  const before = dump();
  db.reset();
  newProduct("a");
  await sell("a", [row({ amount: 400 }), pending({ id: "p2", amount: 600 })]);
  const after = dump();
  const added = after["orders/o-a"];
  assert.deepEqual(PAYMENT_KEYS.map((key) => key in added), [true, true, true, true]);
  for (const key of PAYMENT_KEYS) delete added[key];
  assert.deepEqual(after, before);
});

test("bad payments stop the sale before anything is written", async () => {
  newProduct("a");
  const before = dump();
  await assert.rejects(sell("a", [row({ amount: 1 })]), /do not match sold price/);
  assert.deepEqual(dump(), before);
});

test("replaying a sale keeps the first payments", async () => {
  newProduct("a");
  await sell("a", [row()]);
  const before = dump();
  assert.equal((await sell("a", [pending()])).applied, false);
  assert.deepEqual(dump(), before);
});

test("undo keeps the payments on the cancelled order and leaves the totals", async () => {
  newProduct("a");
  await sell("a", [row()]);
  const { payments } = db.read("orders/o-a");
  await orders.undoSale("o-a");
  assert.equal(db.read("orders/o-a").status, "CANCELLED");
  assert.deepEqual(db.read("orders/o-a").payments, payments);
  assert.equal(db.read("dashboard_stats/global").total_sales_amount, 0);
  const { items } = await orders.getReceivedPaymentOrders("2026-12", "2026-12");
  const summary = pay.summarizeAccounts(items, DEC);
  assert.deepEqual([summary.accounts.length, summary.cancelled.bank.net], [0, 1000]);
});

test("payments can be added to an old sale and touch nothing else", async () => {
  newProduct("a");
  await sell("a");
  const before = dump();
  await orders.saveOrderPayments({ orderId: "o-a", expectedRev: 0, payments: [cash()] });
  const after = dump();
  assert.equal(after["orders/o-a"].payments_rev, 1);
  for (const key of PAYMENT_KEYS) delete after["orders/o-a"][key];
  assert.deepEqual(after, before);
});

test("a second tab cannot overwrite payments, but a cost edit does not block them", async () => {
  newProduct("a");
  await sell("a", [pending()]);
  db.seed("orders/o-a", { ...db.read("orders/o-a"), cost_price_at_sale: 700, profit: 300, updated_at: "COST EDIT" });
  await orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments: [row()] });
  assert.equal(db.read("orders/o-a").profit, 300);
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments: [cash()] }), /Payments have changed/);
  assert.equal(db.read("orders/o-a").payments[0].method, "TRANSFER");
});

test("an edit that lands during the transaction is noticed", async () => {
  newProduct("a");
  await sell("a", [pending()]);
  db.hooks.beforeCommit = () => orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments: [cash()] });
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments: [row()] }), /Payments have changed/);
  assert.equal(db.read("orders/o-a").payments[0].method, "CASH");
});

test("a sale cancelled during an edit refuses the edit", async () => {
  newProduct("a");
  await sell("a", [pending()]);
  db.hooks.beforeCommit = () => orders.undoSale("o-a");
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments: [row()] }), /Order is not confirmed/);
});

test("one deposit confirms many sales, and a retry changes nothing", async () => {
  for (const id of ["a", "b", "c"]) { newProduct(id); await sell(id, [pending()]); }
  const others = (path) => path.startsWith("orders/") || path.startsWith("dashboard_");
  const before = dump(others);
  const totals = db.read("dashboard_stats/global");
  assert.deepEqual(await orders.confirmBankDeposit(deposit(["c", "a", "b"], { totalFee: 100 })), { bankDepositId: "D", applied: true });
  assert.deepEqual(dump(others), before);
  assert.deepEqual(db.read("dashboard_stats/global"), { ...totals, total_profit_amount: 1100 });
  assert.equal(db.read("dashboard_brand_stats/b").profit_amount, 1100);
  const fees = ["a", "b", "c"].map((id) => db.read(`orders/o-${id}`).payments[0].fee);
  assert.deepEqual(fees, [33.34, 33.33, 33.33]);
  const { payment_months: months, has_pending_payment: isPending, payments_rev: rev } = db.read("orders/o-a");
  assert.deepEqual([months, isPending, rev], [["2026-12"], false, 2]);
  assert.equal((await orders.getPendingPaymentOrders()).items.length, 0);

  const saved = dump();
  assert.equal((await orders.confirmBankDeposit(deposit(["a", "b", "c"], { totalFee: 100 }))).applied, false);
  assert.deepEqual(dump(), saved);
});

/** Every total must equal what the confirmed orders say. */
const checkTotals = () => {
  const confirmed = db.paths().filter((path) => path.startsWith("orders/")).map(db.read).filter((order) => order.status === "CONFIRMED");
  const profit = Math.round(confirmed.reduce((sum, order) => sum + order.profit, 0) * 100) / 100;
  const near = (value) => assert.ok(Math.abs(value - profit) < 0.001, `${value} is not ${profit}`);
  near(db.read("dashboard_stats/global").total_profit_amount);
  near(db.read("dashboard_brand_stats/b").profit_amount);
  for (const order of confirmed) assert.equal(order.profit, pay.calcSaleProfit(order.sold_price, order.cost_price_at_sale, order.payments));
};

test("every method takes a shop-paid fee, which lowers profit but not the money that arrives", async () => {
  for (const [id, payment] of Object.entries({ a: row(), b: pending(), c: row({ method: "CREDIT_CARD" }), d: cash() })) {
    newProduct(id);
    await sell(id, [{ ...payment, extra_cost: 50.25 }]);
    assert.equal(db.read(`orders/o-${id}`).profit, 349.75);
    assert.equal(db.read(`orders/o-${id}`).sold_price, 1000);
    assert.doesNotMatch(JSON.stringify(db.read(`products/${id}`)), /extra_cost|50\.25/);
  }
  checkTotals();
  const summary = pay.summarizeAccounts([{ id: "o-a", ...db.read("orders/o-a") }], DEC);
  assert.equal(summary.accounts[0].net, 1000);
  for (const extra_cost of [-1, NaN, Infinity]) assert.throws(() => build([row({ extra_cost })], 1000), /Invalid extra cost/);
  assert.equal("extra_cost" in build([row({ extra_cost: 0 })], 1000).payments[0], false);
});

test("profit follows a fee through add, change, retry, deposit, removal and undo", async () => {
  newProduct("a");
  await sell("a", [pending()]);
  const edit = (expectedRev, over) => orders.saveOrderPayments({ orderId: "o-a", expectedRev, payments: [pending(over)], previous: db.read("orders/o-a").payments });
  assert.equal((await edit(1, { extra_cost: 100 })).profit, 300);
  checkTotals();
  const stored = dump();
  await edit(1, { extra_cost: 100 });
  assert.deepEqual(dump(), stored);
  await edit(2, { extra_cost: 80.5 });
  checkTotals();
  const target = deposit(["a"], { totalFee: 30 });
  target.targets[0].expectedRev = 3;
  await orders.confirmBankDeposit(target);
  assert.deepEqual([db.read("orders/o-a").profit, db.read("orders/o-a").payments[0].extra_cost], [289.5, 80.5]);
  checkTotals();
  const confirmed = dump();
  assert.equal((await orders.confirmBankDeposit(target)).applied, false);
  assert.deepEqual(dump(), confirmed);
  await edit(4, {});
  assert.equal(db.read("orders/o-a").profit, 400);
  checkTotals();
  await edit(5, { extra_cost: 500 });
  assert.equal(db.read("orders/o-a").profit, -100);
  await orders.undoSale("o-a");
  assert.equal(db.read("dashboard_stats/global").total_profit_amount, 0);
  assert.equal(db.read("dashboard_brand_stats/b").profit_amount, 0);
});

test("confirming a deposit can set the shop-paid fee, and leaves it alone when not sent", async () => {
  for (const id of ["a", "b"]) { newProduct(id); await sell(id, [pending({ extra_cost: id === "a" ? 70 : 0 })]); }
  await orders.confirmBankDeposit(deposit(["a", "b"]));
  const costs = () => ["a", "b"].map((id) => db.read(`orders/o-${id}`).payments[0].extra_cost ?? 0);
  assert.deepEqual(costs(), [70, 0]);
  const again = (rev, totalExtraCost) => { const input = deposit(["a", "b"], { totalExtraCost }); input.targets.forEach((target) => { target.expectedRev = rev; }); return orders.confirmBankDeposit(input); };
  await again(2, 100.01);
  assert.deepEqual(costs(), [50.01, 50]);
  checkTotals();
  const stored = dump();
  assert.equal((await again(2, 100.01)).applied, false);
  assert.deepEqual(dump(), stored);
  await again(3, 0);
  assert.equal("extra_cost" in db.read("orders/o-a").payments[0], false);
  checkTotals();
});

test("a cancel during a fee edit leaves the totals right", async () => {
  newProduct("a");
  await sell("a", [pending()]);
  db.hooks.beforeCommit = () => orders.undoSale("o-a");
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments: [pending({ extra_cost: 90 })] }), /Order is not confirmed/);
  assert.equal(db.read("dashboard_stats/global").total_profit_amount, 0);
});

test("one bad sale stops the whole deposit and is named", async () => {
  for (const id of ["a", "b", "c", "d"]) { newProduct(id); await sell(id, [id === "d" ? row() : pending()]); }
  await orders.saveOrderPayments({ orderId: "o-b", expectedRev: 1, payments: [pending({ fee: 5 })] });
  await orders.undoSale("o-c");
  const before = dump();
  const fails = (ids, message, orderIds) => assert.rejects(orders.confirmBankDeposit(deposit(ids)), (error) => {
    assert.match(error.message, message);
    assert.deepEqual(error.orderIds, orderIds);
    return true;
  });
  await fails(["a", "b"], /Payments have changed/, ["o-b"]);
  await fails(["a", "c"], /Order is not confirmed/, ["o-c"]);
  await fails(["a", "d"], /already received/, ["o-d"]);
  await fails(["a", "gone"], /Order not found/, ["o-gone"]);
  assert.deepEqual(dump(), before);
});

test("a saved deposit can be corrected as a whole, without its cancelled member", async () => {
  for (const id of ["a", "b", "c"]) { newProduct(id); await sell(id, [pending()]); }
  await orders.confirmBankDeposit(deposit(["a", "b", "c"]));
  await orders.undoSale("o-c");
  const again = deposit(["a", "b"], { receivedDate: "2026-12-11", totalFee: 20 });
  again.targets.forEach((target) => { target.expectedRev = 2; });
  assert.equal((await orders.confirmBankDeposit(again)).applied, true);
  const { items } = await orders.getReceivedPaymentOrders("2026-12", "2026-12");
  const summary = pay.summarizeAccounts(items, DEC);
  assert.deepEqual([summary.accounts[0].credits, summary.accounts[0].net, summary.cancelled.bank.net], [1, 1980, 1000]);
});

test("only the chosen payment of a split sale joins the deposit", async () => {
  newProduct("a");
  await sell("a", [cash({ amount: 300 }), pending({ id: "p2", amount: 700 })]);
  const target = (paymentIds) => deposit(["a"], { targets: [{ orderId: "o-a", expectedRev: 1, paymentIds }] });
  await assert.rejects(orders.confirmBankDeposit(target(["p1"])), /already received/);
  await assert.rejects(orders.confirmBankDeposit(target(["nope"])), /Payments have changed/);
  await orders.confirmBankDeposit(target(["p2"]));
  assert.deepEqual(db.read("orders/o-a").payments.map((payment) => payment.bank_deposit_id), [null, "D"]);
});

test("deposit input is checked before any read", async () => {
  const many = Array.from({ length: 51 }, (_, index) => String(index));
  await assert.rejects(orders.confirmBankDeposit(deposit(many)), /Too many orders/);
  await assert.rejects(orders.confirmBankDeposit(deposit([])), /Invalid deposit selection/);
  await assert.rejects(orders.confirmBankDeposit(deposit(["a", "a"])), /Invalid deposit selection/);
  await assert.rejects(orders.confirmBankDeposit(deposit(["a"], { receivedDate: "2026-02-30" })), /Invalid payment date/);
  await assert.rejects(orders.confirmBankDeposit(deposit(["a"], { accountId: "" })), /Invalid bank account/);
});

test("payment data never reaches products", async () => {
  newProduct("a");
  await sell("a", [pending()]);
  await orders.confirmBankDeposit(deposit(["a"]));
  assert.doesNotMatch(JSON.stringify(db.read("products/a")), /payment|account|deposit|กสิกร|1234/);
});

test("payment queries keep to shapes that need no composite index", async () => {
  await orders.getReceivedPaymentOrders("2026-01", "2026-12");
  await orders.getPendingPaymentOrders();
  const shapes = db.queries.map(({ constraints }) => constraints.map(({ kind, field, op }) => [kind, field, op].filter(Boolean).join(" ")));
  assert.deepEqual(shapes, [["where payment_months array-contains-any", "limit"], ["where status ==", "where has_pending_payment ==", "limit"]]);
  await assert.rejects(orders.getReceivedPaymentOrders("2026-02", "2026-01"), /fromMonth must be <= toMonth/);
  await assert.rejects(orders.getReceivedPaymentOrders("2025-01", "2026-01"), /too long/);
});

test("reaching the read limit is reported", async () => {
  for (let index = 0; index < 1000; index += 1) db.seed(`orders/${index}`, { status: "CONFIRMED", has_pending_payment: true });
  assert.equal((await orders.getPendingPaymentOrders()).truncated, true);
  assert.equal((await orders.getReceivedPaymentOrders("2026-12", "2026-12")).truncated, false);
});

test("bank accounts are checked, and bank and holder type cannot change", async () => {
  const id = "new";
  await bankAccounts.createBankAccount(id, { ...account({ name: " กสิกร " }), is_active: true, order: 1 });
  await bankAccounts.updateBankAccount(id, { is_active: false, bank: "SCB", holder_type: "COMPANY" });
  const [stored] = await bankAccounts.getBankAccounts();
  assert.deepEqual([stored.name, stored.bank, stored.holder_type, stored.is_active], ["กสิกร", "KBANK", "PERSONAL", false]);
  for (const over of [{ last4: "12345" }, { last4: "12a4" }, { bank: "toString" }, { name: " " }, { holder_name: "x".repeat(121) }, { holder_type: "X" }]) {
    await assert.rejects(bankAccounts.createBankAccount("bad", { ...account(over), is_active: true, order: 0 }), /Invalid bank account/);
  }
  await assert.rejects(bankAccounts.updateBankAccount("gone", { is_active: true }), /Bank account not found/);
});

test("adding an account again after a lost answer never makes a second one", async () => {
  const input = { ...account(), is_active: true, order: 1 };
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(bankAccounts.createBankAccount("k", input), /connection lost/);
  await bankAccounts.createBankAccount("k", input);
  await bankAccounts.createBankAccount("k", { ...input, name: "ชื่อที่แก้", order: 9 });
  const [stored, ...rest] = await bankAccounts.getBankAccounts();
  assert.deepEqual([stored.name, stored.order, rest.length], ["ชื่อที่แก้", 1, 0]);
  await assert.rejects(bankAccounts.createBankAccount("k", { ...input, bank: "SCB" }), /Bank account already saved/);
  await assert.rejects(bankAccounts.createBankAccount("k", { ...input, holder_type: "COMPANY" }), /Bank account already saved/);

  db.hooks.rerunAfterCommit = true;
  await bankAccounts.createBankAccount("k2", input);
  assert.equal((await bankAccounts.getBankAccounts()).length, 2);
});

/* ---------- payment slips ---------- */

const slip = (name = "somchai 0812345678.png") => new File(["raw"], name, { type: "image/png" });
const slipPaths = (id) => db.read(`orders/o-${id}`).payments.map((payment) => payment.slip_path);
const stored = () => [...files.files.keys()].sort();
const saveSlips = (id, expectedRev, slips) => orders.savePaymentSlips({ orderId: `o-${id}`, expectedRev, slips });

test("a slip is stored as a private path, without the original name or a public link", async () => {
  newProduct("a");
  await sell("a", [row()]);
  const before = dump();
  const fields = await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  const [path] = slipPaths("a");
  assert.match(path, /^payment_slips\/o-a\/\d+_[0-9a-f-]{36}\.jpg$/);
  assert.deepEqual([fields.payments_rev, fields.payments[0].slip_path], [2, path]);
  const { file, metadata } = files.files.get(path);
  assert.deepEqual([file.type, metadata.contentType, await file.text()], ["image/jpeg", "image/jpeg", "1200x2400"]);
  assert.equal(await orders.readPaymentSlip(path), file);
  const after = dump();
  assert.doesNotMatch(JSON.stringify(after), /somchai|0812345678|https?:|token/);
  for (const doc of [before, after]) for (const key of PAYMENT_KEYS) delete doc["orders/o-a"][key];
  assert.deepEqual(after, before);
});

test("a failed upload leaves the finished sale alone, and the slip can be added later", async () => {
  newProduct("a");
  await sell("a", [row({ amount: 400 }), row({ id: "p2", amount: 600 })]);
  const before = dump();
  const both = [{ paymentId: "p1", file: slip() }, { paymentId: "p2", file: slip() }];
  files.fail.upload = (count) => count === 2;
  await assert.rejects(saveSlips("a", 1, both), /upload failed/);
  assert.deepEqual([dump(), stored()], [before, []]);
  files.fail.upload = null;
  await assert.rejects(saveSlips("a", 1, [{ paymentId: "p1", file: slip("broken.heic") }]), /cannot be read/);
  await saveSlips("a", 1, both);
  assert.deepEqual(slipPaths("a").sort(), stored());
});

test("replacing and removing a slip deletes the old file", async () => {
  newProduct("a");
  await sell("a", [row()]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  const [first] = slipPaths("a");
  await saveSlips("a", 2, [{ paymentId: "p1", file: slip() }]);
  assert.notEqual(slipPaths("a")[0], first);
  assert.deepEqual(stored(), slipPaths("a"));
  await saveSlips("a", 3, [{ paymentId: "p1", file: null }]);
  assert.deepEqual([slipPaths("a"), stored()], [[null], []]);
});

test("a slip from an outdated screen is refused and its upload is removed", async () => {
  newProduct("a");
  await sell("a", [row()]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  const kept = slipPaths("a");
  await assert.rejects(saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]), /Payments have changed/);
  await assert.rejects(saveSlips("a", 2, [{ paymentId: "gone", file: slip() }]), /Payments have changed/);
  assert.deepEqual([slipPaths("a"), stored()], [kept, kept]);
});

test("a slip that was saved is never deleted when only the answer was lost", async () => {
  newProduct("a");
  await sell("a", [row()]);
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]), /connection lost/);
  assert.deepEqual(stored(), slipPaths("a"));
  assert.equal(stored().length, 1);

  // Offline afterwards: whether the order uses the file is unknown, so the file stays.
  db.hooks.offline = true;
  await assert.rejects(saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]), /Payments have changed/);
  assert.equal(stored().length, 2);
});

test("payment edits and deposits keep slips, and a removed payment takes its slip along", async () => {
  newProduct("a");
  await sell("a", [pending({ amount: 400 }), pending({ id: "p2", amount: 600 })]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }, { paymentId: "p2", file: slip() }]);
  const [first, second] = slipPaths("a");
  await orders.confirmBankDeposit(deposit([], { targets: [{ orderId: "o-a", expectedRev: 2, paymentIds: ["p1", "p2"] }] }));
  assert.deepEqual(slipPaths("a"), [first, second]);
  await orders.saveOrderPayments({ orderId: "o-a", expectedRev: 3, payments: [row({ slip_path: "payment_slips/other/forged.jpg" })] });
  assert.deepEqual([slipPaths("a"), stored()], [[first], [first]]);
});

const deleteCancelled = (id, path = slipPaths(id)[0]) => orders.deleteCancelledSlip({ orderId: `o-${id}`, paymentId: "p1", path });
test("a cancelled sale keeps its slips: they can be removed, not added", async () => {
  newProduct("a");
  await sell("a", [row()]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  await orders.undoSale("o-a");
  assert.deepEqual(stored(), slipPaths("a"));
  await assert.rejects(saveSlips("a", 2, [{ paymentId: "p1", file: slip() }]), /Order is not confirmed/);
  assert.equal(stored().length, 1);
  await assert.rejects(saveSlips("a", 2, [{ paymentId: "p1", file: null }]), /Order is not confirmed/);
  await deleteCancelled("a");
  assert.deepEqual([slipPaths("a"), stored(), db.read("orders/o-a").status], [[null], [], "CANCELLED"]);
});

test("old unused files of the same order are cleaned up, recent ones and other orders are not", async () => {
  newProduct("a");
  await sell("a", [row()]);
  const old = `${Date.now() - 25 * 60 * 60 * 1000}_x.jpg`;
  const recent = `payment_slips/o-a/${Date.now() - 60 * 1000}_x.jpg`;
  for (const path of [`payment_slips/o-a/${old}`, recent, `payment_slips/o-b/${old}`]) files.files.set(path, {});
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  assert.deepEqual(stored(), [...slipPaths("a"), recent, `payment_slips/o-b/${old}`].sort());
});

test("a failed delete does not fail a save that already went through", async () => {
  newProduct("a");
  await sell("a", [row()]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  files.fail.delete = true;
  assert.equal((await saveSlips("a", 2, [{ paymentId: "p1", file: null }])).payments[0].slip_path, null);
  await orders.saveOrderPayments({ orderId: "o-a", expectedRev: 3, payments: [cash()] });
});

test("only slip paths can be opened, and products never get slip data", async () => {
  await assert.rejects(async () => orders.readPaymentSlip("products/a/x.webp"), /Slip not found/);
  newProduct("a");
  await sell("a", [row()]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  assert.doesNotMatch(JSON.stringify(db.read("products/a")), /slip/);
});

/* ---------- payment form ---------- */

const form = await import("../../app/utils/paymentForm.ts");
const record = (id, over = {}) => ({ id, ...account(), is_active: true, order: 0, ...over });
const formErrors = (rows, price, over = {}) => form.validatePayments(rows, price, { baseDate: TODAY, today: TODAY, ...over });

test("a payment can leave its deposit without moving the date, and the flag is not stored", () => {
  const previous = [{ ...row(), bank_deposit_id: "D", slip_path: "payment_slips/o/1.jpg" }];
  const [payment] = build([row({ leaves_deposit: true })], 1000, { previous }).payments;
  assert.equal(payment.bank_deposit_id, null);
  assert.equal(payment.slip_path, "payment_slips/o/1.jpg");
  assert.equal("leaves_deposit" in payment, false);
});

test("the reporting level warns at 80% of either condition", () => {
  assert.equal(pay.getReportingLevel(0, 0), "empty");
  assert.equal(pay.getReportingLevel(319, 1_990_000), "below");
  assert.equal(pay.getReportingLevel(320, 1_599_999), "below");
  assert.equal(pay.getReportingLevel(320, 1_600_000), "near");
  assert.equal(pay.getReportingLevel(2400, 0), "near");
  assert.equal(pay.getReportingLevel(399, 5_000_000), "near");
  assert.equal(pay.getReportingLevel(400, 2_000_000), "reached");
  assert.equal(pay.getReportingLevel(3000, 1), "reached");
  for (const figure of ["3,000", "400", "2,000,000"]) assert.ok(pay.REPORTING_COPY.rule.includes(figure));
});

test("the yearly summary says what is left for either limit", () => {
  assert.equal(pay.describeReporting(0, 0), "");
  assert.equal(pay.describeReporting(49, 1_633_100), "เหลืออีก 351 ครั้งและ 366,900 บาทถึงเกณฑ์");
  assert.equal(pay.describeReporting(412, 1_684_300), "ครบ 400 ครั้งแล้ว เหลืออีก 315,700 บาทถึงเกณฑ์");
  assert.equal(pay.describeReporting(400, 1_999_999.5), "ครบ 400 ครั้งแล้ว เหลืออีก 1 บาทถึงเกณฑ์");
  assert.equal(pay.describeReporting(399, 2_000_000), "ครบ 2,000,000 บาทแล้ว เหลืออีก 1 ครั้งถึงเกณฑ์");
  assert.equal(pay.describeReporting(2400, 500_000), "ครบ 400 ครั้งแล้ว เหลืออีก 1,500,000 บาทถึงเกณฑ์ หรืออีก 600 ครั้งครบ 3,000 ครั้ง");
  assert.equal(pay.describeReporting(400, 2_000_000), "ครบทั้ง 400 ครั้งและ 2,000,000 บาทแล้ว");
  assert.equal(pay.describeReporting(3000, 10), "ครบ 3,000 ครั้งแล้ว ถึงเกณฑ์จากจำนวนครั้งอย่างเดียว");
});

test("a single payment follows the price and the last one takes the rest", () => {
  const single = [form.newPaymentRow()];
  assert.deepEqual(form.calcPayments(single, 24999.99), { amounts: [24999.99], hasInvalid: false, total: 24999.99, difference: 0 });
  assert.deepEqual(form.calcPayments(single, undefined), { amounts: [0], hasInvalid: false, total: 0, difference: 0 });
  const split = [form.newPaymentRow({ amount: "5,000" }), form.newPaymentRow({ method: "COD" })];
  assert.deepEqual(form.calcPayments(split, 25000).amounts, [5000, 20000]);
  assert.equal(split[1].isReceived, false);
  assert.deepEqual(form.calcPayments([form.newPaymentRow({ amount: "0.1" }), form.newPaymentRow({ amount: "0.2" })], 0.3).difference, 0);
  assert.equal(form.calcPayments([form.newPaymentRow({ amount: "23000" })], 25000).difference, 2000);
  assert.equal(form.calcPayments([form.newPaymentRow({ amount: "26000" }), form.newPaymentRow()], 25000).difference, -1000);
});

test("the form explains each wrong field", () => {
  const rows = [form.newPaymentRow({ id: "a", amount: "" }), form.newPaymentRow({ id: "b", date: "2026-12-25", fee: "abc" }), form.newPaymentRow({ id: "c", amount: "10", date: "", fee: "11" })];
  const errors = formErrors(rows, 1000);
  assert.equal(errors.isTotalWrong, false);
  assert.match(errors.rows.a.amount, /ลบก้อนนี้ออก/);
  assert.match(errors.rows.b.date, /ไม่เกินวันนี้/);
  assert.match(errors.rows.b.fee, /เป็นตัวเลข/);
  assert.match(errors.rows.c.date, /กรุณาเลือก/);
  assert.match(errors.rows.c.fee, /ไม่เกินจำนวนเงิน/);
  assert.equal(form.hasPaymentErrors(formErrors([form.newPaymentRow({ amount: "999" })], 1000)), true);
  assert.equal(form.hasPaymentErrors(formErrors([form.newPaymentRow()], 1000)), false);
  // The sale date field shows its own error, but an old sale without a date has no such field.
  assert.equal(form.hasPaymentErrors(formErrors([form.newPaymentRow()], 1000, { baseDate: "", hasBaseDateField: true })), false);
  assert.equal(form.hasPaymentErrors(formErrors([form.newPaymentRow()], 1000, { baseDate: "" })), true);
});

test("a reservation deposit is filled in only when the amount is usable", () => {
  const rows = form.buildDepositRows(5000, 25000, "2026-12-10");
  assert.deepEqual(rows.map(({ amount, date, tag, method }) => [amount, date, tag, method]), [["5000", "2026-12-10", "มัดจำ", "TRANSFER"], [null, null, "ส่วนที่เหลือ", "TRANSFER"]]);
  assert.equal(form.buildDepositRows(5000, 25000, "")[0].date, "");
  for (const deposit of [null, 0, -1, NaN, "5000", 25000, 30000]) assert.equal(form.buildDepositRows(deposit, 25000, "2026-12-10"), null);
  assert.equal(form.buildDepositRows(5000, null, "2026-12-10"), null);
});

test("form rows become valid order payments, and labels are never stored", () => {
  const accounts = [record("A"), record("B", { name: "รับ COD", last4: "2264" })];
  const rows = [form.newPaymentRow({ amount: "5000", date: "2026-12-10", tag: "มัดจำ", isDateGuess: true }), form.newPaymentRow({ method: "COD", accountId: "B" }), form.newPaymentRow({ method: "CASH", amount: "100", accountId: "A", fee: "5" })];
  const inputs = form.toPaymentInputs(rows, 25000, TODAY, accounts, (item) => item.accountId ?? "A");
  const { payments } = build(inputs, 25000);
  assert.deepEqual(payments.map(({ amount, account_id, received_date, fee }) => [amount, account_id, received_date, fee]),
    [[5000, "A", "2026-12-10", 0], [19900, "B", null, 0], [100, null, TODAY, 0]]);
  assert.deepEqual(Object.keys(payments[0]).sort(), ["account", "account_id", "amount", "bank_deposit_id", "fee", "id", "method", "received_date", "slip_path"]);
  assert.deepEqual(form.toPaymentInputs([form.newPaymentRow()], 0, TODAY, accounts, () => "A"), []);
  // An account that is not loaded cannot be saved, but the copy already on the payment can.
  assert.equal(form.toPaymentInputs([form.newPaymentRow()], 10, TODAY, [], () => "A")[0].account_id, null);
  const kept = form.rowFromPayment({ ...row(), bank_deposit_id: null, slip_path: null });
  assert.deepEqual(form.toPaymentInputs([kept], 1000, TODAY, [], (item) => item.accountId)[0].account, account());
});

test("the default account is the last one used with that method", () => {
  const accounts = [record("A"), record("B"), record("C", { is_active: false })];
  assert.deepEqual(form.getDefaultAccount("TRANSFER", accounts, {}), { id: "A", isReplaced: false });
  assert.deepEqual(form.getDefaultAccount("COD", accounts, { TRANSFER: "A", COD: "B" }), { id: "B", isReplaced: false });
  assert.deepEqual(form.getDefaultAccount("COD", accounts, { TRANSFER: "B" }), { id: "B", isReplaced: false });
  assert.deepEqual(form.getDefaultAccount("TRANSFER", accounts, { TRANSFER: "C" }), { id: "A", isReplaced: true });
  assert.deepEqual(form.getDefaultAccount("TRANSFER", accounts, { TRANSFER: "gone" }), { id: "A", isReplaced: false });
  assert.deepEqual(form.getDefaultAccount("TRANSFER", [], {}), { id: null, isReplaced: false });
});

test("payment summaries for the toast, the sales table and its CSV", () => {
  const accounts = [record("A", { name: "ชื่อใหม่" })];
  const describe = (payments) => form.describeOrderPayments({ payments }, accounts);
  assert.equal(form.summarizeSavedPayments([row()]), "โอน · กสิกร ร้าน ••1234");
  assert.equal(form.summarizeSavedPayments([row(), pending({ id: "p2", amount: 20000 })]), "แบ่ง 2 ก้อน · รอเงินเข้า 20,000 บาท");
  assert.equal(form.summarizeSavedPayments([row({ account_id: null, account: null })]), "โอน · ยังไม่ระบุบัญชี");
  assert.equal(form.summarizeSavedPayments([]), "");
  assert.equal(describe([row()]).text, "โอน · ชื่อใหม่");
  assert.deepEqual(describe([row({ slip_path: "x" }), pending({ id: "p2" }), cash({ id: "p3" })]).csv, ["โอน + COD + เงินสด", "ชื่อใหม่ ••1234", "รอเงินเข้า", "1/2"]);
  assert.deepEqual(describe([cash()]).csv, ["เงินสด", "", "เข้าแล้ว", "ไม่มี"]);
  assert.equal(describe(undefined).text, "ยังไม่ระบุ");
});

test("a blocked slip is not reported as a lost connection", () => {
  const blocked = form.describeSlipReadError({ code: "storage/retry-limit-exceeded" }, true);
  assert.doesNotMatch(blocked, /อินเทอร์เน็ต/);
  assert.match(blocked, /ผู้ดูแลระบบ/);
  assert.match(form.describeSlipReadError(new Error("timeout"), false), /ไม่ได้ต่ออินเทอร์เน็ต/);
  assert.match(form.describeSlipReadError({ code: "storage/object-not-found" }, true), /ไม่พบ/);
});

test("getOrder reads the saved order and refuses a missing one", async () => {
  db.reset();
  db.seed("orders/one", { status: "CANCELLED", payments_rev: 3 });
  assert.deepEqual(await orders.getOrder("one"), { id: "one", status: "CANCELLED", payments_rev: 3 });
  await assert.rejects(orders.getOrder("none"), /Order not found/);
});

/* ---------- compared with what was really saved ---------- */

test("an open form only follows its own edit, never someone else's", () => {
  const part = (over) => row({ bank_deposit_id: "D", slip_path: null, ...over });
  const order = (payments_rev, payments = [part({ amount: 900 }), cash({ id: "c", amount: 100 })], status = "CONFIRMED") => ({ payments_rev, payments, status });
  const old = order(3);
  const corrected = [part({ amount: 900, fee: 7, account_id: "B", received_date: "2026-12-03" }), cash({ id: "c", amount: 100 })];
  assert.equal(form.checkFreshOrder(old, order(3)), "");
  assert.equal(form.checkFreshOrder(old, order(4)), "changed");
  assert.equal(form.checkFreshOrder(old, order(3), "D"), "");
  assert.equal(form.checkFreshOrder(old, order(4, corrected), "D"), "");
  assert.equal(form.checkFreshOrder(old, order(5, corrected), "D"), "changed");
  assert.equal(form.checkFreshOrder(old, order(4, corrected), "other"), "changed");
  assert.equal(form.checkFreshOrder(old, undefined, "D"), "changed");
  assert.equal(form.checkFreshOrder(old, order(4, corrected, "CANCELLED"), "D"), "cancelled");
  // One revision ahead, but somebody else touched more than the credit.
  for (const payments of [
    [corrected[0]], [...corrected].reverse(), [{ ...corrected[0], amount: 800 }, { ...corrected[1], amount: 200 }], [{ ...corrected[0], slip_path: "payment_slips/x" }, corrected[1]],
    [corrected[0], { ...corrected[1], received_date: "2026-12-04" }], [{ ...corrected[0], bank_deposit_id: null }, corrected[1]],
  ]) assert.equal(form.checkFreshOrder(old, order(4, payments), "D"), "changed", JSON.stringify(payments));
});

const SENT = { price: 1000, soldAt: new Date(2026, 11, 24, 12), channel: "LINE", payments: [row({ amount: 400 }), row({ id: "p2", amount: 600 })], slips: [{ paymentId: "p1", file: slip() }, { paymentId: "p2", file: slip() }] };
const SAVED = { sold_price: 1000, sold_at: new Date(2026, 11, 24, 12), sold_channel: "LINE", payments: [row({ amount: 400, slip_path: null }), row({ id: "p2", amount: 600, slip_path: null })] };
const match = (sent = {}, savedOrder = {}) => {
  const result = form.matchSavedSale({ ...SENT, ...sent }, { ...SAVED, ...savedOrder });
  return [result.isSame, result.slips.map(({ paymentId }) => paymentId), result.skippedSlips];
};

test("a slip goes only to the payment it was chosen for, as that payment was saved", () => {
  assert.deepEqual(match(), [true, ["p1", "p2"], 0]);
  // Amounts moved between the parts, a part added or removed, a method changed after the first try.
  assert.deepEqual(match({ payments: [row({ amount: 300 }), row({ id: "p2", amount: 700 })] }), [false, [], 2]);
  assert.deepEqual(match({}, { payments: [row({ amount: 1000 })] }), [false, [], 2]);
  assert.deepEqual(match({ payments: [row({ amount: 400 })], slips: SENT.slips.slice(0, 1) }), [false, ["p1"], 0]);
  assert.deepEqual(match({ payments: [row({ amount: 400, method: "COD" }), SENT.payments[1]] }), [false, ["p2"], 1]);
  assert.deepEqual(match({}, { payments: [cash({ amount: 400 }), SAVED.payments[1]] }), [false, ["p2"], 1]);
  // A slip that is already there stays, and an account filled in later does not change whose slip it is.
  assert.deepEqual(match({}, { payments: [row({ amount: 400, slip_path: "x" }), SAVED.payments[1]] }), [true, ["p2"], 1]);
  assert.deepEqual(match({}, { payments: SAVED.payments.map((payment) => ({ ...payment, account_id: null })) }), [false, ["p1", "p2"], 0]);
});

test("any edit after the first try is noticed", () => {
  for (const sent of [{ price: 900 }, { channel: "Facebook" }, { soldAt: new Date(2026, 11, 23, 12) }, { payments: [row({ amount: 400, received_date: null }), SENT.payments[1]] }, { payments: [row({ amount: 400, fee: 5 }), SENT.payments[1]] }]) {
    assert.equal(match(sent)[0], false, JSON.stringify(sent));
  }
  assert.deepEqual(match({ price: 0, payments: [], slips: [] }, { sold_price: 0, payments: [] }), [true, [], 0]);
});

test("a sale pressed again after a lost answer is the same sale, with its first values", async () => {
  newProduct("a");
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(sell("a", [row()]), /connection lost/);
  const before = dump();
  const again = await sell("a", [row({ amount: 900 })], { sold_price: 900 });
  assert.deepEqual([again.orderId, again.applied], ["o-a", false]);
  assert.deepEqual(dump(), before);
  const order = await orders.getOrder("o-a");
  assert.deepEqual([order.sold_price, order.payments[0].amount, order.payments_rev, order.status], [1000, 1000, 1, "CONFIRMED"]);
  // The SDK itself can run the transaction again after a commit whose answer was lost.
  newProduct("b");
  db.hooks.rerunAfterCommit = true;
  assert.equal((await sell("b", [row()])).applied, false);
  // Without a shared key the second press is refused.
  await assert.rejects(sell("b", [row()], { idempotencyKey: "other" }), /not sellable|already sold/);
});

test("a slip saved with a lost answer is recognised, another device's slip is not", async () => {
  newProduct("a");
  await sell("a", [row({ amount: 400 }), row({ id: "p2", amount: 600 })]);
  const mine = [{ paymentId: "p1", file: slip(), uploadKey: "11111111-aaaa" }, { paymentId: "p2", file: null }];
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(saveSlips("a", 1, mine), /connection lost/);
  await new Promise((resolve) => { setTimeout(resolve, 5); }); // the file name also holds the time
  await assert.rejects(saveSlips("a", 1, mine), /Payments have changed/);
  const order = await orders.getOrder("o-a");
  assert.equal(form.areSlipsSaved(order, 1, mine), true);
  assert.deepEqual(stored(), [order.payments[0].slip_path]);

  assert.equal(form.areSlipsSaved(order, 0, mine), false);
  assert.equal(form.areSlipsSaved({ ...order, payments_rev: 3 }, 1, mine), false);
  assert.equal(form.areSlipsSaved(order, 1, [{ ...mine[0], uploadKey: "22222222-bbbb" }]), false);
  assert.equal(form.areSlipsSaved(order, 1, [{ paymentId: "p1", file: null }]), false);
  assert.equal(form.areSlipsSaved(order, 1, [{ paymentId: "gone", file: null }]), false);
});

test("the SDK running a slip save again after its commit is still one success", async () => {
  newProduct("a");
  await sell("a", [row()]);
  db.hooks.rerunAfterCommit = true;
  assert.equal((await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }])).payments_rev, 2);
  assert.deepEqual(stored(), slipPaths("a"));
  // A removal deletes the file too, although the second run no longer sees its path.
  db.hooks.rerunAfterCommit = true;
  assert.equal((await saveSlips("a", 2, [{ paymentId: "p1", file: null }])).payments_rev, 3);
  assert.deepEqual([slipPaths("a"), stored()], [[null], []]);
});

test("an old tab cannot undo a split made elsewhere while correcting the shared deposit", async () => {
  for (const id of ["a", "b"]) { newProduct(id); await sell(id, [pending()]); }
  await orders.confirmBankDeposit(deposit(["a", "b"]));
  const oldTab = await orders.getOrder("o-a");
  // Another device: 1,000 COD becomes 900 COD in the same credit and 100 cash.
  await orders.saveOrderPayments({ orderId: "o-a", expectedRev: 2, payments: [{ ...oldTab.payments[0], amount: 900 }, cash({ id: "cash", amount: 100, received_date: "2026-12-10" })] });
  const fresh = await orders.getOrder("o-a");
  assert.equal(form.checkFreshOrder(oldTab, fresh), "changed");
  await orders.confirmBankDeposit(deposit([], { receivedDate: "2026-12-11", targets: [{ orderId: "o-a", expectedRev: 3, paymentIds: ["p1"] }, { orderId: "o-b", expectedRev: 2, paymentIds: ["p1"] }] }));
  assert.equal(form.checkFreshOrder(oldTab, await orders.getOrder("o-a"), "D"), "changed");
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: oldTab.payments_rev, payments: oldTab.payments }), /Payments have changed/);
  assert.deepEqual((await orders.getOrder("o-a")).payments.map(({ method, amount }) => [method, amount]), [["COD", 900], ["CASH", 100]]);
});

test("cancelled sales with a slip are found, even when no money arrived", async () => {
  for (const id of ["a", "b", "c", "d"]) { newProduct(id); await sell(id, id === "c" ? undefined : id === "b" ? [row()] : [pending()]); }
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  for (const id of ["a", "b", "c"]) await orders.undoSale(`o-${id}`);
  const { items, truncated } = await orders.getCancelledPaymentOrders();
  assert.deepEqual([items.map(({ id }) => id), truncated], [["o-a", "o-b"], false]);
  assert.deepEqual(db.queries.at(-1).constraints.map(({ kind, field }) => [kind, field].filter(Boolean).join(" ")), ["where status", "limit"]);
  await deleteCancelled("a");
  assert.deepEqual(stored(), []);
});

test("money is read strictly, so a half-typed or odd number is never guessed", () => {
  for (const [text, value] of [["5000", 5000], ["5,000", 5000], [" 1,234,567.50 ", 1234567.5], ["0.1", 0.1], ["12.", 12], ["๕,๐๐๐.๒๕", 5000.25]]) assert.equal(form.parseMoney(text), value, text);
  for (const text of ["0x10", "1e3", "5,00", "5,0000", "50,00,000", ",500", "1.2.3", "1.234", "5 000", "-5", "+5", ".5", "abc", "Infinity"]) assert.ok(Number.isNaN(form.parseMoney(text)), text);
  for (const text of ["", "  ", null, undefined]) assert.equal(form.parseMoney(text), undefined);
});

test("the total is not called complete while a part cannot be read", () => {
  const total = (amounts, price = 1000) => form.calcPayments(amounts.map((amount) => form.newPaymentRow({ amount })), price).hasInvalid;
  assert.deepEqual([total(["5,00", null]), total(["", null]), total(["1000", null]), total(["400", "600"]), total([null]), total(["400", null])], [true, true, true, false, false, false]);
  const messages = (amount) => { const item = form.newPaymentRow({ amount }); return formErrors([item, form.newPaymentRow()], 1000).rows[item.id]?.amount; };
  assert.match(messages("5,00"), /ใส่เป็นตัวเลข/);
  assert.match(messages("99999999999999999"), /สูงเกิน/);
  assert.match(messages(""), /ลบก้อนนี้ออก/);
  assert.match(formErrors([form.newPaymentRow({ id: "x", amount: "1e3" })], 1000).rows.x.amount, /ใส่เป็นตัวเลข/);
});

test("the SDK running a payment save again after its commit is still one success, and a removed part takes its slip", async () => {
  newProduct("a");
  await sell("a", [row({ amount: 400 }), row({ id: "p2", amount: 600 })]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }, { paymentId: "p2", file: slip() }]);
  const [kept] = slipPaths("a");
  const merged = { orderId: "o-a", expectedRev: 2, payments: [row()], previous: db.read("orders/o-a").payments };
  db.hooks.rerunAfterCommit = true;
  const fields = await orders.saveOrderPayments(merged);
  assert.deepEqual([fields.payments_rev, fields.payments.length, fields.payments[0].slip_path], [3, 1, kept]);
  assert.equal(db.read("orders/o-a").payments_rev, 3);
  assert.deepEqual(stored(), [kept]);
  // Firestore does not keep the order of keys inside a map.
  const order = db.read("orders/o-a");
  db.seed("orders/o-a", { ...order, payments: order.payments.map((payment) => Object.fromEntries(Object.entries(payment).reverse())) });
  assert.equal((await orders.saveOrderPayments(merged)).payments_rev, 3);
});

test("a removed part takes its slip even when the answer never came", async () => {
  newProduct("a");
  await sell("a", [row({ amount: 400 }), row({ id: "p2", amount: 600 })]);
  await saveSlips("a", 1, [{ paymentId: "p2", file: slip() }]);
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: 2, payments: [row()] }), /connection lost/);
  assert.deepEqual([stored(), slipPaths("a")], [[], [null]]);
  // A save that never went through keeps the file.
  await saveSlips("a", 3, [{ paymentId: "p1", file: slip() }]);
  db.hooks.beforeCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(orders.saveOrderPayments({ orderId: "o-a", expectedRev: 4, payments: [row({ id: "new" })] }), /connection lost/);
  assert.deepEqual(stored(), slipPaths("a"));
});

test("another device's save one revision ahead is still a conflict", async () => {
  const mine = { orderId: "o-a", expectedRev: 1, payments: [row()] };
  const others = { amount: [row({ amount: 900 }), cash({ id: "c", amount: 100 })], id: [row({ id: "x" })], method: [row({ method: "CREDIT_CARD" })], fee: [row({ fee: 5 })], date: [row({ received_date: "2026-12-02" })], account: [row({ account_id: "B" })] };
  for (const [name, payments] of Object.entries(others)) {
    db.reset();
    newProduct("a");
    await sell("a", [row()]);
    await orders.saveOrderPayments({ orderId: "o-a", expectedRev: 1, payments });
    const before = db.read("orders/o-a");
    await assert.rejects(orders.saveOrderPayments(mine), /Payments have changed/, name);
    assert.deepEqual(db.read("orders/o-a"), before, name);
  }
});

test("a payment form left open never takes over a slip saved on another device", async () => {
  for (const before of [[], [slip()]]) {
    db.reset();
    files.files.clear();
    newProduct("a");
    await sell("a", [row()]);
    if (before.length) await saveSlips("a", 1, [{ paymentId: "p1", file: before[0] }]);
    const opened = db.read("orders/o-a");
    await saveSlips("a", opened.payments_rev, [{ paymentId: "p1", file: slip() }]);
    const theirs = slipPaths("a");
    // The payments themselves are unchanged, so only the slip tells the two saves apart.
    const mine = { orderId: "o-a", expectedRev: opened.payments_rev, payments: [row()], previous: opened.payments };
    await assert.rejects(orders.saveOrderPayments(mine), /Payments have changed/);
    assert.deepEqual([slipPaths("a"), stored()], [theirs, theirs]);
  }
});

test("the slip of a cancelled sale stays reachable until its file is really gone", async (t) => {
  newProduct("a");
  await sell("a", [row()]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  const [path] = slipPaths("a");
  await assert.rejects(deleteCancelled("a"), /Payments have changed/); // an active sale goes another way
  await orders.undoSale("o-a");

  files.fail.delete = true;
  await assert.rejects(deleteCancelled("a"), /delete failed/);
  assert.deepEqual([slipPaths("a"), stored()], [[path], [path]]);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  files.fail.delete = "hang";
  const waiting = assert.rejects(deleteCancelled("a"), /timed out/);
  await new Promise((resolve) => { setImmediate(resolve); });
  t.mock.timers.tick(25_000);
  await waiting;
  t.mock.timers.reset();
  assert.deepEqual([slipPaths("a"), stored()], [[path], [path]]);

  files.fail.delete = "lost";
  await assert.rejects(deleteCancelled("a"), /delete failed/);
  assert.deepEqual([slipPaths("a"), stored()], [[path], []]);

  files.fail.delete = false;
  db.hooks.beforeCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(deleteCancelled("a"), /connection lost/);
  assert.deepEqual(slipPaths("a"), [path]);

  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(deleteCancelled("a", path), /connection lost/);
  const fields = await deleteCancelled("a", path);
  assert.deepEqual([fields.payments_rev, fields.payments[0].slip_path, slipPaths("a")], [3, null, [null]]);

  // Running again after the commit is one success, and another path is refused.
  newProduct("b");
  await sell("b", [row()]);
  await saveSlips("b", 1, [{ paymentId: "p1", file: slip() }]);
  await orders.undoSale("o-b");
  await assert.rejects(deleteCancelled("b", "payment_slips/o-b/1_x.jpg"), /Payments have changed/);
  assert.deepEqual(stored(), slipPaths("b"));
  // A path of another order is never deleted, even when this order has no slip left.
  await assert.rejects(deleteCancelled("a", slipPaths("b")[0]), /Slip not found/);
  assert.deepEqual(stored(), slipPaths("b"));
  db.hooks.rerunAfterCommit = true;
  assert.equal((await deleteCancelled("b")).payments_rev, 3);
});

test("the second press after a lost answer is recognised when correcting a deposit", async () => {
  for (const id of ["a", "b"]) { newProduct(id); await sell(id, [pending({ amount: 900 }), cash({ id: "c", amount: 100 })]); }
  await orders.confirmBankDeposit(deposit(["a", "b"]));
  const open = await orders.getOrder("o-a");
  const again = deposit([], { receivedDate: "2026-12-11", totalFee: 30, targets: ["a", "b"].map((id) => ({ orderId: `o-${id}`, expectedRev: 2, paymentIds: ["p1"] })) });
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(orders.confirmBankDeposit(again), /connection lost/);
  assert.equal((await orders.confirmBankDeposit(again)).applied, false);
  const fresh = await orders.getOrder("o-a");
  assert.deepEqual([fresh.payments_rev, form.checkFreshOrder(open, fresh, "D")], [3, ""]);
  // Another device's correction in between is a conflict.
  await assert.rejects(orders.confirmBankDeposit({ ...again, totalFee: 40 }), /Payments have changed/);
});

test("the owner's second press after a lost answer saves payments once", async () => {
  newProduct("a");
  await sell("a", [row()]);
  const edit = { orderId: "o-a", expectedRev: 1, payments: [row({ amount: 400, received_date: "2026-12-05" }), cash({ id: "c", amount: 600 })] };
  db.hooks.afterCommit = () => { throw new Error("connection lost"); };
  await assert.rejects(orders.saveOrderPayments(edit), /connection lost/);
  assert.equal((await orders.saveOrderPayments(edit)).payments_rev, 2);
  assert.equal(db.read("orders/o-a").payments_rev, 2);
});

test("card instalments are stored only for a card, in 3, 6 or 10 months", async () => {
  const card = (over = {}) => row({ method: "CREDIT_CARD", received_date: null, ...over });
  assert.equal(build([card({ installment_months: 6 })], 1000).payments[0].installment_months, 6);
  // Nothing is added to a payment without instalments.
  for (const payment of [card(), card({ installment_months: null }), row()]) assert.equal("installment_months" in build([payment], 1000).payments[0], false);
  for (const bad of [card({ installment_months: 4 }), card({ installment_months: "6" }), row({ installment_months: 6 }), pending({ installment_months: 3 })]) {
    assert.throws(() => build([bad], 1000), /Invalid installment/);
  }

  newProduct("a");
  await sell("a", [card({ installment_months: 10 })]);
  await saveSlips("a", 1, [{ paymentId: "p1", file: slip() }]);
  await orders.confirmBankDeposit(deposit(["a"], { targets: [{ orderId: "o-a", expectedRev: 2, paymentIds: ["p1"] }] }));
  const saved = db.read("orders/o-a");
  assert.deepEqual([saved.payments[0].installment_months, saved.sold_price, saved.payments[0].amount], [10, 1000, 1000]);

  // Changing only the months is a real change, also against another device.
  const edit = { orderId: "o-a", expectedRev: 3, payments: [{ ...saved.payments[0], installment_months: 3 }], previous: saved.payments };
  await orders.saveOrderPayments(edit);
  assert.equal(db.read("orders/o-a").payments[0].installment_months, 3);
  await assert.rejects(orders.saveOrderPayments({ ...edit, payments: [{ ...saved.payments[0], installment_months: 6 }] }), /Payments have changed/);
});

test("the form keeps the months for a card and drops them for other methods", () => {
  const item = form.newPaymentRow({ method: "CREDIT_CARD", installment: 6 });
  const inputs = (rows) => form.toPaymentInputs(rows, 1000, TODAY, [], () => null);
  assert.equal(inputs([item])[0].installment_months, 6);
  assert.equal("installment_months" in inputs([{ ...item, method: "TRANSFER" }])[0], false);
  const [payment] = build(inputs([item]), 1000).payments;
  assert.equal(form.rowFromPayment(payment).installment, 6);
  assert.match(form.describeOrderPayments({ payments: [payment] }).text, /^บัตรเครดิต ผ่อน 6 เดือน · /);
  assert.equal(form.describeOrderPayments({ payments: [payment] }).csv[0], "บัตรเครดิต ผ่อน 6 เดือน");
  assert.match(form.summarizeSavedPayments([payment]), /^บัตรเครดิต ผ่อน 6 เดือน · .* · รอเงินเข้า$/);
  const sale = { price: 1000, soldAt: new Date(2026, 11, 1), channel: "LINE", slips: [] };
  const saved = { sold_price: 1000, sold_at: sale.soldAt, sold_channel: "LINE", payments: [payment] };
  assert.equal(form.matchSavedSale({ ...sale, payments: inputs([item]) }, saved).isSame, true);
  assert.equal(form.matchSavedSale({ ...sale, payments: inputs([{ ...item, installment: 3 }]) }, saved).isSame, false);
});

test("every bank offered in the form is accepted by the security rules", async () => {
  const { readFile } = await import("node:fs/promises");
  const rules = await readFile(new URL("../../firestore.rules", import.meta.url), "utf8");
  const codes = [.../data\.bank in \[([^\]]+)\]/.exec(rules)[1].matchAll(/'(\w+)'/g)].map(([, code]) => code);
  assert.deepEqual(codes.sort(), Object.keys(pay.BANK_LABELS).sort());
  assert.ok(codes.includes("CLICX"));
});
