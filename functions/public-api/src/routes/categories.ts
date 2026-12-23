import type { Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/v2/https";
import type { PaginatedResponse, ProductCard } from "../lib/contracts.js";
import {
  filterBrandIdsMappedToCategory,
  getDocsByIds,
  resolveActiveBrandIdsBySlug,
  resolveActiveCategoryBySlug,
} from "../lib/firestore-helpers.js";
import { notFound } from "../lib/http.js";
import { parseProductListParams, runProductList } from "../lib/product-listing.js";
import { serializeBrandForCategory, serializeCategory } from "../lib/serializers.js";

export async function listCategoriesRoute(db: Firestore) {
  const snap = await db.collection("categories").where("is_active", "==", true).orderBy("order", "asc").get();
  return {
    items: snap.docs.map((doc) => serializeCategory(doc)),
  };
}

export async function getCategoryBySlugRoute(db: Firestore, categorySlug: string) {
  const categoryDoc = await resolveActiveCategoryBySlug(db, categorySlug);
  return {
    item: serializeCategory(categoryDoc),
  };
}

export async function getCategoryBrandsRoute(db: Firestore, categorySlug: string) {
  const categoryDoc = await resolveActiveCategoryBySlug(db, categorySlug);
  const mappingsSnap = await db
    .collection("category_brands")
    .where("category_id", "==", categoryDoc.id)
    .where("is_active", "==", true)
    .orderBy("order", "asc")
    .get();

  const brandIds = mappingsSnap.docs.map((doc) => doc.get("brand_id")).filter((value): value is string => typeof value === "string" && value.length > 0);
  const brandDocs = await getDocsByIds(db.collection("brands"), brandIds);
  const brandDocMap = new Map(brandDocs.filter((doc) => doc.get("is_active") === true).map((doc) => [doc.id, doc]));

  const items = mappingsSnap.docs
    .map((mappingDoc) => {
      const brandId = String(mappingDoc.get("brand_id") ?? "");
      const brandDoc = brandDocMap.get(brandId);
      if (!brandDoc) return null;
      return serializeBrandForCategory(brandDoc, mappingDoc, categorySlug);
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  return { items };
}

export async function getCategoryBrandProductsRoute(
  db: Firestore,
  req: Request,
  categorySlug: string,
  brandSlug: string
): Promise<PaginatedResponse<ProductCard>> {
  const categoryDoc = await resolveActiveCategoryBySlug(db, categorySlug);
  const brandIds = await resolveActiveBrandIdsBySlug(db, brandSlug);
  const mappedBrandIds = await filterBrandIdsMappedToCategory(db, categoryDoc.id, brandIds);
  if (!mappedBrandIds.length) throw notFound("Category-brand mapping not found");

  return runProductList(db, parseProductListParams(req), categoryDoc.id, mappedBrandIds);
}
