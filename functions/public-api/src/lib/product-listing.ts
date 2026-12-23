import { FieldPath } from "firebase-admin/firestore";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/v2/https";
import type { PaginatedResponse, ProductCard, SortKey } from "./contracts.js";
import { buildProductRouteContext, parseOptionalCondition, parseOptionalMoney, parsePositiveInt, resolveStatusFilter } from "./firestore-helpers.js";
import { badRequest, getQueryParam } from "./http.js";
import { MAX_CURSOR_LENGTH, applyCursor, decodeCursor, encodeCursor } from "./pagination.js";
import type { CursorPayload } from "./pagination.js";
import { serializeProductCard } from "./serializers.js";

// Firestore allows 30 disjunctions per query, and `in` clauses multiply (status x brand_id).
const MAX_QUERY_DISJUNCTIONS = 30;

const SORTS: Record<SortKey, { field: "updated_at" | "sell_price" | "condition"; direction: "asc" | "desc" }> = {
  updated_at_desc: { field: "updated_at", direction: "desc" },
  sell_price_asc: { field: "sell_price", direction: "asc" },
  sell_price_desc: { field: "sell_price", direction: "desc" },
  condition_asc: { field: "condition", direction: "asc" },
  condition_desc: { field: "condition", direction: "desc" },
};

export type ProductListParams = {
  limit: number;
  sort: SortKey;
  cursor: CursorPayload | null;
  statusFilter: string[];
  minPrice: number | null;
  maxPrice: number | null;
  minCondition: number | null;
  maxCondition: number | null;
};

function getProductSort(sort: string | null, hasPriceRange: boolean, hasConditionFilter: boolean): SortKey {
  let defaultSort: SortKey;
  if (hasConditionFilter) defaultSort = "condition_asc";
  else if (hasPriceRange) defaultSort = "sell_price_asc";
  else defaultSort = "updated_at_desc";

  const resolved = (sort ?? defaultSort) as SortKey;
  if (!Object.hasOwn(SORTS, resolved)) throw badRequest("Invalid sort");

  if (hasConditionFilter && resolved !== "condition_asc" && resolved !== "condition_desc") {
    throw badRequest("Condition filter requires condition_asc or condition_desc sort");
  }
  if (hasPriceRange && resolved !== "sell_price_asc" && resolved !== "sell_price_desc") {
    throw badRequest("Price range requires sell_price_asc or sell_price_desc sort");
  }

  return resolved;
}

export function parseProductListParams(req: Request): ProductListParams {
  const availability = getQueryParam(req, "availability");
  const limit = parsePositiveInt(getQueryParam(req, "limit"), "limit", 24, 60);
  const minPrice = parseOptionalMoney(getQueryParam(req, "minPrice"), "minPrice");
  const maxPrice = parseOptionalMoney(getQueryParam(req, "maxPrice"), "maxPrice");
  const minCondition = parseOptionalCondition(getQueryParam(req, "minCondition"), "minCondition");
  const maxCondition = parseOptionalCondition(getQueryParam(req, "maxCondition"), "maxCondition");
  const hasPriceRange = minPrice !== null || maxPrice !== null;
  const hasConditionFilter = minCondition !== null || maxCondition !== null;
  const sort = getProductSort(getQueryParam(req, "sort"), hasPriceRange, hasConditionFilter);
  const cursor = decodeCursor(getQueryParam(req, "cursor", MAX_CURSOR_LENGTH));

  if (availability !== null && availability !== "available" && availability !== "sold" && availability !== "reserved") {
    throw badRequest("Invalid availability");
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) throw badRequest("Invalid price range");
  if (hasConditionFilter && hasPriceRange) throw badRequest("Cannot use condition filter with price range");
  if (cursor?.sort && cursor.sort !== sort) throw badRequest("Cursor does not match sort");

  const mismatchedKind = sort === "updated_at_desc" ? "number" : "timestamp";
  if (cursor?.fieldKind === mismatchedKind) throw badRequest("Cursor does not match sort");

  return { limit, sort, cursor, statusFilter: resolveStatusFilter(availability), minPrice, maxPrice, minCondition, maxCondition };
}

function isTimestampLike(value: unknown): value is { toDate: () => Date; seconds?: number; nanoseconds?: number } {
  return typeof (value as { toDate?: unknown } | null | undefined)?.toDate === "function";
}

type CursorPosition = Pick<CursorPayload, "fieldKind" | "fieldValue" | "nanos">;

/**
 * Position of a document in the sort order, or null when the stored value cannot be represented in a cursor.
 * Legacy documents hold strings (for example condition "GOOD"), which Firestore orders after every number.
 */
function getCursorPosition(sort: SortKey, product: Record<string, unknown>): CursorPosition | null {
  const value = product[SORTS[sort].field];
  if (value === null || value === undefined) return { fieldKind: "null", fieldValue: null };
  if (typeof value === "string") return { fieldKind: "string", fieldValue: value };

  if (sort !== "updated_at_desc") {
    return typeof value === "number" && Number.isFinite(value) ? { fieldKind: "number", fieldValue: value } : null;
  }

  if (!isTimestampLike(value)) return null;
  if (typeof value.seconds === "number" && typeof value.nanoseconds === "number") {
    // toDate() rounds to the nearest millisecond, which would repeat or skip products between pages.
    return {
      fieldKind: "timestamp",
      fieldValue: value.seconds * 1000 + Math.floor(value.nanoseconds / 1_000_000),
      nanos: value.nanoseconds % 1_000_000,
    };
  }
  const millis = value.toDate().getTime();
  return Number.isFinite(millis) ? { fieldKind: "timestamp", fieldValue: millis } : null;
}

function buildNextCursor(sort: SortKey, lastDoc: DocumentSnapshot): string | null {
  const position = getCursorPosition(sort, lastDoc.data() ?? {});
  if (!position) return null;
  const encoded = encodeCursor({ ...position, id: lastDoc.id, sort });
  return encoded.length <= MAX_CURSOR_LENGTH ? encoded : null;
}

function firestoreTypeRank(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "boolean") return 1;
  if (typeof value === "number") return 2;
  if (isTimestampLike(value)) return 3;
  if (typeof value === "string") return 4;
  return 5;
}

function compareFieldValues(left: unknown, right: unknown): number {
  const rankDelta = firestoreTypeRank(left) - firestoreTypeRank(right);
  if (rankDelta !== 0) return rankDelta;
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "string" && typeof right === "string") return Buffer.compare(Buffer.from(left), Buffer.from(right));
  if (isTimestampLike(left) && isTimestampLike(right)) {
    return (left.seconds ?? 0) - (right.seconds ?? 0) || (left.nanoseconds ?? 0) - (right.nanoseconds ?? 0);
  }
  return 0;
}

function compareDocs(sort: SortKey, left: DocumentSnapshot, right: DocumentSnapshot): number {
  const { field, direction } = SORTS[sort];
  const delta = compareFieldValues(left.get(field), right.get(field)) || Buffer.compare(Buffer.from(left.id), Buffer.from(right.id));
  return direction === "asc" ? delta : -delta;
}

function buildProductsQuery(db: Firestore, params: ProductListParams, categoryId: string | null, brandIds: string[] | null) {
  const { field, direction } = SORTS[params.sort];
  let query = db
    .collection("products")
    .where("show", "==", true)
    .where("is_deleted", "==", false)
    .where("status", "in", params.statusFilter)
    .orderBy(field, direction)
    .orderBy(FieldPath.documentId(), direction);

  if (categoryId) query = query.where("category_id", "==", categoryId);
  if (brandIds) {
    query = brandIds.length === 1 ? query.where("brand_id", "==", brandIds[0]) : query.where("brand_id", "in", brandIds);
  }
  if (params.minPrice !== null) query = query.where("sell_price", ">=", params.minPrice);
  if (params.maxPrice !== null) query = query.where("sell_price", "<=", params.maxPrice);
  if (params.minCondition !== null) query = query.where("condition", ">=", params.minCondition);
  if (params.maxCondition !== null) query = query.where("condition", "<=", params.maxCondition);

  return applyCursor(query, params.cursor).limit(params.limit + 1);
}

export async function runProductList(
  db: Firestore,
  params: ProductListParams,
  categoryId: string | null,
  brandIds: string[] | null
): Promise<PaginatedResponse<ProductCard>> {
  const groups: Array<string[] | null> = [];
  if (brandIds) {
    const groupSize = Math.floor(MAX_QUERY_DISJUNCTIONS / params.statusFilter.length);
    for (let index = 0; index < brandIds.length; index += groupSize) groups.push(brandIds.slice(index, index + groupSize));
  } else {
    groups.push(null);
  }

  const snaps = await Promise.all(groups.map((group) => buildProductsQuery(db, params, categoryId, group).get()));
  const found = snaps.flatMap((snap) => snap.docs);
  if (snaps.length > 1) found.sort((left, right) => compareDocs(params.sort, left, right));

  const docs = found.slice(0, params.limit);
  const context = await buildProductRouteContext(db, docs);
  const lastDoc = docs.at(-1);
  const nextCursor = found.length > params.limit && lastDoc ? buildNextCursor(params.sort, lastDoc) : null;

  return {
    items: docs.map((doc) => serializeProductCard(doc, context)),
    next_cursor: nextCursor,
    has_more: nextCursor !== null,
  };
}
