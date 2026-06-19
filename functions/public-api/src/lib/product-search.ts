import type { DocumentData } from "firebase-admin/firestore";

const SEARCH_FIELD_KEYS = ["sku", "name", "slug", "category_name", "brand_name"] as const;
const MAX_SEARCH_KEYWORDS = 500;
const MAX_PREFIX_LENGTH = 24;
const MAX_QUERY_TERMS = 30;

export function normalizeProductSearchText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSearchWords(value: string): string[] {
  return normalizeProductSearchText(value).split(" ").filter(Boolean);
}

export function buildProductSearchText(product: Record<string, unknown>): string {
  return SEARCH_FIELD_KEYS
    .map((key) => normalizeProductSearchText(product[key]))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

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

  return [...keywords];
}

export function getProductSearchTerms(query: string): string[] {
  return [...new Set(splitSearchWords(query))].slice(0, MAX_QUERY_TERMS);
}

function getSearchTextFromProduct(product: DocumentData): string {
  const storedSearchText = normalizeProductSearchText(product.search_text);
  return storedSearchText || buildProductSearchText(product);
}

export function productMatchesSearchTerms(product: DocumentData, terms: string[]): boolean {
  if (!terms.length) return false;
  const searchText = getSearchTextFromProduct(product);
  return terms.every((term) => searchText.includes(term));
}

function hasWordPrefix(words: string[], term: string): boolean {
  return words.some((word) => word.startsWith(term));
}

export function scoreProductSearchResult(product: DocumentData, terms: string[]): number {
  const nameWords = splitSearchWords(String(product.name ?? ""));
  const skuWords = splitSearchWords(String(product.sku ?? ""));
  const brandWords = splitSearchWords(String(product.brand_name ?? ""));
  const categoryWords = splitSearchWords(String(product.category_name ?? ""));
  const searchText = getSearchTextFromProduct(product);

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
