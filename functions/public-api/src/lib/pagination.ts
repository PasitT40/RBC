import type { Query } from "firebase-admin/firestore";
import { Timestamp } from "firebase-admin/firestore";
import { badRequest } from "./http.js";

export type CursorPayload = {
  v: 1;
  fieldValue: number | string | null;
  fieldKind: "number" | "timestamp" | "string" | "null";
  id: string;
  sort?: string;
  /** Sub-millisecond part of a timestamp. Cursors issued before this field existed omit it. */
  nanos?: number;
};

export const MAX_CURSOR_LENGTH = 512;

// Range accepted by Firestore: 0001-01-01T00:00:00.000Z to 9999-12-31T23:59:59.999Z.
const MIN_TIMESTAMP_MILLIS = -62135596800000;
const MAX_TIMESTAMP_MILLIS = 253402300799999;

export function encodeCursor(payload: Omit<CursorPayload, "v">) {
  return Buffer.from(JSON.stringify({ v: 1, ...payload }), "utf8").toString("base64url");
}

function isValidDocumentId(id: unknown): id is string {
  return typeof id === "string" && id !== "" && id !== "." && id !== ".." && !id.includes("/") && !/^__.*__$/.test(id);
}

function hasValidFieldValue({ fieldKind, fieldValue, nanos }: CursorPayload) {
  if (nanos !== undefined && (!Number.isInteger(nanos) || nanos < 0 || nanos > 999_999)) return false;
  if (fieldKind === "null") return fieldValue === null;
  if (fieldKind === "string") return typeof fieldValue === "string";
  if (typeof fieldValue !== "number" || !Number.isFinite(fieldValue)) return false;
  if (fieldKind === "number") return true;
  return fieldKind === "timestamp"
    && Number.isInteger(fieldValue)
    && fieldValue >= MIN_TIMESTAMP_MILLIS
    && fieldValue <= MAX_TIMESTAMP_MILLIS;
}

export function decodeCursor(value: string | null): CursorPayload | null {
  if (!value) return null;
  if (value.length > MAX_CURSOR_LENGTH) throw badRequest("Invalid cursor");
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as CursorPayload;
    if (parsed?.v !== 1 || !isValidDocumentId(parsed.id) || !hasValidFieldValue(parsed)) throw new Error("Invalid cursor");
    return parsed;
  } catch {
    throw badRequest("Invalid cursor");
  }
}

export function applyCursor(query: Query, cursor: CursorPayload | null) {
  if (!cursor) return query;

  if (cursor.fieldKind === "timestamp") {
    if (typeof cursor.fieldValue !== "number") throw badRequest("Invalid cursor");
    const base = Timestamp.fromMillis(cursor.fieldValue);
    const position = cursor.nanos ? new Timestamp(base.seconds, base.nanoseconds + cursor.nanos) : base;
    return query.startAfter(position, cursor.id);
  }

  return query.startAfter(cursor.fieldValue, cursor.id);
}
