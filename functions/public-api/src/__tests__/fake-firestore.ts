import { FieldPath, Timestamp } from "firebase-admin/firestore";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/v2/https";

type Data = Record<string, unknown>;
type Filter = { field: string; op: string; value: unknown };
type Order = { field: string; direction: "asc" | "desc" };
export type QueryShape = { collection: string; filters: Filter[]; orders: Order[]; limit: number | null; aggregate: boolean };

const DOCUMENT_ID = "__name__";

function fieldName(field: unknown) {
  return field instanceof FieldPath ? DOCUMENT_ID : String(field);
}

function typeRank(value: unknown) {
  if (value === null) return 0;
  if (typeof value === "number") return 1;
  if (value instanceof Timestamp) return 2;
  if (typeof value === "string") return 3;
  throw new Error(`Unsupported value in fake Firestore: ${String(value)}`);
}

function compareValues(left: unknown, right: unknown): number {
  const rank = typeRank(left) - typeRank(right);
  if (rank !== 0) return rank;
  if (left instanceof Timestamp && right instanceof Timestamp) {
    return left.seconds - right.seconds || left.nanoseconds - right.nanoseconds;
  }
  if (left === right) return 0;
  return (left as number | string) < (right as number | string) ? -1 : 1;
}

function matches(value: unknown, { op, value: expected }: Filter): boolean {
  if (value === undefined) return false;
  switch (op) {
    case "==":
      return value === expected;
    case "in":
      return (expected as unknown[]).includes(value);
    case "array-contains":
      return Array.isArray(value) && value.includes(expected);
    case "array-contains-any":
      return Array.isArray(value) && (expected as unknown[]).some((item) => value.includes(item));
    case ">=":
      return value !== null && typeRank(value) === typeRank(expected) && compareValues(value, expected) >= 0;
    case "<=":
      return value !== null && typeRank(value) === typeRank(expected) && compareValues(value, expected) <= 0;
    default:
      throw new Error(`Unsupported operator in fake Firestore: ${op}`);
  }
}

/** In-memory Firestore that honours filters, type ordering, cursors, limits and count(), and records every query. */
export function createFakeDb(collections: Record<string, Record<string, Data>>, options: { failCount?: boolean } = {}) {
  const queries: QueryShape[] = [];
  const openedCollections: string[] = [];

  const makeSnapshot = (id: string, data: Data | undefined): DocumentSnapshot =>
    ({ id, exists: data !== undefined, data: () => data, get: (field: string) => data?.[field] }) as unknown as DocumentSnapshot;

  const makeQuery = (collection: string, filters: Filter[], orders: Order[], limit: number | null, after: unknown[] | null): any => {
    const run = (aggregate: boolean) => {
      queries.push({ collection, filters, orders, limit, aggregate });
      const disjunctions = filters
        .filter(({ op }) => op === "in" || op === "array-contains-any")
        .reduce((total, { value }) => total * (value as unknown[]).length, 1);
      if (disjunctions > 30) throw new Error("INVALID_ARGUMENT: too many disjunctions");

      const effectiveOrders = orders.some(({ field }) => field === DOCUMENT_ID)
        ? orders
        : [...orders, { field: DOCUMENT_ID, direction: "asc" as const }];
      const read = (doc: DocumentSnapshot, field: string) => (field === DOCUMENT_ID ? doc.id : doc.get(field));
      let docs = Object.entries(collections[collection] ?? {})
        .map(([id, data]) => makeSnapshot(id, data))
        .filter((doc) => filters.every((filter) => matches(read(doc, filter.field), filter)))
        .filter((doc) => effectiveOrders.every(({ field }) => read(doc, field) !== undefined))
        .sort((left, right) => {
          for (const { field, direction } of effectiveOrders) {
            const delta = compareValues(read(left, field), read(right, field));
            if (delta !== 0) return direction === "asc" ? delta : -delta;
          }
          return 0;
        });
      if (after) {
        docs = docs.filter((doc) => {
          for (const [index, value] of after.entries()) {
            const { field, direction } = effectiveOrders[index];
            const delta = compareValues(read(doc, field), value);
            if (delta !== 0) return direction === "asc" ? delta > 0 : delta < 0;
          }
          return false;
        });
      }
      return limit === null ? docs : docs.slice(0, limit);
    };

    return {
      where: (field: unknown, op: string, value: unknown) =>
        makeQuery(collection, [...filters, { field: fieldName(field), op, value }], orders, limit, after),
      orderBy: (field: unknown, direction: "asc" | "desc" = "asc") =>
        makeQuery(collection, filters, [...orders, { field: fieldName(field), direction }], limit, after),
      limit: (count: number) => makeQuery(collection, filters, orders, count, after),
      startAfter: (...values: unknown[]) => {
        if (values.some((value) => value === undefined)) throw new Error("Cannot use undefined as a cursor value");
        const id = values.at(-1);
        if (typeof id !== "string" || !id || id.includes("/")) throw new Error("Cursor needs a plain document ID");
        return makeQuery(collection, filters, orders, limit, values);
      },
      count: () => ({
        get: async () => {
          if (options.failCount) throw new Error("count unavailable");
          const total = run(true).length;
          return { data: () => ({ count: total }) };
        },
      }),
      get: async () => {
        const docs = run(false);
        return { docs, empty: docs.length === 0, size: docs.length };
      },
      doc: (id: string) => ({ get: async () => makeSnapshot(id, collections[collection]?.[id]) }),
    };
  };

  const db = { collection: (name: string) => { openedCollections.push(name); return makeQuery(name, [], [], null, null); } } as unknown as Firestore;
  return { db, queries, openedCollections };
}

export function makeReq(query: Data = {}): Request {
  return { query } as unknown as Request;
}
