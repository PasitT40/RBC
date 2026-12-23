import { Timestamp } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildProductSearchKeywords, buildProductSearchText } from "../lib/product-search.js";
import { createFakeDb } from "./fake-firestore.js";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../lib/admin.js", () => ({
  getDbForDatabase: () => ({ collection: (name: string) => (state.db as { collection: (n: string) => unknown }).collection(name) }),
}));

const { publicApi } = await import("../index.js");

const PRIVATE_FIELDS = {
  cost_price: 987654,
  is_sellable: false,
  last_status_before_sold: "LEAK",
  sold_at: Timestamp.fromMillis(0),
  sold_price: 876543,
  sold_channel: "LEAK",
  sold_ref: "LEAK",
  reservation_id: "LEAK",
};

function product(id: string, status: string) {
  const base = { name: "Canon AE-1", slug: id, category_id: "cat1", category_name: "Film", brand_id: "canon1", brand_name: "Canon" };
  return {
    ...base,
    show: true,
    is_deleted: false,
    status,
    sell_price: 1000,
    condition: 4.5,
    updated_at: Timestamp.fromMillis(1_700_000_000_000),
    search_text: buildProductSearchText(base),
    search_keywords: buildProductSearchKeywords(base),
    ...PRIVATE_FIELDS,
  };
}

async function call(url: string, method = "GET") {
  const headers: Record<string, string> = {};
  const res = { statusCode: 0, body: "" };
  const query = Object.fromEntries(new URLSearchParams(url.split("?")[1] ?? ""));
  await new Promise<void>((resolve, reject) => {
    const response = {
      status: (code: number) => { res.statusCode = code; return response; },
      set: (key: string, value: string) => { headers[key] = value; return response; },
      send: (body: string) => { res.body = body; resolve(); },
      end: () => resolve(),
      on: () => response,
    };
    Promise.resolve(publicApi({ url, method, query, headers: {}, header: () => undefined } as never, response as never)).catch(reject);
  });
  return { status: res.statusCode, headers, body: res.body, json: res.body ? JSON.parse(res.body) : null };
}

let openedCollections: string[] = [];

beforeEach(() => {
  const fake = createFakeDb({
    categories: { cat1: { name: "Film", slug: "film", is_active: true, order: 1 } },
    brands: { canon1: { name: "Canon", slug: "canon", is_active: true, order: 1 } },
    category_brands: { cat1__canon1: { category_id: "cat1", brand_id: "canon1", is_active: true, order: 1 } },
    settings: { site: { banners: [{ image_url: "https://example.com/b.webp" }], ...PRIVATE_FIELDS } },
    products: { active: product("active", "ACTIVE"), sold: product("sold", "SOLD"), reserved: product("reserved", "RESERVED") },
    reservations: { r1: { product_id: "reserved", customer_name: "LEAK", customer_phone: "LEAK" } },
  });
  state.db = fake.db;
  openedCollections = fake.openedCollections;
});

const ROUTES: Array<[string, string]> = [
  ["/api/search?q=canon", "public, s-maxage=10, stale-while-revalidate=60"],
  ["/api/search?q=canon%20film", "public, s-maxage=10, stale-while-revalidate=60"],
  ["/api/brands", "public, s-maxage=300, stale-while-revalidate=1800"],
  ["/api/settings/site", "public, s-maxage=60, stale-while-revalidate=300"],
  ["/api/products", "public, s-maxage=60, stale-while-revalidate=300"],
  ["/api/products/active", "public, s-maxage=30, stale-while-revalidate=120"],
  ["/api/products/sold", "public, s-maxage=30, stale-while-revalidate=120"],
  ["/api/categories", "public, s-maxage=300, stale-while-revalidate=1800"],
  ["/api/categories/film", "public, s-maxage=300, stale-while-revalidate=1800"],
  ["/api/categories/film/brands", "public, s-maxage=300, stale-while-revalidate=1800"],
  ["/api/categories/film/canon/products", "public, s-maxage=60, stale-while-revalidate=300"],
  ["/api/health", "no-store"],
];

describe("public API handler", () => {
  it.each(ROUTES)("GET and HEAD %s return 200 with the documented cache header", async (url, cacheControl) => {
    for (const method of ["GET", "HEAD"]) {
      const result = await call(url, method);
      expect(result.status).toBe(200);
      expect(result.headers["Cache-Control"]).toBe(cacheControl);
      expect(result.headers["Access-Control-Allow-Origin"]).toBe("*");
      expect(result.json.items ?? result.json.item).toBeTruthy();
      if (result.json.items) expect(result.json.items.length).toBeGreaterThan(0);
    }
  });

  it.each(ROUTES)("never exposes private fields from %s", async (url) => {
    const { body } = await call(url);
    expect(body).not.toMatch(/reservation|cost_price|sold_|is_sellable|last_status_before_sold|search_text|search_keywords|LEAK|987654|876543/);
    // The API uses admin rights, so the security rules do not stop it from reading these.
    expect(openedCollections).not.toContain("reservations");
  });

  it("accepts a trailing slash", async () => {
    expect((await call("/api/products/")).status).toBe(200);
    expect((await call("/api/products//")).status).toBe(200);
  });

  it.each(["//", "//api/products", "/\\", "/api/products/%E0%A4%A", "/api/categories/%/brands", "/api/categories/film/%ZZ/products"])(
    "returns 400 for the malformed URL %s",
    async (url) => {
      const result = await call(url);
      expect(result.status).toBe(400);
      expect(result.json.error.code).toBe("BAD_REQUEST");
    }
  );

  it("returns 400 for a malformed cursor", async () => {
    const cursor = Buffer.from('{"v":1,"id":"a/b","fieldKind":"number"}').toString("base64url");
    expect((await call(`/api/products?sort=sell_price_asc&cursor=${cursor}`)).status).toBe(400);
  });

  it("returns 404 with a short cache for unknown routes and products", async () => {
    for (const url of ["/api/nope", "/api//products", "/api/products/nope", "/api/products/a%2Fb"]) {
      const result = await call(url);
      expect(result.status).toBe(404);
      expect(result.headers["Cache-Control"]).toBe("public, s-maxage=15, stale-while-revalidate=30");
    }
  });

  it("answers OPTIONS with 204 and other methods with 405", async () => {
    expect((await call("/api/products", "OPTIONS")).status).toBe(204);
    const result = await call("/api/products", "POST");
    expect(result.status).toBe(405);
    expect(result.headers.Allow).toBe("GET, HEAD, OPTIONS");
  });

  it("hides internal error details", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.db = { collection: () => { throw new Error("secret detail"); } };
    const result = await call("/api/products");
    expect(result.status).toBe(500);
    expect(result.body).not.toContain("secret detail");
    error.mockRestore();
  });
});
