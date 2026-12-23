/** last = เดือนก่อนทั้งเดือน */
export type SalesPeriod = "month" | "last" | "3m" | "year" | "all";

export type SalesOrder = {
  brand_id?: string;
  brand_name?: string;
  sold_yyyymm?: string;
  sold_at?: unknown;
  sold_price?: number;
  cost_price_at_sale?: number;
  profit?: number;
};

export type SalesTotals = { count: number; sales: number; cost: number; profit: number };

export type PeriodWindow = {
  fromMonth: string;
  toMonth: string;
  previousFromMonth: string;
  previousToMonth: string;
  /** วันสุดท้ายที่นับในเดือนสุดท้ายของช่วงก่อน เพื่อให้ยาวเท่ากับช่วงปัจจุบัน */
  previousCutDay: number;
};

const toMonthKey = (year: number, monthIndex: number) => {
  const date = new Date(year, monthIndex, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};

export const toLocalDate = (value: unknown): Date | null => {
  if (!value) return null;
  const raw = typeof (value as { toDate?: unknown }).toDate === "function"
    ? (value as { toDate: () => Date }).toDate()
    : new Date(value as string | number | Date);
  return Number.isNaN(raw.getTime()) ? null : raw;
};

/** "YYYY-MM-DD" ตามเวลาเครื่อง ใช้เทียบวันครบกำหนดโดยไม่เลื่อนตาม time zone */
export const toDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const getPeriodWindow = (period: Exclude<SalesPeriod, "all">, now: Date): PeriodWindow => {
  const year = now.getFullYear();
  const month = now.getMonth();
  if (period === "last") {
    return {
      fromMonth: toMonthKey(year, month - 1),
      toMonth: toMonthKey(year, month - 1),
      previousFromMonth: toMonthKey(year, month - 2),
      previousToMonth: toMonthKey(year, month - 2),
      previousCutDay: new Date(year, month - 1, 0).getDate(),
    };
  }
  const start = period === "month" ? month : period === "3m" ? month - 2 : 0;
  const shift = period === "month" ? 1 : period === "3m" ? 3 : 12;
  const lastDayOfPreviousEnd = new Date(year, month - shift + 1, 0).getDate();

  return {
    fromMonth: toMonthKey(year, start),
    toMonth: toMonthKey(year, month),
    previousFromMonth: toMonthKey(year, start - shift),
    previousToMonth: toMonthKey(year, month - shift),
    previousCutDay: Math.min(now.getDate(), lastDayOfPreviousEnd),
  };
};

/** เดือนแรกที่ต้องโหลด ให้พอทั้งช่วงที่เลือก ช่วงก่อน และกราฟ 12 เดือน */
export const getFirstMonthToLoad = (period: SalesPeriod, now: Date): string => {
  const chartStart = toMonthKey(now.getFullYear(), now.getMonth() - 11);
  if (period === "all") return chartStart;
  const { previousFromMonth } = getPeriodWindow(period, now);
  return previousFromMonth < chartStart ? previousFromMonth : chartStart;
};

const monthStart = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
const monthEnd = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0);

/** วันแรกและวันสุดท้ายจริงของช่วงที่เลือกและช่วงที่นำมาเทียบ ใช้บอกบนหน้าจอ */
export const getPeriodDates = (window: PeriodWindow, now: Date) => {
  const end = monthEnd(window.toMonth);
  const previousStart = monthStart(window.previousToMonth);
  return {
    current: { from: monthStart(window.fromMonth), to: end > now ? now : end },
    previous: {
      from: monthStart(window.previousFromMonth),
      to: new Date(previousStart.getFullYear(), previousStart.getMonth(), window.previousCutDay),
    },
  };
};

const amount = (value: unknown) => Number(value ?? 0) || 0;

export const sumOrders = (orders: SalesOrder[]): SalesTotals =>
  orders.reduce<SalesTotals>((acc, order) => ({
    count: acc.count + 1,
    sales: acc.sales + amount(order.sold_price),
    cost: acc.cost + amount(order.cost_price_at_sale),
    profit: acc.profit + amount(order.profit),
  }), { count: 0, sales: 0, cost: 0, profit: 0 });

export const ordersInPeriod = <T extends SalesOrder>(orders: T[], window: PeriodWindow): T[] =>
  orders.filter(({ sold_yyyymm: key }) => Boolean(key) && key! >= window.fromMonth && key! <= window.toMonth);

/** ออเดอร์เก่าที่ไม่มีวันขายจะจัดวันไม่ได้ จึงไม่นับในเดือนที่ตัดกลางเดือน และรายงานจำนวนไว้ */
export const ordersInPreviousPeriod = <T extends SalesOrder>(orders: T[], window: PeriodWindow) => {
  let undated = 0;
  // นับทั้งเดือนอยู่แล้วก็ไม่ต้องรู้วันที่ขาย
  const isFullMonth = window.previousCutDay >= monthEnd(window.previousToMonth).getDate();
  const items = orders.filter((order) => {
    const key = order.sold_yyyymm;
    if (!key || key < window.previousFromMonth || key > window.previousToMonth) return false;
    if (key < window.previousToMonth || isFullMonth) return true;
    const soldAt = toLocalDate(order.sold_at);
    if (!soldAt) {
      undated += 1;
      return false;
    }
    return soldAt.getDate() <= window.previousCutDay;
  });
  return { items, undated };
};

export type Comparison = { difference: number; percent: number | null };

/** ฐานเป็น 0 หรือติดลบคิดเปอร์เซ็นต์แล้วความหมายผิด จึงคืนเฉพาะส่วนต่าง */
export const compareAmounts = (current: number, previous: number): Comparison => ({
  difference: current - previous,
  percent: previous > 0 ? ((current - previous) / previous) * 100 : null,
});

export const groupByMonth = (orders: SalesOrder[], now: Date, months = 12) => {
  const rows = Array.from({ length: months }, (_, index) => ({
    month: toMonthKey(now.getFullYear(), now.getMonth() - (months - 1 - index)),
    count: 0, sales: 0, cost: 0, profit: 0,
  }));
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  for (const order of orders) {
    const row = byMonth.get(String(order.sold_yyyymm ?? ""));
    if (!row) continue;
    row.count += 1;
    row.sales += amount(order.sold_price);
    row.cost += amount(order.cost_price_at_sale);
    row.profit += amount(order.profit);
  }
  return rows;
};

export const groupByBrand = (orders: SalesOrder[]) => {
  const rows = new Map<string, { label: string; qty: number; amount: number }>();
  for (const order of orders) {
    const key = String(order.brand_id ?? "unknown");
    const row = rows.get(key) ?? { label: String(order.brand_name || order.brand_id || "ไม่ระบุแบรนด์"), qty: 0, amount: 0 };
    row.qty += 1;
    row.amount += amount(order.sold_price);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount);
};
