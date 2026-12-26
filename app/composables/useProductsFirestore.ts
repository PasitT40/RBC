import { collection, doc, getCountFromServer, getDoc, getDocs, increment, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, where, writeBatch, type QueryConstraint, type Transaction } from "firebase/firestore";
import type { OrderRecord, PageCursor, PageResult, ProductInput, ProductRecord, ProductsPageInput, ProductStatus, ReservationInput } from "./firestore/types";
import { IMAGE_UPLOAD_PROFILES, deleteStorageUrls, uploadImageAsWebP } from "./firestore/media";
import {
  assertActivatableProduct,
  assertDeletableProduct,
  assertReservableProduct,
  buildProductSearchKeywords,
  buildProductSearchText,
  getProductStatus,
  isSoftDeletedProduct,
  normalizeProductSearchText,
} from "./firestore/products";
import { normalizeProductCondition } from "./firestore/condition";
import { assertPublicReadyProduct, normalizeProductSlug, sanitizeProductImageUrls } from "./firestore/publication";
import { buildReservationDoc, cleanupReservation, newReservationRef, normalizeReservation } from "./firestore/reservations";
import { allocateNextProductSku } from "./firestore/sku";
import { globalRef } from "./firestore/utils";
import { calcSaleProfit } from "../utils/payments";

export function useProductsFirestore() {
  const { $db, $storage } = useNuxtApp() as { $db: any; $storage: any };
  const { track } = useGlobalLoading();

  const uploadImage = async (rawFile: File, folderPath: string): Promise<string | null> =>
    uploadImageAsWebP($storage, rawFile, folderPath, IMAGE_UPLOAD_PROFILES.productGallery);

  const uploadImages = async (files: File[] | undefined, folderPath: string) => {
    if (!files?.length) return [] as string[];
    const uploadedUrls = await Promise.all(files.map((file) => uploadImage(file, folderPath)));
    return uploadedUrls.filter((url): url is string => Boolean(url));
  };

  // Uploads the cover and gallery files, recording every stored URL in
  // `uploadedUrls` before validating, so the caller can remove them on any failure.
  const uploadProductFiles = async (payload: ProductInput, folderPath: string, uploadedUrls: string[]) => {
    const uploadedCoverImage = payload.cover_file ? await uploadImage(payload.cover_file, folderPath) : null;
    if (uploadedCoverImage) uploadedUrls.push(uploadedCoverImage);
    if (payload.cover_file && !uploadedCoverImage) {
      throw new Error("รูปปกอัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    }

    const uploadedImages = await uploadImages(payload.image_files, folderPath);
    uploadedUrls.push(...uploadedImages);
    assertExpectedUploads(payload.image_files, uploadedImages, "รูปสินค้า");

    return { uploadedCoverImage, uploadedImages };
  };

  const cleanupUploadedUrls = async (urls: string[]) => {
    if (!urls.length) return;
    await deleteStorageUrls($storage, urls);
  };

  const assertExpectedUploads = (selectedFiles: File[] | undefined, uploadedUrls: string[], label: string) => {
    const expectedCount = Array.isArray(selectedFiles) ? selectedFiles.length : 0;
    if (!expectedCount) return;
    if (uploadedUrls.length === expectedCount) return;

    throw new Error(`${label}อัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง`);
  };

  // Runs everything from the first upload to the final write. `uploadedUrls` is filled
  // by the task, so a failure at any step removes what was already stored.
  const withUploadRollback = async <T>(task: (uploadedUrls: string[]) => Promise<T>): Promise<T> => {
    const uploadedUrls: string[] = [];
    try {
      return await task(uploadedUrls);
    } catch (error) {
      await cleanupUploadedUrls(uploadedUrls);
      throw error;
    }
  };

  const isSlugTaken = async (slug: string, excludeId?: string) => {
    const snap = await getDocs(query(collection($db, "products"), where("slug", "==", slug)));
    return snap.docs.some((docSnap) => {
      if (docSnap.id === excludeId) return false;
      const product = { id: docSnap.id, ...docSnap.data() } as ProductRecord;
      return !isSoftDeletedProduct(product);
    });
  };

  const assertUniqueProductSlug = async (slug: string, excludeId?: string) => {
    const trimmedSlug = slug.trim();
    if (!trimmedSlug) throw new Error("Product slug is required");
    if (await isSlugTaken(trimmedSlug, excludeId)) throw new Error("Product slug already exists");
  };

  // Keeps the product's own slug when it is free, otherwise derives one from the SKU.
  const findFreeSlugForRestore = async (product: ProductRecord) => {
    const ownSlug = String(product.slug ?? "").trim();
    if (ownSlug && !(await isSlugTaken(ownSlug, product.id))) return ownSlug;

    // Products from before the SKU rollout may have no SKU; the document id is unique too.
    const base = normalizeProductSlug(`${ownSlug || product.name} ${product.sku || product.id}`);
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const candidate = attempt === 1 ? base : `${base}-${attempt}`;
      if (!(await isSlugTaken(candidate, product.id))) return candidate;
    }
    throw new Error("สร้างลิงก์สินค้าที่ไม่ซ้ำไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
  };

  // Pass `tx` to check the mapping as part of a transaction's reads.
  const assertCategoryBrandMappingExists = async (categoryId: string, brandId: string, tx?: Transaction) => {
    if (!categoryId?.trim() || !brandId?.trim()) {
      throw new Error("Product category-brand mapping is required");
    }

    const mappingRef = doc($db, "category_brands", `${categoryId}__${brandId}`);
    const mappingSnap = tx ? await tx.get(mappingRef) : await getDoc(mappingRef);
    if (!mappingSnap.exists()) {
      throw new Error("Product category-brand mapping not found");
    }

    const mapping = mappingSnap.data() as Record<string, any>;
    if (mapping.is_active === false) {
      throw new Error("Product category-brand mapping is inactive");
    }
  };

  const getProductsPage = async (input: ProductsPageInput = {}): Promise<PageResult<ProductRecord>> => {
    const pageSize = input.pageSize ?? 20;
    const constraints: QueryConstraint[] = [];

    if (input.categoryId) constraints.push(where("category_id", "==", input.categoryId));
    if (input.brandId) constraints.push(where("brand_id", "==", input.brandId));
    if (input.status) {
      constraints.push(where("status", "==", input.status));
    } else if (input.excludeSold) {
      constraints.push(where("status", "in", ["ACTIVE", "RESERVED"]));
    }
    if (typeof input.show === "boolean") constraints.push(where("show", "==", input.show));

    constraints.push(orderBy("created_at", "desc"));
    constraints.push(limit(pageSize));
    if (input.cursor) constraints.push(startAfter(input.cursor));

    const q = query(collection($db, "products"), ...constraints);
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as ProductRecord))
      .filter((item) => input.includeDeleted ? true : !isSoftDeletedProduct(item));
    const nextCursor: PageCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

    return {
      items,
      nextCursor,
      hasMore: snap.docs.length === pageSize,
    };
  };

  const getProducts = async (count = 50, options: { includeDeleted?: boolean } = {}) => {
    const page = await getProductsPage({ pageSize: count, includeDeleted: options.includeDeleted });
    return page.items;
  };

  const getAllProducts = async (options: { includeDeleted?: boolean } = {}): Promise<ProductRecord[]> => {
    const pageSize = 200;
    let cursor: PageCursor | undefined;
    const all: ProductRecord[] = [];

    while (true) {
      const page = await getProductsPage({ pageSize, includeDeleted: options.includeDeleted, cursor });
      all.push(...page.items);
      if (!page.hasMore || !page.nextCursor) break;
      cursor = page.nextCursor;
    }

    return all;
  };

  const searchProductsByKeyword = async (keyword: string, options: { includeDeleted?: boolean } = {}): Promise<ProductRecord[]> => {
    const normalized = normalizeProductSearchText(keyword);
    if (!normalized) return getAllProducts(options);

    const firstWord = normalized.split(" ")[0];
    const q = query(
      collection($db, "products"),
      where("search_keywords", "array-contains", firstWord),
      orderBy("created_at", "desc"),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as ProductRecord))
      .filter((item) => options.includeDeleted ? true : !isSoftDeletedProduct(item));
  };

  const getProductById = async (productId: string): Promise<ProductRecord | null> => {
    const pRef = doc($db, "products", productId);
    const snap = await getDoc(pRef);
    if (!snap.exists()) return null;

    const product = { id: snap.id, ...snap.data() } as ProductRecord;
    return isSoftDeletedProduct(product) ? null : product;
  };

  const createProduct = async (payload: ProductInput) => {
    const batch = writeBatch($db);
    const pRef = payload.id ? doc($db, "products", payload.id) : doc(collection($db, "products"));

    const status: ProductStatus = payload.status ?? "ACTIVE";
    const show = payload.show ?? true;
    const slug = normalizeProductSlug(payload.slug || payload.name);
    const folderPath = `products/${pRef.id}`;
    await assertUniqueProductSlug(slug, payload.id);
    if (show) {
      await assertCategoryBrandMappingExists(payload.category_id, payload.brand_id);
    }

    return withUploadRollback(async (uploadedUrls) => {
      const { uploadedCoverImage, uploadedImages } = await uploadProductFiles(payload, folderPath, uploadedUrls);
      const images = sanitizeProductImageUrls([...(payload.images ?? []), ...uploadedImages]);
      const coverImage = String(uploadedImages[0] ?? payload.cover_image ?? uploadedCoverImage ?? images[0] ?? "").trim();
      const { sku, sku_seq } = await allocateNextProductSku($db);
      assertPublicReadyProduct({
        ...payload,
        slug,
        status,
        show,
        images,
        cover_image: coverImage,
      });
      const searchableProduct = {
        ...payload,
        sku,
        slug,
        category_name: payload.category_name,
        brand_name: payload.brand_name,
      };

      batch.set(pRef, {
        sku,
        sku_seq,
        name: payload.name,
        slug,
        category_id: payload.category_id,
        category_name: payload.category_name,
        brand_id: payload.brand_id,
        brand_name: payload.brand_name,
        seo_title: payload.seo_title ?? "",
        seo_description: payload.seo_description ?? "",
        seo_image: payload.seo_image ?? "",
        tiktok_url: payload.tiktok_url ?? "",
        cost_price: payload.cost_price,
        sell_price: payload.sell_price,
        condition: normalizeProductCondition(payload.condition),
        shutter: typeof payload.shutter === "string" ? payload.shutter.trim() || null : null,
        defect_detail: payload.defect_detail ?? "",
        free_gift_detail: payload.free_gift_detail ?? "",
        cover_image: coverImage,
        images,
        status,
        show,
        is_sellable: status === "ACTIVE",
        last_status_before_sold: null,
        sold_at: null,
        sold_price: null,
        sold_channel: null,
        sold_ref: null,
        search_text: buildProductSearchText(searchableProduct),
        search_keywords: buildProductSearchKeywords(searchableProduct),
        is_deleted: false,
        deleted_at: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      batch.set(
        globalRef($db),
        {
          total_products: increment(1),
          active_products: increment(status === "ACTIVE" ? 1 : 0),
          reserved_products: increment(status === "RESERVED" ? 1 : 0),
          sold_products: increment(status === "SOLD" ? 1 : 0),
          visible_products: increment(show ? 1 : 0),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();
      return { id: pRef.id, sku };
    });
  };

  const updateProduct = async (payload: ProductInput) => {
    if (!payload.id) throw new Error("Product id is required");
    const slug = normalizeProductSlug(payload.slug || payload.name);
    await assertUniqueProductSlug(slug, payload.id);

    const pRef = doc($db, "products", payload.id);
    const readCurrent = (snap: { id: string; exists: () => boolean; data: () => any }) => {
      if (!snap.exists()) throw new Error("Product not found");
      const current = { id: snap.id, ...snap.data() } as ProductRecord;
      if (isSoftDeletedProduct(current)) throw new Error("Product not found");
      return current;
    };

    // Fail before uploading anything if the product cannot be saved.
    const initial = readCurrent(await getDoc(pRef));
    if (initial.show) {
      await assertCategoryBrandMappingExists(payload.category_id, payload.brand_id);
    }

    const removedUrls = await withUploadRollback(async (uploadedUrls) => {
      const { uploadedCoverImage, uploadedImages } = await uploadProductFiles(payload, `products/${pRef.id}`, uploadedUrls);
      const hasExplicitImages = payload.image_order !== undefined || payload.images !== undefined || payload.image_files !== undefined;
      const newCost = Number(payload.cost_price);

      // The callback may run again after a conflict: it only reads, computes and writes through `tx`.
      return runTransaction($db, async (tx) => {
        const current = readCurrent(await tx.get(pRef));
        if (current.show) {
          await assertCategoryBrandMappingExists(payload.category_id, payload.brand_id, tx);
        }

        const orderRef = typeof current.sold_ref === "string" && current.sold_ref
          ? doc($db, "orders", current.sold_ref)
          : null;
        const productCostChanged = Number.isFinite(newCost) && newCost !== Number(current.cost_price ?? 0);
        const orderSnap = orderRef && productCostChanged ? await tx.get(orderRef) : null;
        const order = orderSnap?.exists() ? orderSnap.data() as Partial<OrderRecord> : null;

        const newUrls = [...uploadedImages];
        const images = payload.image_order
          ? sanitizeProductImageUrls(payload.image_order.map((url) => url ?? newUrls.shift() ?? ""))
          : hasExplicitImages
            ? sanitizeProductImageUrls([...(payload.images ?? []), ...uploadedImages])
            : sanitizeProductImageUrls(Array.isArray(current.images) ? current.images : []);
        // With an explicit order the first image is the cover, whether new or already stored.
        const coverImage = String((payload.image_order ? images[0] ?? "" : uploadedImages[0])
          ?? payload.cover_image
          ?? uploadedCoverImage
          ?? images[0]
          ?? (hasExplicitImages ? "" : current.cover_image ?? "")).trim();
        const previousImages = Array.isArray(current.images) ? current.images : [];
        const previousCoverImage = typeof current.cover_image === "string" ? current.cover_image : "";
        const nextImageUrlSet = new Set([coverImage, ...images].filter(Boolean));
        assertPublicReadyProduct({
          ...current,
          ...payload,
          slug,
          show: current.show,
          images,
          cover_image: coverImage,
        });

        const searchableProduct = {
          ...current,
          ...payload,
          sku: current.sku,
          slug,
          category_name: payload.category_name,
          brand_name: payload.brand_name,
        };

        tx.update(pRef, {
          name: payload.name,
          slug,
          category_id: payload.category_id,
          category_name: payload.category_name,
          brand_id: payload.brand_id,
          brand_name: payload.brand_name,
          seo_title: payload.seo_title ?? current.seo_title ?? "",
          seo_description: payload.seo_description ?? current.seo_description ?? "",
          seo_image: payload.seo_image ?? current.seo_image ?? "",
          tiktok_url: payload.tiktok_url ?? current.tiktok_url ?? "",
          cost_price: payload.cost_price,
          sell_price: payload.sell_price,
          condition: normalizeProductCondition(payload.condition ?? current.condition),
          shutter: typeof payload.shutter === "string" ? payload.shutter.trim() || null : null,
          defect_detail: payload.defect_detail ?? "",
          free_gift_detail: payload.free_gift_detail ?? "",
          cover_image: coverImage,
          images,
          search_text: buildProductSearchText(searchableProduct),
          search_keywords: buildProductSearchKeywords(searchableProduct),
          updated_at: serverTimestamp(),
        });

        // A corrected cost follows the sale it belongs to. The order, not the product,
        // is the record of what was added to the totals, so the deltas and the brand
        // come from it. A cancelled sale has already been taken out of the totals.
        if (orderRef && order?.status === "CONFIRMED") {
          const costDelta = newCost - Number(order.cost_price_at_sale ?? 0);
          const newProfit = calcSaleProfit(order.sold_price, newCost, order.payments);
          const profitDelta = newProfit - Number(order.profit ?? 0);

          if (costDelta !== 0 || profitDelta !== 0) {
            tx.update(orderRef, {
              cost_price_at_sale: newCost,
              profit: newProfit,
              updated_at: serverTimestamp(),
            });

            tx.set(
              globalRef($db),
              {
                total_cost_amount: increment(costDelta),
                total_profit_amount: increment(profitDelta),
                updated_at: serverTimestamp(),
              },
              { merge: true }
            );

            if (order.brand_id) {
              tx.set(
                doc($db, "dashboard_brand_stats", String(order.brand_id)),
                {
                  cost_amount: increment(costDelta),
                  profit_amount: increment(profitDelta),
                  updated_at: serverTimestamp(),
                },
                { merge: true }
              );
            }
          }
        }

        return [...new Set([...previousImages, previousCoverImage].filter((url) => url && !nextImageUrlSet.has(url)))];
      });
    });

    await cleanupUploadedUrls(removedUrls);

    return pRef.id;
  };

  // Transaction, not a batch: a batch cannot tell that another tab already deleted the
  // product, and would take it out of the counters twice.
  const deleteProduct = async (productId: string) => {
    const pRef = doc($db, "products", productId);

    await runTransaction($db, async (tx) => {
      const snap = await tx.get(pRef);
      if (!snap.exists()) return;

      const p = { id: snap.id, ...snap.data() } as ProductRecord;
      if (isSoftDeletedProduct(p)) return;
      const status = getProductStatus(p);
      assertDeletableProduct(p);
      const show = Boolean(p.show);

      tx.update(pRef, {
        is_deleted: true,
        deleted_at: serverTimestamp(),
        show: false,
        is_sellable: false,
        updated_at: serverTimestamp(),
      });
      tx.set(
        globalRef($db),
        {
          total_products: increment(-1),
          active_products: increment(status === "ACTIVE" ? -1 : 0),
          reserved_products: increment(status === "RESERVED" ? -1 : 0),
          sold_products: increment(status === "SOLD" ? -1 : 0),
          visible_products: increment(show ? -1 : 0),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );
    });
  };

  /**
   * Inverse of deleteProduct. The product comes back hidden (show=false), so
   * visible_products is left alone. Restoring a product that is not deleted throws.
   *
   * The web SDK cannot run a query inside a transaction, so the slug is chosen just
   * before it. A product saved with the same slug in that instant would leave two
   * products sharing it; this one is hidden, and saving either in the edit form
   * reports the duplicate.
   */
  const restoreProduct = async (productId: string) => {
    const pRef = doc($db, "products", productId);
    const readDeleted = (snap: { id: string; exists: () => boolean; data: () => any }) => {
      if (!snap.exists()) throw new Error("Product not found");
      const product = { id: snap.id, ...snap.data() } as ProductRecord;
      if (!isSoftDeletedProduct(product)) throw new Error("สินค้านี้ถูกกู้คืนแล้วหรือไม่ได้ถูกลบ");
      return product;
    };

    const slug = await findFreeSlugForRestore(readDeleted(await getDoc(pRef)));

    return runTransaction($db, async (tx) => {
      const product = readDeleted(await tx.get(pRef));
      const status = getProductStatus(product);
      const slugChanged = slug !== product.slug;
      const restored = { ...product, slug };

      tx.update(pRef, {
        is_deleted: false,
        deleted_at: null,
        show: false,
        is_sellable: status === "ACTIVE",
        ...(slugChanged ? { slug } : {}),
        search_text: buildProductSearchText(restored),
        search_keywords: buildProductSearchKeywords(restored),
        updated_at: serverTimestamp(),
      });
      tx.set(
        globalRef($db),
        {
          total_products: increment(1),
          active_products: increment(status === "ACTIVE" ? 1 : 0),
          reserved_products: increment(status === "RESERVED" ? 1 : 0),
          sold_products: increment(status === "SOLD" ? 1 : 0),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      return { id: productId, slug, slugChanged };
    });
  };

  // Transaction for the same reason as deleteProduct: two tabs hiding the same product
  // must lower visible_products once.
  const toggleShow = async (productId: string, nextShow: boolean) => {
    const pRef = doc($db, "products", productId);

    await runTransaction($db, async (tx) => {
      const snap = await tx.get(pRef);
      if (!snap.exists()) throw new Error("Product not found");

      const current = { id: snap.id, ...snap.data() } as ProductRecord;
      if (isSoftDeletedProduct(current)) throw new Error("Product not found");
      if (nextShow) {
        assertPublicReadyProduct({ ...current, show: true });
        await assertCategoryBrandMappingExists(current.category_id, current.brand_id, tx);
      }
      if (Boolean(current.show) === nextShow) return;

      tx.update(pRef, { show: nextShow, updated_at: serverTimestamp() });
      tx.set(
        globalRef($db),
        {
          visible_products: increment(nextShow ? 1 : -1),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );
    });
  };

  // Without details this touches the same documents as before, so it also works where the
  // rules for `reservations` have not been deployed yet.
  const setReserved = async (productId: string, details?: ReservationInput) => {
    const pRef = doc($db, "products", productId);
    const reservation = normalizeReservation(details);
    const reservationRef = reservation ? newReservationRef($db) : null;

    const leftoverId = await runTransaction($db, async (tx) => {
      const snap = await tx.get(pRef);
      if (!snap.exists()) throw new Error("Product not found");
      const current = { id: snap.id, ...snap.data() } as ProductRecord;
      assertReservableProduct(current);
      tx.update(pRef, {
        status: "RESERVED",
        is_sellable: false,
        reservation_id: reservationRef?.id ?? null,
        updated_at: serverTimestamp(),
      });
      if (reservation && reservationRef) tx.set(reservationRef, buildReservationDoc(productId, reservation));
      tx.set(globalRef($db), { active_products: increment(-1), reserved_products: increment(1), updated_at: serverTimestamp() }, { merge: true });
      return current.reservation_id ?? null;
    });

    await cleanupReservation($db, leftoverId);
    return { reservationId: reservationRef?.id ?? null };
  };

  const setActive = async (productId: string) => {
    const pRef = doc($db, "products", productId);
    const reservationId = await runTransaction($db, async (tx) => {
      const snap = await tx.get(pRef);
      if (!snap.exists()) throw new Error("Product not found");
      const current = { id: snap.id, ...snap.data() } as ProductRecord;
      assertActivatableProduct(current);
      tx.update(pRef, {
        status: "ACTIVE",
        is_sellable: true,
        ...(current.reservation_id ? { reservation_id: null } : {}),
        updated_at: serverTimestamp(),
      });
      tx.set(globalRef($db), { active_products: increment(1), reserved_products: increment(-1), updated_at: serverTimestamp() }, { merge: true });
      return current.reservation_id ?? null;
    });

    return { cleanup: await cleanupReservation($db, reservationId) };
  };

  // Counts products that are not soft-deleted. Deleted ones are counted and subtracted
  // because documents from before the field existed have no is_deleted at all, and
  // where("is_deleted", "==", false) would skip them. Equality filters only, so no
  // composite index is needed.
  const countLiveProducts = async (...filters: QueryConstraint[]) => {
    const products = collection($db, "products");
    const [all, deleted] = await Promise.all([
      getCountFromServer(query(products, ...filters)),
      getCountFromServer(query(products, ...filters, where("is_deleted", "==", true))),
    ]);
    return Math.max(0, all.data().count - deleted.data().count);
  };

  const countProductsInCategory = async (categoryId: string) =>
    categoryId ? countLiveProducts(where("category_id", "==", categoryId)) : 0;

  const countProductsInBrand = async (brandId: string, categoryId?: string) =>
    brandId
      ? countLiveProducts(
          where("brand_id", "==", brandId),
          ...(categoryId ? [where("category_id", "==", categoryId)] : []),
        )
      : 0;

  return {
    getProductsPage: (input?: ProductsPageInput) => track(() => getProductsPage(input), "กำลังโหลดสินค้า...", { blocking: false }),
    getProducts: (count?: number, options?: { includeDeleted?: boolean }) => track(() => getProducts(count, options), "กำลังโหลดสินค้า...", { blocking: false }),
    getAllProducts: (options?: { includeDeleted?: boolean }) => track(() => getAllProducts(options), "กำลังโหลดสินค้า...", { blocking: false }),
    searchProductsByKeyword: (keyword: string, options?: { includeDeleted?: boolean }) => track(() => searchProductsByKeyword(keyword, options), "กำลังค้นหาสินค้า...", { blocking: false }),
    getProductById: (productId: string) => track(() => getProductById(productId), "กำลังโหลดข้อมูลสินค้า...", { blocking: false }),
    createProduct: (payload: ProductInput) => track(() => createProduct(payload), "กำลังบันทึกสินค้า..."),
    updateProduct: (payload: ProductInput) => track(() => updateProduct(payload), "กำลังอัปเดตสินค้า..."),
    deleteProduct: (productId: string) => track(() => deleteProduct(productId), "กำลังลบสินค้า..."),
    restoreProduct: (productId: string) => track(() => restoreProduct(productId), "กำลังกู้คืนสินค้า..."),
    countProductsInCategory: (categoryId: string) => track(() => countProductsInCategory(categoryId), "กำลังนับสินค้า...", { blocking: false }),
    countProductsInBrand: (brandId: string, categoryId?: string) => track(() => countProductsInBrand(brandId, categoryId), "กำลังนับสินค้า...", { blocking: false }),
    toggleShow: (productId: string, nextShow: boolean) => track(() => toggleShow(productId, nextShow), "กำลังอัปเดตการแสดงผลสินค้า..."),
    setReserved: (productId: string, details?: ReservationInput) => track(() => setReserved(productId, details), "กำลังอัปเดตสถานะสินค้า..."),
    setActive: (productId: string) => track(() => setActive(productId), "กำลังอัปเดตสถานะสินค้า..."),
  };
}
