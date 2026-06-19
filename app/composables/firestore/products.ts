import type { ProductRecord, ProductStatus } from "./types";

const SEARCH_FIELD_KEYS = ["sku", "name", "slug", "category_name", "brand_name"] as const;
const MAX_SEARCH_KEYWORDS = 500;
const MAX_PREFIX_LENGTH = 24;

export const normalizeProductSearchText = (value: unknown): string =>
  String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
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

  return [...keywords];
};

export const isSoftDeletedProduct = (product: Partial<ProductRecord> | null | undefined): boolean =>
  Boolean(product?.is_deleted);

export const getProductStatus = (product: Partial<ProductRecord> | null | undefined): ProductStatus =>
  (product?.status ?? "ACTIVE") as ProductStatus;

export const assertSellableProduct = (product: Partial<ProductRecord> | null | undefined) => {
  if (!product) throw new Error("Product not found");
  if (isSoftDeletedProduct(product)) throw new Error("Cannot sell deleted product");
  if (product.is_sellable === false) throw new Error("Product is not sellable");

  const status = getProductStatus(product);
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
