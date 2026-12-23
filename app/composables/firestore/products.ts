import type { ProductRecord, ProductStatus } from "./types";

// Search rules: keep in step with scripts/lib/product-search.cjs
// and functions/public-api/src/lib/product-search.ts.
const SEARCH_FIELD_KEYS = ["sku", "name", "slug", "category_name", "brand_name"] as const;
const MAX_SEARCH_KEYWORDS = 500;
const MAX_PREFIX_LENGTH = 24;
// A prefix cut just before a vowel sign or tone mark is not something people type. The
// silencing mark ("ฟิล" from "ฟิล์ม") is the exception: words are often typed without it.
const CUT_BEFORE_MARK = /^(?!\u0E4C)\p{M}/u;

export const normalizeProductSearchText = (value: unknown): string =>
  String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const splitSearchWords = (value: string): string[] =>
  normalizeProductSearchText(value).split(" ").filter(Boolean);

export const buildProductSearchText = (product: Partial<ProductRecord>): string =>
  SEARCH_FIELD_KEYS
    .map((key) => normalizeProductSearchText(product[key]))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

let thaiSegmenter: Intl.Segmenter | null | undefined;

const getThaiSegmenter = (): Intl.Segmenter | null => {
  if (thaiSegmenter === undefined) {
    try {
      thaiSegmenter = new Intl.Segmenter("th", { granularity: "word" });
    } catch {
      thaiSegmenter = null;
    }
  }
  return thaiSegmenter;
};

// Thai is written without spaces, so "กล้องฟิล์ม" is one word here. These extra prefixes
// start at each later word boundary and run to the end of the word, which lets "ฟิล์ม"
// find it even where the segmenter splits a name such as "แคนนอน" in two.
const getThaiInnerPrefixes = (word: string): string[] => {
  const segmenter = /\p{Script=Thai}/u.test(word) ? getThaiSegmenter() : null;
  if (!segmenter) return [];

  const prefixes: string[] = [];
  for (const { index } of segmenter.segment(word)) {
    if (index === 0) continue;
    const rest = word.slice(index);
    for (let length = 1; length <= Math.min(rest.length, MAX_PREFIX_LENGTH); length += 1) {
      const prefix = rest.slice(0, length);
      if (/^\p{M}$/u.test(prefix) || CUT_BEFORE_MARK.test(rest.slice(length))) continue;
      prefixes.push(prefix);
    }
  }
  return prefixes;
};

export const buildProductSearchKeywords = (product: Partial<ProductRecord>): string[] => {
  const keywords = new Set<string>();
  const words = splitSearchWords(buildProductSearchText(product));

  for (const word of words) {
    keywords.add(word);
    if (keywords.size >= MAX_SEARCH_KEYWORDS) return [...keywords];

    const maxPrefixLength = Math.min(word.length, MAX_PREFIX_LENGTH);
    for (let length = 1; length <= maxPrefixLength; length += 1) {
      keywords.add(word.slice(0, length));
      if (keywords.size >= MAX_SEARCH_KEYWORDS) return [...keywords];
    }
  }

  for (const word of words) {
    for (const prefix of getThaiInnerPrefixes(word)) {
      keywords.add(prefix);
      if (keywords.size >= MAX_SEARCH_KEYWORDS) return [...keywords];
    }
  }

  return [...keywords];
};

export const isSoftDeletedProduct = (product: Partial<ProductRecord> | null | undefined): boolean =>
  Boolean(product?.is_deleted);

export const getProductStatus = (product: Partial<ProductRecord> | null | undefined): ProductStatus =>
  (product?.status ?? "ACTIVE") as ProductStatus;

export const assertSellableProduct = (product: Partial<ProductRecord> | null | undefined) => {
  if (!product) throw new Error("Product not found");
  if (isSoftDeletedProduct(product)) throw new Error("Cannot sell deleted product");

  const status = getProductStatus(product);
  // Reserving a product stores is_sellable=false, yet a reservation normally ends
  // in a sale, so RESERVED is judged by its status alone.
  if (product.is_sellable === false && status !== "RESERVED") throw new Error("Product is not sellable");
  if (status === "SOLD") throw new Error("Product already sold");
  if (status !== "ACTIVE" && status !== "RESERVED") {
    throw new Error(`Unsupported product status: ${status}`);
  }
};

export const assertReservableProduct = (product: Partial<ProductRecord> | null | undefined) => {
  if (!product) throw new Error("Product not found");
  if (isSoftDeletedProduct(product)) throw new Error("Cannot reserve deleted product");
  const status = getProductStatus(product);
  if (status === "SOLD") throw new Error("Cannot reserve sold product");
  if (status !== "ACTIVE") throw new Error("Only active products can be reserved");
};

export const assertActivatableProduct = (product: Partial<ProductRecord> | null | undefined) => {
  if (!product) throw new Error("Product not found");
  if (isSoftDeletedProduct(product)) throw new Error("Cannot activate deleted product");
  const status = getProductStatus(product);
  if (status === "SOLD") throw new Error("Cannot set active for sold product");
  if (status !== "RESERVED") throw new Error("Only reserved products can be set active");
};

export const assertDeletableProduct = (product: Partial<ProductRecord> | null | undefined) => {
  if (!product) throw new Error("Product not found");
  if (isSoftDeletedProduct(product)) throw new Error("Product not found");
  if (getProductStatus(product) !== "ACTIVE") throw new Error("Only active products can be deleted");
};
