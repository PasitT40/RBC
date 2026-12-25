// Backoffice helpers that decide what the owner and customers see. No Firebase here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

// Nuxt files import each other without an extension, which plain Node does not resolve.
registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
});

const sales = await import("../../app/utils/salesPeriod.ts");
const state = await import("../../app/utils/productState.ts");
const { buildPostText, buildProductUrl } = await import("../../app/utils/postText.ts");
const draft = await import("../../app/utils/productDraft.ts");
const { buildSaleSummary } = await import("../../app/utils/saleSummary.ts");
const { toCsv } = await import("../../app/utils/csv.ts");

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h);
const order = (y, m, d, price = 100, profit = 10) => ({
  sold_yyyymm: `${y}-${String(m).padStart(2, "0")}`, sold_at: d ? at(y, m, d) : undefined, sold_price: price, profit, cost_price_at_sale: price - profit,
});

test("period windows cross the year and clamp to short months", () => {
  assert.deepEqual(sales.getPeriodWindow("month", at(2026, 1, 15)), { fromMonth: "2026-01", toMonth: "2026-01", previousFromMonth: "2025-12", previousToMonth: "2025-12", previousCutDay: 15 });
  assert.equal(sales.getPeriodWindow("month", at(2026, 3, 31)).previousCutDay, 28);
  assert.equal(sales.getPeriodWindow("month", at(2028, 3, 31)).previousCutDay, 29);
  const quarter = sales.getPeriodWindow("3m", at(2026, 1, 10));
  assert.deepEqual([quarter.fromMonth, quarter.toMonth, quarter.previousFromMonth, quarter.previousToMonth], ["2025-11", "2026-01", "2025-08", "2025-10"]);
  const year = sales.getPeriodWindow("year", at(2026, 12, 24));
  assert.deepEqual([year.fromMonth, year.previousFromMonth, year.previousToMonth, year.previousCutDay], ["2026-01", "2025-01", "2025-12", 24]);
});

test("loads enough months for the chart and the previous period", () => {
  assert.equal(sales.getFirstMonthToLoad("month", at(2026, 12, 24)), "2026-01");
  assert.equal(sales.getFirstMonthToLoad("year", at(2026, 12, 24)), "2025-01");
  assert.equal(sales.getFirstMonthToLoad("year", at(2026, 1, 5)), "2025-01");
  assert.equal(sales.getFirstMonthToLoad("all", at(2026, 1, 5)), "2025-02");
});

test("today's sale counts before noon and the previous month stops at the same day", () => {
  const now = at(2026, 12, 24, 8);
  const window = sales.getPeriodWindow("month", now);
  const orders = [order(2026, 12, 24), order(2026, 11, 24), order(2026, 11, 25), order(2026, 11, 0), order(2026, 10, 1)];
  assert.equal(sales.ordersInPeriod(orders, window).length, 1);
  const previous = sales.ordersInPreviousPeriod(orders, window);
  assert.equal(previous.items.length, 1);
  assert.equal(previous.undated, 1);
});

test("no percentage against zero or a loss", () => {
  assert.deepEqual(sales.compareAmounts(100, 0), { difference: 100, percent: null });
  assert.deepEqual(sales.compareAmounts(100, -50), { difference: 150, percent: null });
  assert.deepEqual(sales.compareAmounts(150, 100), { difference: 50, percent: 50 });
});

test("groups by month and brand, ignoring months outside the chart", () => {
  const orders = [{ ...order(2026, 12, 1, 300), brand_id: "c", brand_name: "Canon" }, { ...order(2026, 1, 1, 50), brand_id: "n" }, { ...order(2025, 12, 1), brand_id: "c", brand_name: "Canon" }];
  const months = sales.groupByMonth(orders, at(2026, 12, 24));
  assert.equal(months.length, 12);
  assert.deepEqual([months[0].month, months[0].sales, months[11].month, months[11].sales], ["2026-01", 50, "2026-12", 300]);
  assert.deepEqual(sales.groupByBrand(orders), [{ label: "Canon", qty: 2, amount: 400 }, { label: "n", qty: 1, amount: 50 }]);
});

test("product state handles old documents", () => {
  const now = at(2026, 12, 24).getTime();
  assert.equal(state.getDisplayStatus({}), "ACTIVE");
  assert.equal(state.getDisplayStatus({ is_deleted: true, status: "ACTIVE" }), "DELETED");
  assert.equal(state.getStockAgeDays({}, now), null);
  assert.equal(state.isStockOlderThan({ created_at: new Date(now - 90 * 864e5) }, 90, now), false);
  assert.equal(state.isStockOlderThan({ created_at: new Date(now - 91 * 864e5) }, 90, now), true);
  assert.equal(state.isStockOlderThan({ status: "SOLD", created_at: new Date(0) }, 90, now), false);
  assert.equal(state.isHiddenInStock({ status: "SOLD", show: false }), false);
  assert.equal(state.isHiddenInStock({ show: false }), true);
});

test("post text never contains private fields and skips blanks", () => {
  const text = buildPostText({
    name: "Canon AE-1", slug: "canon-ae-1", sell_price: 5900, condition: 4.5, shutter: "12500", defect_detail: "ไม่มีตำหนิ", free_gift_detail: " ", show: true,
    cost_price: 987654, reservation_id: "LEAK", customer_name: "LEAK", sold_price: 876543,
  }, "https://shop.example/");
  assert.doesNotMatch(text, /987654|876543|LEAK|ของแถม/);
  assert.match(text, /^Canon AE-1\nราคา 5,900 บาท\n\nสภาพ 4\.5\/5\nชัตเตอร์ 12,500 ครั้ง/);
  assert.match(text, /https:\/\/shop\.example\/products\/canon-ae-1$/);
  assert.equal(buildPostText({ name: "A" }), "A");
});

test("post link only for products customers can open", () => {
  const base = { slug: "a", show: true };
  assert.equal(buildProductUrl({ ...base, show: false }, "https://x.test"), "");
  assert.equal(buildProductUrl({ ...base, is_deleted: true }, "https://x.test"), "");
  assert.equal(buildProductUrl(base, ""), "");
  assert.equal(buildProductUrl(base, "javascript:alert(1)"), "");
});

test("drafts expire, ignore bad data and are separate per user and database", () => {
  const now = Date.now();
  const raw = (saved_at, values) => JSON.stringify({ saved_at, values });
  assert.equal(draft.parseDraft("{oops", now), null);
  assert.equal(draft.parseDraft(raw(now, { image_files: ["x"], reservation_id: "r" }), now), null);
  assert.equal(draft.parseDraft(raw(now - draft.DRAFT_MAX_AGE_MS - 1, { name: "A" }), now), null);
  assert.deepEqual(draft.parseDraft(raw(now, { name: "A", cost_price: 0, evil: 1 }), now).values, { name: "A", cost_price: 0 });
  assert.notEqual(draft.draftKey("dev", "u"), draft.draftKey("prod", "u"));

  const data = new Map([["rbc-theme", "dark"], [draft.draftKey("dev", "u"), "1"], [draft.draftKey("prod", "v"), "1"]]);
  draft.removeAllDrafts({ get length() { return data.size; }, key: (i) => [...data.keys()][i], getItem: (k) => data.get(k), setItem() {}, removeItem: (k) => data.delete(k) });
  assert.deepEqual([...data.keys()], ["rbc-theme"]);
});

test("a CSV cell is never run as a formula, and numbers stay numbers", () => {
  for (const text of ["=1+1", "+66812345678", "-cmd", "@SUM(A1)", "\t=1", "\r=1", "-1+2", "--1"]) assert.equal(toCsv([[text]]), `"'${text}"`);
  for (const value of ["-500", "-500.25", "-", "", "1000", "กล้อง =1", "24/12/2026", -500, 0.5, -1e-7]) assert.equal(toCsv([[value]]), `"${value}"`);
  assert.equal(toCsv([['=HYPERLINK("x")', "-500"], ["a", 1]]), `"'=HYPERLINK(""x"")","-500"\n"a","1"`);
});

const sale = (payments, over = {}) => buildSaleSummary({ name: "Canon  EOS R5\n#1", sku: "RBC-000001", price: 25000, soldAt: at(2026, 12, 24), payments, ...over });
const part = (method, amount, received_date = "2026-12-24") => ({ method, amount, received_date });
const moneyLines = (text) => text.split("\n").slice(5, -1);

test("the summary for the customer has only the agreed lines", () => {
  assert.equal(sale([part("TRANSFER", 25000)]), ["สรุปการซื้อ RB Camera", "สินค้า: Canon EOS R5 #1", "รหัส: RBC-000001", "ราคา: 25,000 บาท", "วันที่ขาย: 24 ธ.ค. 69", "ชำระแล้ว: 25,000 บาท (ครบแล้ว)", "ขอบคุณที่อุดหนุน RB Camera"].join("\n"));
  assert.deepEqual(moneyLines(sale([part("TRANSFER", 5000), part("COD", 20000, null)])), ["ชำระแล้ว: 5,000 บาท", "เก็บปลายทาง: 20,000 บาท"]);
  assert.deepEqual(moneyLines(sale([part("TRANSFER", 5000.5), part("TRANSFER", 19999.5, null)])), ["ชำระแล้ว: 5,000.5 บาท", "ยอดที่เหลือ: 19,999.5 บาท"]);
  // The customer has paid by card even though the bank has not settled.
  assert.deepEqual(moneyLines(sale([part("CREDIT_CARD", 24000, null), part("CASH", 1000)])), ["ชำระแล้ว: 25,000 บาท (ครบแล้ว)"]);
  assert.deepEqual(moneyLines(sale([part("COD", 25000, null)])), ["เก็บปลายทาง: 25,000 บาท"]);
  assert.deepEqual(moneyLines(sale([part("COD", 25000)])), ["ชำระแล้ว: 25,000 บาท (ครบแล้ว)"]);
  assert.deepEqual(moneyLines(sale(undefined)), []);
  assert.doesNotMatch(sale([], { sku: " " }), /รหัส/);
  assert.equal(sale([], { price: 0 }), "");
});

test("the summary never carries private fields", () => {
  const secret = { fee: 987, account_id: "ACC", account: { name: "บัญชีลับ", last4: "4821" }, slip_path: "payment_slips/x", id: "PAY" };
  const text = sale([{ ...part("CREDIT_CARD", 25000), ...secret }], { cost_price: 18000, profit: 7000, customer_name: "คุณต้น", reservation: "r1" });
  assert.doesNotMatch(text, /987|ACC|ลับ|4821|slips|PAY|18,?000|7,?000|คุณต้น|r1|บัตร|ใบเสร็จ/);
});
