import { toDateKey, toLocalDate } from "./salesPeriod";

const MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const pad = (value: number) => String(value).padStart(2, "0");
const buddhistYear = (date: Date) => date.getFullYear() + 543;

export const formatMoney = (value: unknown, fallback = "–"): string => {
  if (value === null || value === undefined || value === "") return fallback;
  const amount = Number(value);
  return Number.isFinite(amount) ? new Intl.NumberFormat("th-TH").format(amount) : fallback;
};

/** ใส่ + หน้าจำนวนที่เพิ่มขึ้น ใช้กับส่วนต่างและกำไร */
export const formatSigned = (value: number): string => `${value > 0 ? "+" : ""}${formatMoney(value)}`;

/** 24 ธ.ค. 69 */
export const formatDateShort = (value: unknown, fallback = "–"): string => {
  const date = toLocalDate(value);
  return date ? `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]} ${pad(buddhistYear(date) % 100)}` : fallback;
};

export const formatTime = (value: unknown): string => {
  const date = toLocalDate(value);
  return date ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : "";
};

/** 24 ธ.ค. 69 10:14 */
export const formatDateTimeShort = (value: unknown, fallback = "–"): string =>
  toLocalDate(value) ? `${formatDateShort(value)} ${formatTime(value)}` : fallback;

/** วันพฤหัสบดีที่ 24 ธันวาคม 2569 */
export const formatDateLong = (date: Date): string => {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("th-TH", options).format(date);
  return `${part({ weekday: "long" })}ที่ ${date.getDate()} ${part({ month: "long" })} ${buddhistYear(date)}`;
};

/** "2026-12" -> ธ.ค. 2569 */
export const formatMonthKey = (key: string, withYear = true): string => {
  const [year, month] = key.split("-").map(Number);
  const label = MONTHS_SHORT[(month ?? 0) - 1];
  if (!label || !year) return key;
  return withYear ? `${label} ${year + 543}` : label;
};

/** 1–24 ธ.ค. 69 หรือ 1 ต.ค. – 24 ธ.ค. 69 */
export const formatDateRange = (from: Date, to: Date): string => {
  if (from.getFullYear() !== to.getFullYear()) return `${formatDateShort(from)} – ${formatDateShort(to)}`;
  if (from.getMonth() !== to.getMonth()) return `${from.getDate()} ${MONTHS_SHORT[from.getMonth()]} – ${formatDateShort(to)}`;
  return from.getDate() === to.getDate() ? formatDateShort(to) : `${from.getDate()}–${formatDateShort(to)}`;
};

const parseDateKey = (key: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};

/** จำนวนวันจากวันนี้ถึงวันครบกำหนด ติดลบ = เลยมาแล้ว */
export const daysUntil = (dateKey: string, now = new Date()): number | null => {
  const due = parseDateKey(dateKey);
  const today = parseDateKey(toDateKey(now));
  return due && today ? Math.round((due.getTime() - today.getTime()) / 86_400_000) : null;
};

export type DueInfo = { label: string; tone: "none" | "soon" | "late"; days: number };

export const getDueInfo = (dateKey: string | null | undefined, now = new Date()): DueInfo | null => {
  const days = dateKey ? daysUntil(dateKey, now) : null;
  if (days === null) return null;
  if (days < 0) return { label: `เลยกำหนด ${formatMoney(-days)} วัน`, tone: "late", days };
  if (days === 0) return { label: "ครบกำหนดวันนี้", tone: "soon", days };
  return { label: `ครบกำหนด ${formatDateShort(parseDateKey(dateKey!))}`, tone: days <= 3 ? "soon" : "none", days };
};
