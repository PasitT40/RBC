import { readFileSync } from "node:fs";
import { Timestamp } from "firebase-admin/firestore";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaginatedResponse, ProductCard } from "../lib/contracts.js";
import { decodeCursor, encodeCursor } from "../lib/pagination.js";
import { buildProductSearchKeywords, buildProductSearchText, normalizeLegacyProductSearchText } from "../lib/product-search.js";
import { getCategoryBrandProductsRoute } from "../routes/categories.js";
import { getProductBySlugRoute, listProductsRoute, searchProductsRoute } from "../routes/products.js";
import { createFakeDb, makeReq } from "./fake-firestore.js";
import type { QueryShape } from "./fake-firestore.js";

type Data = Record<string, unknown>;

function product(overrides: Data = {}): Data {
  const base = {
    name: "Canon AE-1",
    slug: "canon-ae-1",
    category_id: "cat1",
    brand_id: "canon1",
    show: true,
    is_deleted: false,
    status: "ACTIVE",
    sell_price: 1000,
    condition: 4,
    updated_at: Timestamp.fromMillis(1_700_000_000_000),
    ...overrides,
  };
  return { search_text: buildProductSearchText(base), search_keywords: buildProductSearchKeywords(base), ...base };
}

/** What a product saved before the Thai fix looks like in Firestore. */
function legacyProduct(overrides: Data = {}): Data {
  const base = product(overrides);
  const text = ["sku", "name", "slug", "category_name", "brand_name"].map((key) => normalizeLegacyProductSearchText(base[key])).filter(Boolean).join(" ");
  const keywords = text.split(" ").flatMap((word) => Array.from({ length: word.length }, (_, index) => word.slice(0, index + 1)));
  return { ...base, search_text: text, search_keywords: [...new Set(keywords)] };
}

function numbered(count: number, build: (index: number) => Data, prefix = "p"): Record<string, Data> {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`${prefix}${String(index).padStart(3, "0")}`, build(index)]));
}

type ListRoute = (query: Data) => Promise<PaginatedResponse<ProductCard>>;

async function readAllPages(list: ListRoute, query: Data) {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 200; page += 1) {
    const result: PaginatedResponse<ProductCard> = await list(cursor ? { ...query, cursor } : query);
    ids.push(...result.items.map((item) => item.id));
    expect(result.has_more).toBe(result.next_cursor !== null);
    if (!result.next_cursor) return ids;
    cursor = result.next_cursor;
  }
  throw new Error("Pagination did not end");
}

const indexes = (JSON.parse(readFileSync(new URL("../../../../firestore.indexes.json", import.meta.url), "utf8")) as {
  indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order?: string; arrayConfig?: string }> }>;
}).indexes;

/** Every query needing a composite index must be covered by firestore.indexes.json. */
function expectIndexed(queries: QueryShape[]) {
  for (const { collection, filters, orders } of queries) {
    const ranged = new Set(filters.filter(({ op }) => op === ">=" || op === "<=").map(({ field }) => field));
    const equality = filters.filter(({ op }) => op === "==" || op === "in").map(({ field }) => field);
    const arrays = filters.filter(({ op }) => op.startsWith("array-contains")).map(({ field }) => field);
    if (!arrays.length && !orders.length && !ranged.size) continue;

    const covered = indexes.some((index) => {
      if (index.collectionGroup !== collection) return false;
      const lead = index.fields.slice(0, equality.length + arrays.length);
      const tail = index.fields.slice(equality.length + arrays.length);
      return equality.every((field) => lead.some((item) => item.fieldPath === field && item.order))
        && arrays.every((field) => lead.some((item) => item.fieldPath === field && item.arrayConfig))
        && tail.length === orders.length
        && orders.every(({ field, direction }, position) =>
          tail[position].fieldPath === field && tail[position].order === (direction === "asc" ? "ASCENDING" : "DESCENDING"));
    });
    expect(covered, `no index for ${JSON.stringify({ collection, filters, orders })}`).toBe(true);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("search candidate selection", () => {
  it("finds the exact match when a common term matches more products than the candidate limit", async () => {
    const products = { ...numbered(150, () => product({ name: "Canon Lens", slug: "lens" })), zz: product({ name: "Canon G7X", slug: "g7x" }) };
    const { db, queries } = createFakeDb({ products });
    const result = await searchProductsRoute(db, makeReq({ q: "canon g7x" }));
    expect(result.items.map((item) => item.id)).toEqual(["zz"]);
    expect(queries).toContainEqual(expect.objectContaining({
      aggregate: false,
      filters: expect.arrayContaining([{ field: "search_keywords", op: "array-contains", value: "g7x" }]),
    }));
    expectIndexed(queries);
  });

  it("still matches a term that only occurs inside a word", async () => {
    const products = { inside: product({ name: "Canon PowerShot" }), other: product({ name: "Shot Glass", slug: "glass" }) };
    const { db } = createFakeDb({ products });
    expect((await searchProductsRoute(db, makeReq({ q: "canon shot" }))).items.map((item) => item.id)).toEqual(["inside"]);
    const withoutKeyword = createFakeDb({ products: { inside: products.inside } });
    expect((await searchProductsRoute(withoutKeyword.db, makeReq({ q: "canon shot" }))).items).toHaveLength(1);
  });

  it("falls back to the broad query when count() fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { db } = createFakeDb({ products: { a: product({ name: "Canon G7X" }) } }, { failCount: true });
    expect((await searchProductsRoute(db, makeReq({ q: "canon g7x" }))).items).toHaveLength(1);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("does not count for a single-term search", async () => {
    const { db, queries } = createFakeDb({ products: { a: product() } });
    await searchProductsRoute(db, makeReq({ q: "canon" }));
    expect(queries.some((query) => query.aggregate)).toBe(false);
  });

  it("never returns hidden, deleted, reserved or sold products", async () => {
    const products = {
      hidden: product({ show: false }),
      deleted: product({ is_deleted: true }),
      reserved: product({ status: "RESERVED" }),
      sold: product({ status: "SOLD" }),
    };
    const { db } = createFakeDb({ products });
    expect((await searchProductsRoute(db, makeReq({ q: "canon ae" }))).items).toEqual([]);
  });
});

describe("Thai search", () => {
  it("keeps vowels and tone marks inside a word", () => {
    expect(buildProductSearchText({ name: "กล้องฟิล์ม Canon" })).toBe("กล้องฟิล์ม canon");
    expect(buildProductSearchKeywords({ name: "กล้อง" })).toContain("กล้อง");
  });

  it("does not match a different word that shares the same consonants", async () => {
    const { db } = createFakeDb({ products: { camera: product({ name: "กล้อง" }), drum: product({ name: "กลอง" }) } });
    expect((await searchProductsRoute(db, makeReq({ q: "กล้อง" }))).items.map((item) => item.id)).toEqual(["camera"]);
  });

  it("finds products whose stored keywords use the old form", async () => {
    const { db } = createFakeDb({ products: { old: legacyProduct({ name: "กล้องฟิล์ม Canon" }) } });
    for (const q of ["กล้อง", "ฟิล์ม", "canon กล้อง"]) {
      expect((await searchProductsRoute(db, makeReq({ q }))).items.map((item) => item.id), q).toEqual(["old"]);
    }
  });

  const search = async (products: Record<string, Data>, q: string, limit = "10") => {
    const { db, queries } = createFakeDb({ products });
    const result = await searchProductsRoute(db, makeReq({ q, limit }));
    expectIndexed(queries);
    return { ids: result.items.map((item) => item.id).sort(), queries };
  };

  it("finds a word in the middle of a phrase with new and with old keywords", async () => {
    expect((await search({ fresh: product({ name: "กล้องฟิล์ม" }) }, "ฟิล์ม")).ids).toEqual(["fresh"]);
    expect((await search({ old: legacyProduct({ name: "กล้องฟิล์ม" }) }, "ฟิล์ม")).ids).toEqual(["old"]);
  });

  it("finds a word in the middle of a phrase while it is still being typed", async () => {
    expect((await search({ fresh: product({ name: "กล้องฟิล์ม" }) }, "ฟิล")).ids).toEqual(["fresh"]);
  });

  it("finds a name that the segmenter splits into smaller words", async () => {
    expect((await search({ flash: product({ name: "แฟลชแคนนอน" }) }, "แคนนอน")).ids).toEqual(["flash"]);
  });

  it("returns old and new products together during the transition", async () => {
    const products = {
      fresh: product({ name: "ฟิล์ม Kodak" }),
      middle: product({ name: "กล้องฟิล์ม" }),
      old: legacyProduct({ name: "กล้องฟิล์ม" }),
      unrelated: legacyProduct({ name: "ฟลม" }),
    };
    expect((await search(products, "ฟิล์ม")).ids).toEqual(["fresh", "middle", "old"]);
  });

  it("reads old-form keywords only when the page is not full and the terms differ", async () => {
    const products = numbered(3, () => product({ name: "กล้อง Canon" }));
    const reads = async (q: string, limit: string) => (await search(products, q, limit)).queries.filter(({ collection }) => collection === "products").length;
    expect(await reads("กล้อง", "2")).toBe(1);
    expect(await reads("canon", "10")).toBe(1);
    expect(await reads("กล้อง", "10")).toBeGreaterThan(1);
  });

  it("returns up to 60 products, and no more", async () => {
    const products = numbered(70, () => product({ name: "Canon EOS" }));
    expect((await search(products, "canon", "20")).ids).toHaveLength(20);
    expect((await search(products, "canon", "60")).ids).toHaveLength(60);
    expect((await search(products, "canon", "61")).ids).toHaveLength(60);
  });

  it("ignores a different tone mark only when nothing matches exactly", async () => {
    const box = product({ name: "กล่อง" });
    expect((await search({ box }, "กล้อง")).ids).toEqual(["box"]);
    expect((await search({ box, camera: product({ name: "กล้อง" }) }, "กล้อง")).ids).toEqual(["camera"]);
  });

  it("adds clean prefixes from each later segment, after the whole-word prefixes", () => {
    const keywords = buildProductSearchKeywords({ name: "กล้องฟิล์ม" });
    expect(keywords).toEqual(["กล้องฟิล์ม", "ก", "กล", "กล้", "กล้อ", "กล้อง", "กล้องฟ", "กล้องฟิ", "กล้องฟิล", "กล้องฟิล์", "ฟิ", "ฟิล", "ฟิล์", "ฟิล์ม"]);
  });

  it("limits tails to 24 characters and the list to 500", () => {
    const long = buildProductSearchKeywords({ name: `กล้อง${"ฟิล์ม".repeat(10)}` });
    expect(long.filter((keyword) => keyword.startsWith("ฟ")).every((keyword) => keyword.length <= 24)).toBe(true);
    const many = Array.from({ length: 80 }, (_, index) => `กล้องฟิล์ม${index}มือสอง`).join(" ");
    expect(buildProductSearchKeywords({ name: many })).toHaveLength(500);
  });

  it("falls back to whole-word prefixes without Intl.Segmenter", () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    const keywords = buildProductSearchKeywords({ name: "กล้องฟิล์ม" });
    expect(keywords).toContain("กล้องฟิล์ม");
    expect(keywords).not.toContain("ฟิล์ม");
  });

  it("rejects a query made only of combining marks", async () => {
    const { db } = createFakeDb({ products: {} });
    await expect(searchProductsRoute(db, makeReq({ q: "่้" }))).rejects.toMatchObject({ status: 400 });
  });
});

describe("brand slug shared by several categories", () => {
  const collections = {
    categories: { cat1: { slug: "film", is_active: true }, cat2: { slug: "digital", is_active: true }, cat3: { slug: "lens", is_active: true } },
    brands: {
      canon0: { slug: "canon", is_active: false },
      canon1: { slug: "canon", is_active: true },
      canon2: { slug: "canon", is_active: true },
    },
    category_brands: { cat1__canon1: { is_active: true }, cat2__canon2: { is_active: true }, cat3__canon1: { is_active: false } },
    products: { p1: product(), p2: product({ category_id: "cat2", brand_id: "canon2" }) },
  };

  it("uses the brand mapped to the requested category in both routes", async () => {
    const { db, queries } = createFakeDb(collections);
    expect((await listProductsRoute(db, makeReq({ category: "digital", brand: "canon" }))).items.map((item) => item.id)).toEqual(["p2"]);
    expect((await getCategoryBrandProductsRoute(db, makeReq(), "digital", "canon")).items.map((item) => item.id)).toEqual(["p2"]);
    expect((await getCategoryBrandProductsRoute(db, makeReq(), "film", "canon")).items.map((item) => item.id)).toEqual(["p1"]);
    expectIndexed(queries);
  });

  it("returns products of every active brand with the slug when no category is given", async () => {
    const { db } = createFakeDb(collections);
    const result = await listProductsRoute(db, makeReq({ brand: "canon" }));
    expect(result.items.map((item) => item.id).sort()).toEqual(["p1", "p2"]);
  });

  it("returns 404 when no active mapping exists", async () => {
    const { db } = createFakeDb(collections);
    await expect(listProductsRoute(db, makeReq({ category: "lens", brand: "canon" }))).rejects.toMatchObject({ status: 404, message: "Brand not found" });
    await expect(getCategoryBrandProductsRoute(db, makeReq(), "lens", "canon")).rejects.toMatchObject({ status: 404, message: "Category-brand mapping not found" });
  });

  it("stays within the disjunction limit and pages in order across many brands", async () => {
    const brands = numbered(23, () => ({ slug: "canon", is_active: true }), "b");
    const products = numbered(46, (index) => product({ brand_id: `b${String(index % 23).padStart(3, "0")}`, sell_price: (index * 7) % 13 }));
    const { db, queries } = createFakeDb({ brands, products });
    for (const sort of ["updated_at_desc", "sell_price_asc", "sell_price_desc", "condition_asc", "condition_desc"]) {
      const ids = await readAllPages((query) => listProductsRoute(db, makeReq(query)), { brand: "canon", sort, limit: "5" });
      expect(new Set(ids).size, sort).toBe(46);
      expect(ids, sort).toHaveLength(46);
      if (sort.startsWith("sell_price")) {
        const prices = ids.map((id) => products[id].sell_price as number);
        expect(prices).toEqual([...prices].sort((a, b) => (sort === "sell_price_asc" ? a - b : b - a)));
      }
    }
    expectIndexed(queries);
  });
});

describe("product detail with a shared slug", () => {
  it("finds the live product behind many hidden and deleted copies", async () => {
    const products = {
      ...numbered(30, () => product({ show: false }), "a"),
      ...numbered(30, () => product({ is_deleted: true }), "b"),
      live: product(),
    };
    const { db } = createFakeDb({ products });
    expect((await getProductBySlugRoute(db, "canon-ae-1")).item.id).toBe("live");
  });

  it("does not expose a product without is_deleted, as before", async () => {
    const { is_deleted: _omitted, ...legacy } = product();
    const { db } = createFakeDb({ products: { legacy } });
    await expect(getProductBySlugRoute(db, "canon-ae-1")).rejects.toMatchObject({ status: 404 });
    expect((await listProductsRoute(db, makeReq())).items).toEqual([]);
  });
});

describe("cursor validation", () => {
  const raw = (payload: unknown) => Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload)).toString("base64url");

  it.each([
    ["empty id", { v: 1, id: "", fieldKind: "number", fieldValue: 1 }],
    ["slashed id", { v: 1, id: "a/b", fieldKind: "number", fieldValue: 1 }],
    ["reserved id", { v: 1, id: "__x__", fieldKind: "number", fieldValue: 1 }],
    ["missing number", { v: 1, id: "a", fieldKind: "number" }],
    ["missing null value", { v: 1, id: "a", fieldKind: "null" }],
    ["infinite number", '{"v":1,"id":"a","fieldKind":"number","fieldValue":1e999}'],
    ["missing timestamp", { v: 1, id: "a", fieldKind: "timestamp" }],
    ["timestamp too large", { v: 1, id: "a", fieldKind: "timestamp", fieldValue: 253402300800000 }],
    ["timestamp too small", { v: 1, id: "a", fieldKind: "timestamp", fieldValue: -62135596800001 }],
    ["bad nanos", { v: 1, id: "a", fieldKind: "timestamp", fieldValue: 1, nanos: 1_000_000 }],
    ["string kind holding a number", { v: 1, id: "a", fieldKind: "string", fieldValue: 0 }],
    ["not an object", "null"],
  ])("rejects a cursor with %s", (_label, payload) => {
    expect(() => decodeCursor(raw(payload))).toThrowError(expect.objectContaining({ status: 400 }));
  });

  it("keeps accepting cursors issued before this change", async () => {
    const products = numbered(3, (index) => product({ updated_at: Timestamp.fromMillis(1000 + index) }));
    const { db } = createFakeDb({ products });
    const cursor = raw({ v: 1, fieldValue: 1001, fieldKind: "timestamp", id: "p001", sort: "updated_at_desc" });
    expect((await listProductsRoute(db, makeReq({ cursor }))).items.map((item) => item.id)).toEqual(["p000"]);
  });

  it("rejects a cursor of another sort", async () => {
    const { db } = createFakeDb({ products: {} });
    const number = encodeCursor({ id: "a", fieldKind: "number", fieldValue: 1 });
    const timestamp = encodeCursor({ id: "a", fieldKind: "timestamp", fieldValue: 1 });
    await expect(listProductsRoute(db, makeReq({ cursor: number }))).rejects.toMatchObject({ status: 400 });
    await expect(listProductsRoute(db, makeReq({ cursor: timestamp, sort: "condition_asc" }))).rejects.toMatchObject({ status: 400 });
  });
});

describe("page-to-page continuity", () => {
  const base = { categories: { cat1: { slug: "film", is_active: true } }, brands: { canon1: { slug: "canon", is_active: true } }, category_brands: { cat1__canon1: { is_active: true } } };
  const conditions = [4, "GOOD", 5, "LIKE_NEW", 3, null, "GOOD", 4.5, 4];
  const products = numbered(27, (index) => product({
    condition: conditions[index % conditions.length],
    sell_price: index % 4 === 0 ? null : (index % 5) * 100,
    // Microsecond precision, with groups sharing one timestamp like a batched write.
    updated_at: new Timestamp(1_700_000_000, Math.floor(index / 3) * 300_000 + 456_000),
  }));

  for (const sort of ["updated_at_desc", "sell_price_asc", "sell_price_desc", "condition_asc", "condition_desc"]) {
    for (const limit of ["1", "2", "5"]) {
      it(`returns every product once for ${sort} with limit ${limit}`, async () => {
        const { db, queries } = createFakeDb({ ...base, products });
        const all = Object.keys(products);
        const listed = await readAllPages((query) => listProductsRoute(db, makeReq(query)), { sort, limit });
        expect([...listed].sort()).toEqual(all);
        const inBrand = await readAllPages((query) => getCategoryBrandProductsRoute(db, makeReq(query), "film", "canon"), { sort, limit });
        expect(inBrand).toEqual(listed);
        expectIndexed(queries);
      });
    }
  }

  it("ends instead of issuing an unusable cursor for an oversized legacy value", async () => {
    const { db } = createFakeDb({ products: numbered(3, () => product({ condition: "x".repeat(600) })) });
    const result = await listProductsRoute(db, makeReq({ sort: "condition_asc", limit: "1" }));
    expect(result).toMatchObject({ has_more: false, next_cursor: null });
  });
});

describe("getCategoryBrandProductsRoute", () => {
  const collections = {
    categories: { cat1: { slug: "film", is_active: true } },
    brands: { canon1: { slug: "canon", is_active: true }, nikon1: { slug: "nikon", is_active: false } },
    category_brands: { cat1__canon1: { is_active: true } },
    products: {
      active: product({ sell_price: 100, condition: 5 }),
      sold: product({ sell_price: 200, condition: 4, status: "SOLD" }),
      reserved: product({ sell_price: 300, condition: 3, status: "RESERVED" }),
      hidden: product({ show: false }),
      deleted: product({ is_deleted: true }),
      elsewhere: product({ category_id: "cat2" }),
    },
  };
  const ids = async (query: Data) => {
    const { db, queries } = createFakeDb(collections);
    const result = await getCategoryBrandProductsRoute(db, makeReq(query), "film", "canon");
    expectIndexed(queries);
    return result.items.map((item) => item.id);
  };

  it("lists visible products of the category and brand", async () => {
    expect((await ids({})).sort()).toEqual(["active", "reserved", "sold"]);
  });

  it("applies availability, price, condition and sort", async () => {
    expect(await ids({ availability: "sold" })).toEqual(["sold"]);
    expect(await ids({ minPrice: "150" })).toEqual(["sold", "reserved"]);
    expect(await ids({ maxPrice: "250", sort: "sell_price_desc" })).toEqual(["sold", "active"]);
    expect(await ids({ minCondition: "4" })).toEqual(["sold", "active"]);
    expect(await ids({ maxCondition: "4", sort: "condition_desc" })).toEqual(["sold", "reserved"]);
  });

  it("returns 404 for an unknown category, an unknown brand and an inactive brand", async () => {
    const { db } = createFakeDb(collections);
    for (const [category, brand] of [["nope", "canon"], ["film", "nope"], ["film", "nikon"]]) {
      await expect(getCategoryBrandProductsRoute(db, makeReq(), category, brand)).rejects.toMatchObject({ status: 404 });
    }
  });

  it.each([
    { sort: "bad" },
    { availability: "bad" },
    { minPrice: "2", maxPrice: "1" },
    { minPrice: "1", minCondition: "1" },
    { minPrice: "1", sort: "updated_at_desc" },
    { minCondition: "1", sort: "sell_price_asc" },
    { cursor: "bad" },
  ])("returns 400 for %j", async (query) => {
    await expect(ids(query)).rejects.toMatchObject({ status: 400 });
  });
});
