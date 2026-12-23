import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/v2/https";
import type { PaginatedResponse, ProductCard } from "../lib/contracts.js";
import { buildProductRouteContext, filterBrandIdsMappedToCategory, parsePositiveInt, resolveActiveBrandIdsBySlug, resolveActiveCategoryBySlug } from "../lib/firestore-helpers.js";
import { badRequest, getQueryParam, notFound } from "../lib/http.js";
import { parseProductListParams, runProductList } from "../lib/product-listing.js";
import { getLegacyProductSearchTerms, getProductSearchTerms, normalizeLegacyProductSearchText, normalizeProductSearchText, productMatchesSearchTerms, scoreProductSearchResult } from "../lib/product-search.js";
import type { SearchNormalizer } from "../lib/product-search.js";
import { isPublicVisibleProduct } from "../lib/public-visibility.js";
import { serializeProductCard, serializeProductDetail } from "../lib/serializers.js";

const MAX_COUNTED_TERMS = 10;
const MAX_RAREST_TERM_CANDIDATES = 300;
const MAX_SLUG_CANDIDATES = 20;

export async function listProductsRoute(db: Firestore, req: Request): Promise<PaginatedResponse<ProductCard>> {
  const params = parseProductListParams(req);
  const categorySlug = getQueryParam(req, "category");
  const brandSlug = getQueryParam(req, "brand");

  const categoryId = categorySlug ? (await resolveActiveCategoryBySlug(db, categorySlug)).id : null;
  let brandIds = brandSlug ? await resolveActiveBrandIdsBySlug(db, brandSlug) : null;
  if (categoryId && brandIds) {
    brandIds = await filterBrandIdsMappedToCategory(db, categoryId, brandIds);
    if (!brandIds.length) throw notFound("Brand not found");
  }

  return runProductList(db, params, categoryId, brandIds);
}

function buildSearchableProductsQuery(db: Firestore) {
  return db
    .collection("products")
    .where("show", "==", true)
    .where("is_deleted", "==", false)
    .where("status", "==", "ACTIVE");
}

/** The term with the fewest keyword matches, or null when that cannot be determined. */
async function findRarestTerm(db: Firestore, terms: string[]): Promise<string | null> {
  const countedTerms = [...terms].sort((left, right) => right.length - left.length).slice(0, MAX_COUNTED_TERMS);
  try {
    const counts = await Promise.all(
      countedTerms.map(async (term) => {
        const snap = await buildSearchableProductsQuery(db).where("search_keywords", "array-contains", term).count().get();
        return { term, count: snap.data().count };
      })
    );
    // A zero count does not mean "no product": keywords hold word prefixes, while matching also accepts text inside a word.
    const matching = counts.filter(({ count }) => count > 0).sort((left, right) => left.count - right.count);
    return matching[0]?.term ?? null;
  } catch (error) {
    console.warn("public-api search count failed, using the broad candidate query", {
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

type SearchMatches = Map<string, DocumentSnapshot>;

/** Adds matching products to `matches` until the page is full, and returns every product it read. */
async function collectMatches(
  db: Firestore,
  terms: string[],
  limit: number,
  matches: SearchMatches,
  isMatch: (doc: DocumentSnapshot) => boolean
): Promise<DocumentSnapshot[]> {
  const candidates: DocumentSnapshot[] = [];
  const collect = (docs: DocumentSnapshot[]) => {
    candidates.push(...docs);
    for (const doc of docs) if (isMatch(doc)) matches.set(doc.id, doc);
  };

  const rarestTerm = terms.length > 1 ? await findRarestTerm(db, terms) : null;
  if (rarestTerm) {
    const snap = await buildSearchableProductsQuery(db)
      .where("search_keywords", "array-contains", rarestTerm)
      .limit(MAX_RAREST_TERM_CANDIDATES)
      .get();
    collect(snap.docs);
  }

  // Also finds products that contain the rarest term only inside a word, so it is skipped only when the page is full.
  if (matches.size < limit) {
    const snap = await buildSearchableProductsQuery(db)
      .where("search_keywords", "array-contains-any", terms)
      .limit(Math.min(Math.max(limit * 10, 50), 100))
      .get();
    collect(snap.docs);
  }

  return candidates;
}

function rankMatches(matches: SearchMatches, terms: string[], limit: number, normalize: SearchNormalizer) {
  return [...matches.values()]
    .sort((left, right) => {
      const scoreDelta = scoreProductSearchResult(right.data() ?? {}, terms, normalize) - scoreProductSearchResult(left.data() ?? {}, terms, normalize);
      if (scoreDelta !== 0) return scoreDelta;

      const leftName = String(left.get("name") ?? "");
      const rightName = String(right.get("name") ?? "");
      const nameDelta = leftName.localeCompare(rightName);
      if (nameDelta !== 0) return nameDelta;

      return left.id.localeCompare(right.id);
    })
    .slice(0, limit);
}

async function findMatchingProducts(db: Firestore, q: string, terms: string[], limit: number) {
  const matches: SearchMatches = new Map();
  const isMatch = (doc: DocumentSnapshot) => productMatchesSearchTerms(doc.data() ?? {}, terms);
  await collectMatches(db, terms, limit, matches, isMatch);

  // Products saved before Thai vowels and tone marks were kept still have the split keywords, and exist
  // alongside rebuilt ones until the backfill is complete.
  const legacyTerms = getLegacyProductSearchTerms(q);
  if (matches.size >= limit || !legacyTerms.length || legacyTerms.join(" ") === terms.join(" ")) {
    return rankMatches(matches, terms, limit, normalizeProductSearchText);
  }

  const candidates = await collectMatches(db, legacyTerms, limit, matches, isMatch);
  if (matches.size) return rankMatches(matches, terms, limit, normalizeProductSearchText);

  // Nothing matches exactly: accept the looser old comparison, which ignores tone marks.
  const looseMatches: SearchMatches = new Map(
    candidates
      .filter((doc) => productMatchesSearchTerms(doc.data() ?? {}, legacyTerms, normalizeLegacyProductSearchText))
      .map((doc) => [doc.id, doc])
  );
  return rankMatches(looseMatches, legacyTerms, limit, normalizeLegacyProductSearchText);
}

export async function searchProductsRoute(db: Firestore, req: Request): Promise<{ items: ProductCard[] }> {
  const q = getQueryParam(req, "q", 100)?.trim() ?? "";
  if (!q) throw badRequest("q is required");

  const terms = getProductSearchTerms(q);
  if (!terms.length) throw badRequest("q must include searchable text");
  const limit = parsePositiveInt(getQueryParam(req, "limit"), "limit", 10, 20);

  const docs = await findMatchingProducts(db, q, terms, limit);
  const context = await buildProductRouteContext(db, docs);
  return {
    items: docs.map((doc) => serializeProductCard(doc, context)),
  };
}

export async function getProductBySlugRoute(db: Firestore, slug: string) {
  // Hidden and deleted copies may share the slug. Equality filters keep them out without a composite index.
  const snap = await db
    .collection("products")
    .where("slug", "==", slug)
    .where("show", "==", true)
    .where("is_deleted", "==", false)
    .limit(MAX_SLUG_CANDIDATES)
    .get();
  const doc = snap.docs.find((d) => isPublicVisibleProduct(d.data() ?? {}));

  if (!doc) throw notFound("Product not found");
  const context = await buildProductRouteContext(db, [doc]);

  return {
    item: serializeProductDetail(doc, context),
  };
}
