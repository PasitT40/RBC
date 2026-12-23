// Search rules: keep in step with app/composables/firestore/products.ts
// and functions/public-api/src/lib/product-search.ts.
const SEARCH_FIELD_KEYS = ["sku", "name", "slug", "category_name", "brand_name"];
const MAX_SEARCH_KEYWORDS = 500;
const MAX_PREFIX_LENGTH = 24;
// A prefix cut just before a vowel sign or tone mark is not something people type. The
// silencing mark ("ฟิล" from "ฟิล์ม") is the exception: words are often typed without it.
const CUT_BEFORE_MARK = /^(?!\u0E4C)\p{M}/u;

function normalizeProductSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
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

let thaiSegmenter;

function getThaiSegmenter() {
  if (thaiSegmenter === undefined) {
    try {
      thaiSegmenter = new Intl.Segmenter("th", { granularity: "word" });
    } catch {
      thaiSegmenter = null;
    }
  }
  return thaiSegmenter;
}

// Thai is written without spaces, so "กล้องฟิล์ม" is one word here. These extra prefixes
// start at each later word boundary and run to the end of the word, which lets "ฟิล์ม"
// find it even where the segmenter splits a name such as "แคนนอน" in two.
function getThaiInnerPrefixes(word) {
  const segmenter = /\p{Script=Thai}/u.test(word) ? getThaiSegmenter() : null;
  if (!segmenter) return [];

  const prefixes = [];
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

  for (const word of words) {
    for (const prefix of getThaiInnerPrefixes(word)) {
      keywords.add(prefix);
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
