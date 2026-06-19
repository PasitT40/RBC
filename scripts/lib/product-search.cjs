const SEARCH_FIELD_KEYS = ["sku", "name", "slug", "category_name", "brand_name"];
const MAX_SEARCH_KEYWORDS = 500;
const MAX_PREFIX_LENGTH = 24;

function normalizeProductSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSearchWords(value) {
  return normalizeProductSearchText(value).split(" ").filter(Boolean);
}

function buildProductSearchText(product) {
  return SEARCH_FIELD_KEYS
    .map((key) => normalizeProductSearchText(product[key]))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildProductSearchKeywords(product) {
  const keywords = new Set();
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

module.exports = {
  buildProductSearchKeywords,
  buildProductSearchText,
  normalizeProductSearchText,
};
