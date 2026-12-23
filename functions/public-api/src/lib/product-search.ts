import type { DocumentData } from "firebase-admin/firestore";

const SEARCH_FIELD_KEYS = ["sku", "name", "slug", "category_name", "brand_name"] as const;
const MAX_SEARCH_KEYWORDS = 500;
const MAX_PREFIX_LENGTH = 24;
const MAX_QUERY_TERMS = 30;
// A prefix cut just before a vowel sign or tone mark is not something people type. The silencing
// mark is the exception: "ฟิล์ม" is often typed as "ฟิล" or without the mark.
const CUT_BEFORE_MARK = /^(?!\u0E4C)\p{M}/u;

export type SearchNormalizer = (value: unknown) => string;

/** Keep in step with app/composables/firestore/products.ts and scripts/lib/product-search.cjs. */
export function normalizeProductSearchText(value: unknown): string {
  return normalizeWith(value, /[^\p{L}\p{N}\p{M}]+/gu);
}

/** Form used before combining marks were kept: it splits Thai words at every vowel sign and tone mark. */
export function normalizeLegacyProductSearchText(value: unknown): string {
  return normalizeWith(value, /[^\p{L}\p{N}]+/gu);
}

function normalizeWith(value: unknown, separators: RegExp): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(separators, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSearchWords(value: string, normalize: SearchNormalizer = normalizeProductSearchText): string[] {
  return normalize(value).split(" ").filter(Boolean);
}

export function buildProductSearchText(product: Record<string, unknown>): string {
  return SEARCH_FIELD_KEYS
    .map((key) => normalizeProductSearchText(product[key]))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Thai has no spaces, so "กล้องฟิล์ม" is one word and its prefixes never start at "ฟิล์ม".
 * Returns the text from each later segment to the end of the word. The tail is kept whole because a name
 * can be segmented too finely: "แคนนอน" becomes "แคน" and "นอน".
 */
function getThaiWordTails(word: string): string[] {
  if (!/\p{Script=Thai}/u.test(word)) return [];
  try {
    const segments = [...new Intl.Segmenter("th", { granularity: "word" }).segment(word)];
    return segments.filter(({ index }) => index > 0).map(({ index }) => word.slice(index));
  } catch {
    // Runtime without Intl.Segmenter: whole-word prefixes still work.
    return [];
  }
}

/** Keep in step with app/composables/firestore/products.ts and scripts/lib/product-search.cjs. */
export function buildProductSearchKeywords(product: Record<string, unknown>): string[] {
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

  // Added last, so the cap drops these before any whole-word prefix.
  for (const tail of words.flatMap(getThaiWordTails)) {
    const maxPrefixLength = Math.min(tail.length, MAX_PREFIX_LENGTH);
    for (let length = 1; length <= maxPrefixLength; length += 1) {
      const prefix = tail.slice(0, length);
      if (/^\p{M}$/u.test(prefix) || CUT_BEFORE_MARK.test(tail.slice(length))) continue;
      keywords.add(prefix);
      if (keywords.size >= MAX_SEARCH_KEYWORDS) return [...keywords];
    }
  }

  return [...keywords];
}

export function getProductSearchTerms(query: string): string[] {
  const words = splitSearchWords(query).filter((word) => /[\p{L}\p{N}]/u.test(word));
  return [...new Set(words)].slice(0, MAX_QUERY_TERMS);
}

export function getLegacyProductSearchTerms(query: string): string[] {
  return [...new Set(splitSearchWords(query, normalizeLegacyProductSearchText))].slice(0, MAX_QUERY_TERMS);
}

/** Includes the source fields because a stored search_text may still be in the legacy form. */
function getSearchTextFromProduct(product: DocumentData, normalize: SearchNormalizer): string {
  return normalize([product.search_text, buildProductSearchText(product)].filter(Boolean).join(" "));
}

export function productMatchesSearchTerms(product: DocumentData, terms: string[], normalize: SearchNormalizer = normalizeProductSearchText): boolean {
  if (!terms.length) return false;
  const searchText = getSearchTextFromProduct(product, normalize);
  return terms.every((term) => searchText.includes(term));
}

function hasWordPrefix(words: string[], term: string): boolean {
  return words.some((word) => word.startsWith(term));
}

export function scoreProductSearchResult(product: DocumentData, terms: string[], normalize: SearchNormalizer = normalizeProductSearchText): number {
  const nameWords = splitSearchWords(String(product.name ?? ""), normalize);
  const skuWords = splitSearchWords(String(product.sku ?? ""), normalize);
  const brandWords = splitSearchWords(String(product.brand_name ?? ""), normalize);
  const categoryWords = splitSearchWords(String(product.category_name ?? ""), normalize);
  const searchText = getSearchTextFromProduct(product, normalize);

  return terms.reduce((score, term) => {
    if (nameWords.includes(term)) return score + 70;
    if (skuWords.includes(term)) return score + 65;
    if (brandWords.includes(term)) return score + 55;
    if (categoryWords.includes(term)) return score + 45;
    if (hasWordPrefix(nameWords, term)) return score + 40;
    if (hasWordPrefix(skuWords, term)) return score + 35;
    if (hasWordPrefix(brandWords, term)) return score + 30;
    if (hasWordPrefix(categoryWords, term)) return score + 25;
    if (searchText.includes(term)) return score + 10;
    return score;
  }, 0);
}
