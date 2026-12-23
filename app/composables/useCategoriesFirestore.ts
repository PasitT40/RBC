import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where, serverTimestamp, writeBatch, type DocumentData, type DocumentReference, type QueryConstraint, type QueryDocumentSnapshot, type WriteBatch } from "firebase/firestore";
import { IMAGE_UPLOAD_PROFILES, deleteStorageFolder, deleteStorageUrl, uploadImageAsWebP } from "./firestore/media";
import type { BrandRecord, CategoriesPageInput, CategoryBrandRecord, CategoryRecord, PageCursor, PageResult, SubcategoriesPageInput } from "./firestore/types";

export function useCategoriesFirestore() {
  const { $db, $storage } = useNuxtApp() as { $db: any, $storage: any };
  const { track } = useGlobalLoading();
  const toSlug = (value: string): string => value.toLowerCase().trim().replace(/\s+/g, "-");
  const normalizeName = (value: string): string => value.trim().toLowerCase();
  const uploadImage = async (rawFile: File, folderPath: string): Promise<string | null> =>
    uploadImageAsWebP($storage, rawFile, folderPath, IMAGE_UPLOAD_PROFILES.categoryOrBrandBanner);
  const deleteImage = async (url: string | null | undefined): Promise<void> => deleteStorageUrl($storage, url);
  const deleteFolder = async (folderPath: string): Promise<void> => deleteStorageFolder($storage, folderPath);
  // Runs everything from the upload to the final write, and removes the uploaded image
  // if any step fails. Do all reads and validation before calling this.
  const withImageUpload = async (
    file: File | null | undefined,
    folderPath: string,
    failureMessage: string,
    write: (uploadedImageUrl: string | null) => Promise<void>,
  ): Promise<string | null> => {
    const uploadedImageUrl = file ? await uploadImage(file, folderPath) : null;
    if (file && !uploadedImageUrl) throw new Error(failureMessage);

    try {
      await write(uploadedImageUrl);
      return uploadedImageUrl;
    } catch (error) {
      await deleteImage(uploadedImageUrl);
      throw error;
    }
  };

  const omitUndefined = (data: Record<string, any>): Record<string, any> =>
    Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

  type OrderScope = {
    categoryId?: string;
  };

  const getOrderValue = (value: unknown): number => {
    const numeric = Number(value || 0);
    return Number.isFinite(numeric) ? numeric : 0;
  };

  const normalizeOrderInput = (value: unknown): number | undefined => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 1) return undefined;
    return Math.trunc(numeric);
  };

  const getScopedOrderDocs = async (
    collectionName: string,
    scope: OrderScope = {},
    excludeDocIds: string[] = [],
  ) => {
    const constraints: QueryConstraint[] = [];
    if (collectionName === "category_brands" && scope.categoryId) {
      constraints.push(where("category_id", "==", scope.categoryId));
    }
    const snap = await getDocs(query(collection($db, collectionName), ...constraints));
    return snap.docs.filter((docSnap) => !excludeDocIds.includes(docSnap.id));
  };

  const buildNextOrderConstraints = (scope: OrderScope = {}): QueryConstraint[] => {
    const constraints: QueryConstraint[] = [];
    if (scope.categoryId) {
      constraints.push(where("category_id", "==", scope.categoryId));
    }
    constraints.push(orderBy("order", "desc"));
    constraints.push(limit(1));
    return constraints;
  };

  const chunk = <T>(items: T[], size: number): T[][] => {
    const groups: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      groups.push(items.slice(index, index + size));
    }
    return groups;
  };

  const isNameDuplicate = async (collectionName: string, name: string, excludeId?: string): Promise<boolean> => {
    const normalizedTarget = normalizeName(name);
    const snap = await getDocs(collection($db, collectionName));
    return snap.docs.some((d) => {
      if (excludeId && d.id === excludeId) return false;
      const docName = typeof d.data().name === "string" ? normalizeName(d.data().name) : "";
      return docName === normalizedTarget;
    });
  };

  // เช็คชื่อหมวดหมู่ซ้ำ (case-insensitive)
  const isCategoryNameDuplicate = async (name: string, excludeId?: string): Promise<boolean> => {
    return isNameDuplicate("categories", name, excludeId);
  };

  // "Subcategory" is only a backoffice label. Persisted data stays in global
  // brands/{brandId} plus category_brands/{categoryId__brandId}.
  const isSubcategoryNameDuplicate = async (name: string, categoryId?: string, excludeId?: string): Promise<boolean> => {
    const normalizedTarget = normalizeName(name);
    if (!normalizedTarget || !categoryId) return false;

    const snap = await getDocs(
      query(collection($db, "category_brands"), where("category_id", "==", categoryId))
    );

    return snap.docs.some((docSnap) => {
      const data = docSnap.data();
      if (excludeId && data.brand_id === excludeId) return false;
      const docName = typeof data.brand_name === "string" ? normalizeName(data.brand_name) : "";
      return docName === normalizedTarget;
    });
  };

  // paginate หมวดหมู่ (categories)
  const getCategoriesPage = async (input: CategoriesPageInput = {}): Promise<PageResult<CategoryRecord>> => {
    const pageSize = input.pageSize ?? 10;
    const constraints: QueryConstraint[] = [];

    if (typeof input.isActive === "boolean") {
      constraints.push(where("is_active", "==", input.isActive));
    }
    constraints.push(orderBy("order", "asc"));
    constraints.push(limit(pageSize));

    if (input.cursor) constraints.push(startAfter(input.cursor));

    const q = query(collection($db, "categories"), ...constraints);
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as CategoryRecord));
    const nextCursor: PageCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

    return {
      items,
      nextCursor,
      hasMore: snap.docs.length === pageSize,
    };
  };

  const getCategories = async (input: { isActive?: boolean } = {}) => {
    const items: CategoryRecord[] = [];
    let cursor: PageCursor = null;
    let hasMore = true;

    while (hasMore) {
      const page = await getCategoriesPage({ pageSize: 1000, isActive: input.isActive, cursor });
      items.push(...page.items);
      cursor = page.nextCursor;
      hasMore = page.hasMore && !!cursor;
    }

    return items;
  };

  // The first mapping in this order is the one the backoffice shows as a brand's category.
  const sortMappingDocs = <T extends QueryDocumentSnapshot<DocumentData>>(docs: T[]): T[] =>
    [...docs].sort((left, right) =>
      (left.data().order ?? Number.MAX_SAFE_INTEGER) - (right.data().order ?? Number.MAX_SAFE_INTEGER));

  // Paginate the backoffice "subcategory" view from global brands enriched with
  // one primary category_brands mapping for display only.
  const getSubcategoriesPage = async (input: SubcategoriesPageInput = {}): Promise<PageResult<(BrandRecord & {
    category_id: string | null;
    category_name: string | null;
    category_brand_id: string | null;
    category_brand_order: number | null;
  })>> => {
    const pageSize = input.pageSize ?? 20;
    const constraints: QueryConstraint[] = [];

    if (typeof input.isActive === "boolean") {
      constraints.push(where("is_active", "==", input.isActive));
    }
    constraints.push(orderBy("order", "asc"));
    constraints.push(limit(pageSize));
    if (input.cursor) constraints.push(startAfter(input.cursor));

    const q = query(collection($db, "brands"), ...constraints);
    const snap = await getDocs(q);
    const brandIds = snap.docs.map((d) => d.id);
    const primaryMappingByBrandId = new Map<string, CategoryBrandRecord>();

    for (const group of chunk(brandIds, 10)) {
      if (!group.length) continue;
      const mappingSnap = await getDocs(
        query(
          collection($db, "category_brands"),
          where("brand_id", "in", group)
        )
      );

      const sortedMappings = sortMappingDocs(mappingSnap.docs)
        .map((mappingDoc) => ({ id: mappingDoc.id, ...mappingDoc.data() } as CategoryBrandRecord));

      for (const mappingData of sortedMappings) {
        if (!mappingData.brand_id || primaryMappingByBrandId.has(mappingData.brand_id)) continue;
        primaryMappingByBrandId.set(mappingData.brand_id, mappingData);
      }
    }

    const items = snap.docs.map((d) => {
      const brandData = { id: d.id, ...d.data() } as BrandRecord;
      const mapping = primaryMappingByBrandId.get(d.id);
      return {
        ...brandData,
        category_id: mapping?.category_id ?? null,
        category_name: mapping?.category_name ?? null,
        category_brand_id: mapping?.id ?? null,
        category_brand_order: mapping?.order ?? null,
      };
    });
    const nextCursor: PageCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

    return {
      items,
      nextCursor,
      hasMore: snap.docs.length === pageSize,
    };
  };

  const getSubcategories = async (input: { isActive?: boolean } = {}) => {
    const items: (BrandRecord & {
      category_id: string | null;
      category_name: string | null;
      category_brand_id: string | null;
      category_brand_order: number | null;
    })[] = [];
    let cursor: PageCursor = null;
    let hasMore = true;

    while (hasMore) {
      const page = await getSubcategoriesPage({ pageSize: 200, isActive: input.isActive, cursor });
      items.push(...page.items);
      cursor = page.nextCursor;
      hasMore = page.hasMore && !!cursor;
    }

    return items;
  };

  const getBrandsByCategory = async (categoryId: string) => {
    if (!categoryId) return [];

    const q = query(
      collection($db, "category_brands"),
      where("category_id", "==", categoryId),
      where("is_active", "==", true)
    );
    const snap = await getDocs(q);

    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as CategoryBrandRecord))
      .sort((left, right) => (left.order ?? Number.MAX_SAFE_INTEGER) - (right.order ?? Number.MAX_SAFE_INTEGER));
  };

  // Every mapping, including switched-off ones and those without an order, for the
  // categories page. Product forms must keep using getBrandsByCategory (active only).
  const getCategoryBrandMappings = async (): Promise<CategoryBrandRecord[]> => {
    const snap = await getDocs(collection($db, "category_brands"));
    return sortMappingDocs(snap.docs).map((d) => ({ id: d.id, ...d.data() } as CategoryBrandRecord));
  };

  const getNextCollectionOrder = async (collectionName: string, scope: OrderScope = {}) => {
    if (collectionName === "category_brands" && scope.categoryId) {
      const snap = await getDocs(
        query(collection($db, collectionName), where("category_id", "==", scope.categoryId))
      );
      const maxOrder = snap.docs.reduce((currentMax, docSnap) => {
        const nextOrder = Number(docSnap.data().order || 0);
        return Math.max(currentMax, nextOrder);
      }, 0);
      return maxOrder + 1;
    }

    const q = query(collection($db, collectionName), ...buildNextOrderConstraints(scope));
    const snap = await getDocs(q);
    if (snap.empty) return 1;
    const data = snap.docs[0]?.data();
    return (data?.order || 0) + 1;
  };

  // Sibling reordering is planned from reads and returned as writes, so callers can
  // commit it in the same batch as the record being saved: a failed upload or save then
  // leaves every order untouched.
  type OrderWrite = { ref: DocumentReference; order: number };

  const planOrderShift = async (
    collectionName: string,
    scope: OrderScope,
    excludeDocIds: string[],
    shift: (order: number) => number,
  ): Promise<OrderWrite[]> => {
    const docs = await getScopedOrderDocs(collectionName, scope, excludeDocIds);
    return docs
      .map((docSnap) => {
        const current = getOrderValue(docSnap.data().order);
        return { ref: docSnap.ref, current, order: shift(current) };
      })
      .filter((item) => item.order !== item.current)
      .map(({ ref, order }) => ({ ref, order }));
  };

  const planInsertOrder = (collectionName: string, targetOrder: number, scope: OrderScope = {}, excludeDocIds: string[] = []) =>
    planOrderShift(collectionName, scope, excludeDocIds, (order) => (order >= targetOrder ? order + 1 : order));

  // currentOrder <= 0 means the record has no position yet, so it is inserted.
  const planMoveOrder = (
    collectionName: string,
    currentOrder: number,
    targetOrder: number,
    scope: OrderScope = {},
    excludeDocIds: string[] = [],
  ) => {
    if (currentOrder <= 0) return planInsertOrder(collectionName, targetOrder, scope, excludeDocIds);
    return planOrderShift(collectionName, scope, excludeDocIds, (order) => {
      if (targetOrder < currentOrder) return order >= targetOrder && order < currentOrder ? order + 1 : order;
      return order <= targetOrder && order > currentOrder ? order - 1 : order;
    });
  };

  const planCompactOrders = (collectionName: string, removedOrder: number, scope: OrderScope = {}, excludeDocIds: string[] = []) =>
    planOrderShift(collectionName, scope, excludeDocIds, (order) => (order > removedOrder ? order - 1 : order));

  const applyOrderWrites = (batch: WriteBatch, writes: OrderWrite[]) => {
    for (const { ref, order } of writes) batch.update(ref, { order });
  };

  // Create a category. The id is generated first so the image can be stored under
  // categories/[id]/ before anything is written to Firestore.
  const addCategory = async (data: { name: string; file?: File; order?: number; [key: string]: any }) => {
    const { file, order, ...firestoreData } = data;
    const requestedOrder = normalizeOrderInput(order);
    const orderToUse = requestedOrder ?? await getNextCollectionOrder("categories");
    const orderWrites = requestedOrder ? await planInsertOrder("categories", requestedOrder) : [];
    const docRef = doc(collection($db, "categories"));

    await withImageUpload(file, `categories/${docRef.id}`, "Category image upload failed", async (uploadedImageUrl) => {
      const batch = writeBatch($db);
      applyOrderWrites(batch, orderWrites);
      batch.set(docRef, {
        ...omitUndefined(firestoreData),
        slug: firestoreData.slug || toSlug(data.name),
        image_url: uploadedImageUrl,
        seo_title: firestoreData.seo_title ?? "",
        seo_description: firestoreData.seo_description ?? "",
        seo_image: firestoreData.seo_image ?? null,
        is_active: true,
        order: orderToUse,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      await batch.commit();
    });

    return docRef.id;
  };

  const addSubcategory = async (data: any) => {
    const name = `${data.name ?? ""}`.trim();
    if (!name) throw new Error("Subcategory name is required");
    if (!data.category_id) throw new Error("Category is required");
    if (await isSubcategoryNameDuplicate(name, String(data.category_id))) {
      throw new Error("Duplicate brand name in the selected category");
    }

    const brandRef = doc(collection($db, "brands"));

    // All reads and validation come before the upload, and all writes go in one batch.
    const categoryRef = doc($db, "categories", data.category_id);
    const categorySnap = await getDoc(categoryRef);
    if (!categorySnap.exists()) throw new Error("Category not found");
    const categoryData = { id: categorySnap.id, ...categorySnap.data() } as CategoryRecord;

    const requestedOrder = normalizeOrderInput(data.order);
    const orderToUse = requestedOrder ?? await getNextCollectionOrder("brands");
    const scope = { categoryId: String(data.category_id) };
    const requestedMappingOrder = normalizeOrderInput(data.categoryBrandOrder);
    const mappingOrderToUse = requestedMappingOrder ?? await getNextCollectionOrder("category_brands", scope);
    const orderWrites = [
      ...(requestedOrder ? await planInsertOrder("brands", requestedOrder) : []),
      ...(requestedMappingOrder ? await planInsertOrder("category_brands", requestedMappingOrder, scope) : []),
    ];

    await withImageUpload(data.file, `brands/${brandRef.id}`, "Brand image upload failed", async (uploadedImageUrl) => {
      const imageUrl = uploadedImageUrl ?? data.image_url ?? null;
      const batch = writeBatch($db);
      applyOrderWrites(batch, orderWrites);
      batch.set(brandRef, {
        name,
        slug: data.slug || toSlug(name),
        image_url: imageUrl,
        seo_title: data.seo_title ?? "",
        seo_description: data.seo_description ?? "",
        seo_image: data.seo_image ?? null,
        is_active: data.is_active ?? true,
        order: orderToUse,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      const mappingRef = doc($db, "category_brands", `${data.category_id}__${brandRef.id}`);
      batch.set(mappingRef, {
        category_id: data.category_id,
        category_name: categoryData.name ?? "",
        category_slug: categoryData.slug || toSlug(categoryData.name ?? data.category_id),
        brand_id: brandRef.id,
        brand_name: name,
        brand_image_url: imageUrl,
        is_active: data.is_active ?? true,
        order: mappingOrderToUse,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }, { merge: true });
      await batch.commit();
    });

    return brandRef.id;
  };

  /**
   * Update a category.
   * Pass `file` (File) to replace the image — old image is deleted automatically.
   * Name change alone requires NO Storage operations (folder = doc ID, not name).
   */
  const updateCategory = async (id: string, data: { name?: string; file?: File; is_active?: boolean; order?: number; [key: string]: any }) => {
    const docRef = doc($db, "categories", id);
    const { file, order, ...fields } = data;
    const firestoreData = omitUndefined(fields);
    const oldDoc = await getDoc(docRef);
    if (!oldDoc.exists()) throw new Error("Category not found");
    const oldImageUrl = oldDoc.data().image_url ?? null;

    // A blank order keeps the category where it is.
    const requestedOrder = normalizeOrderInput(order);
    const orderWrites = requestedOrder
      ? await planMoveOrder("categories", getOrderValue(oldDoc.data().order), requestedOrder, {}, [id])
      : [];

    const nextName = typeof firestoreData.name === "string" ? firestoreData.name : null;
    const nextSlug = nextName === null ? null : firestoreData.slug || toSlug(nextName);
    const mappingDocs = nextName === null
      ? []
      : (await getDocs(query(collection($db, "category_brands"), where("category_id", "==", id)))).docs;

    const uploadedImageUrl = await withImageUpload(file, `categories/${id}`, "Category image upload failed", async (imageUrl) => {
      const batch = writeBatch($db);
      applyOrderWrites(batch, orderWrites);
      batch.update(docRef, {
        ...firestoreData,
        ...(requestedOrder ? { order: requestedOrder } : {}),
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(nextSlug === null ? {} : { slug: nextSlug }),
        ...(Object.prototype.hasOwnProperty.call(firestoreData, "seo_image")
          ? { seo_image: firestoreData.seo_image || null }
          : {}),
        updated_at: serverTimestamp(),
      });
      for (const mappingDoc of mappingDocs) {
        batch.update(mappingDoc.ref, {
          category_name: nextName,
          category_slug: nextSlug,
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    });

    if (uploadedImageUrl && oldImageUrl) {
      await deleteImage(oldImageUrl);
    }
  };

  const deleteCategory = async (id: string) => {
    const qCatBrand = query(collection($db, "category_brands"), where("category_id", "==", id));
    const snapCatBrand = await getDocs(qCatBrand);

    const batch = writeBatch($db);
    batch.delete(doc($db, "categories", id));
    for (const mappingDoc of snapCatBrand.docs) {
      batch.delete(mappingDoc.ref);
    }
    await batch.commit();
    await deleteFolder(`categories/${id}`).catch((err) => console.error("Storage cleanup failed after category delete", err));
  };

  /**
   * Update a brand and, when `category_id` is sent, the category it is listed under.
   *
   * The backoffice shows one category per brand, but a brand may have mappings to
   * several. Only the mapping being replaced is ever removed; the others stay and get
   * the new name and image. Which one is being replaced:
   * - `previous_category_id`, when the caller sends the category it had on screen;
   * - otherwise the mapping the list shows (lowest order), but only if the brand is not
   *   yet in the chosen category. If it already is, nothing is removed, because the
   *   list may have been reordered since the form was opened.
   */
  const updateSubcategory = async (id: string, data: any) => {
    const docRef = doc($db, "brands", id);
    const oldDoc = await getDoc(docRef);
    if (!oldDoc.exists()) throw new Error("Subcategory not found");

    const oldData = oldDoc.data() as Record<string, any>;
    const nextName = typeof data.name === "string" ? data.name.trim() : (oldData.name ?? "");
    const nextIsActive = typeof data.is_active === "boolean" ? data.is_active : Boolean(oldData.is_active);

    const mappingSnap = await getDocs(query(collection($db, "category_brands"), where("brand_id", "==", id)));
    const mappings = sortMappingDocs(mappingSnap.docs);
    const categoryOf = (mapping: QueryDocumentSnapshot<DocumentData> | null | undefined): string | null =>
      mapping?.data().category_id ?? null;

    const changesCategory = Object.prototype.hasOwnProperty.call(data, "category_id");
    const targetCategoryId = changesCategory
      ? (data.category_id ? String(data.category_id) : null)
      : categoryOf(mappings[0]);
    if (targetCategoryId && await isSubcategoryNameDuplicate(nextName, targetCategoryId, id)) {
      throw new Error("Duplicate brand name in the selected category");
    }

    const requestedOrder = normalizeOrderInput(data.order);
    const orderWrites = requestedOrder
      ? await planMoveOrder("brands", getOrderValue(oldData.order), requestedOrder, {}, [id])
      : [];

    const removedMappings: QueryDocumentSnapshot<DocumentData>[] = [];
    let targetMapping: { id: string; fields: Record<string, any> } | null = null;

    if (changesCategory) {
      const targetMappingId = `${targetCategoryId}__${id}`;
      const mappingsInTarget = targetCategoryId ? mappings.filter((item) => categoryOf(item) === targetCategoryId) : [];
      const existingTarget = mappingsInTarget.find((item) => item.id === targetMappingId) ?? mappingsInTarget[0] ?? null;

      const replaced = data.previous_category_id
        ? mappings.find((item) => categoryOf(item) === String(data.previous_category_id))
        : existingTarget ? null : mappings[0];
      if (replaced && categoryOf(replaced) !== targetCategoryId) removedMappings.push(replaced);
      // The same category stored under a non-standard document id is a duplicate of the
      // mapping written below, not a link to another category.
      removedMappings.push(...mappingsInTarget.filter((item) => item.id !== targetMappingId));
      const removedIds = removedMappings.map((item) => item.id);

      const replacedCategoryId = categoryOf(replaced);
      const replacedOrder = getOrderValue(replaced?.data().order);
      if (replaced && replacedCategoryId && replacedCategoryId !== targetCategoryId && replacedOrder > 0) {
        orderWrites.push(...await planCompactOrders("category_brands", replacedOrder, { categoryId: replacedCategoryId }, removedIds));
      }

      if (targetCategoryId) {
        const categorySnap = await getDoc(doc($db, "categories", targetCategoryId));
        if (!categorySnap.exists()) throw new Error("Category not found");
        const categoryData = categorySnap.data() as Partial<CategoryRecord>;

        const scope = { categoryId: targetCategoryId };
        const currentOrder = getOrderValue(existingTarget?.data().order);
        const requestedMappingOrder = normalizeOrderInput(data.categoryBrandOrder);
        if (requestedMappingOrder) {
          orderWrites.push(...await planMoveOrder("category_brands", currentOrder, requestedMappingOrder, scope, [targetMappingId, ...removedIds]));
        }

        const linkStates = [existingTarget, replaced]
          .flatMap((mapping) => (mapping ? [mapping.data().is_active ?? nextIsActive] : []));
        targetMapping = {
          id: targetMappingId,
          fields: {
            category_id: targetCategoryId,
            category_name: categoryData.name ?? "",
            category_slug: categoryData.slug || toSlug(categoryData.name ?? targetCategoryId),
            order: requestedMappingOrder
              ?? (currentOrder > 0 ? currentOrder : await getNextCollectionOrder("category_brands", scope)),
            created_at: existingTarget?.data().created_at || serverTimestamp(),
            // Without an explicit choice, an ordinary edit must not switch on a brand that is
            // off in this category only, and a move must not switch off one that was on.
            is_active: typeof data.is_active !== "boolean" && linkStates.length
              ? linkStates.some(Boolean)
              : nextIsActive,
          },
        };
      }
    }

    const keptMappings = mappings.filter((item) => item.id !== targetMapping?.id && !removedMappings.includes(item));

    const uploadedImageUrl = await withImageUpload(data.file, `brands/${id}`, "Brand image upload failed", async (imageUrl) => {
      const nextImageUrl = imageUrl ?? (data.image_url !== undefined ? data.image_url : oldData.image_url ?? null);
      const batch = writeBatch($db);
      applyOrderWrites(batch, orderWrites);
      batch.update(docRef, {
        name: nextName,
        slug: data.slug || toSlug(nextName),
        image_url: nextImageUrl,
        seo_title: data.seo_title ?? oldData.seo_title ?? "",
        seo_description: data.seo_description ?? oldData.seo_description ?? "",
        seo_image: data.seo_image !== undefined ? (data.seo_image || null) : oldData.seo_image ?? null,
        is_active: nextIsActive,
        ...(requestedOrder ? { order: requestedOrder } : {}),
        updated_at: serverTimestamp(),
      });

      for (const mapping of removedMappings) batch.delete(mapping.ref);
      if (targetMapping) {
        batch.set(doc($db, "category_brands", targetMapping.id), {
          ...targetMapping.fields,
          brand_id: id,
          brand_name: nextName,
          brand_image_url: nextImageUrl,
          updated_at: serverTimestamp(),
        }, { merge: true });
      }
      for (const mapping of keptMappings) {
        batch.update(mapping.ref, {
          brand_name: nextName,
          brand_image_url: nextImageUrl,
          // An ordinary edit must not switch on a mapping that was switched off by itself.
          ...(typeof data.is_active === "boolean" ? { is_active: nextIsActive } : {}),
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    });

    if (uploadedImageUrl && oldData.image_url) {
      await deleteImage(oldData.image_url);
    }
  };

  const deleteSubcategory = async (id: string) => {
    const qCatBrand = query(collection($db, "category_brands"), where("brand_id", "==", id));
    const snapCatBrand = await getDocs(qCatBrand);

    const batch = writeBatch($db);
    batch.delete(doc($db, "brands", id));
    for (const mappingDoc of snapCatBrand.docs) {
      batch.delete(mappingDoc.ref);
    }
    await batch.commit();
    await deleteFolder(`brands/${id}`).catch((err) => console.error("Storage cleanup failed after brand delete", err));
  };

  return {
    getCategoriesPage: (input?: CategoriesPageInput) => track(() => getCategoriesPage(input), "กำลังโหลดหมวดหมู่...", { blocking: false }),
    getSubcategoriesPage: (input: SubcategoriesPageInput) => track(() => getSubcategoriesPage(input), "กำลังโหลดแบรนด์...", { blocking: false }),
    getCategories: (input?: { isActive?: boolean }) => track(() => getCategories(input), "กำลังโหลดหมวดหมู่...", { blocking: false }),
    getSubcategories: (input?: { isActive?: boolean }) => track(() => getSubcategories(input), "กำลังโหลดแบรนด์...", { blocking: false }),
    getBrandsByCategory: (categoryId: string) => track(() => getBrandsByCategory(categoryId), "กำลังโหลดแบรนด์...", { blocking: false }),
    getCategoryBrandMappings: () => track(() => getCategoryBrandMappings(), "กำลังโหลดแบรนด์...", { blocking: false }),
    addCategory: (data: { name: string; file?: File; order?: number; [key: string]: any }) => track(() => addCategory(data), "กำลังบันทึกหมวดหมู่..."),
    addSubcategory: (data: any) => track(() => addSubcategory(data), "กำลังบันทึกแบรนด์..."),
    updateCategory: (id: string, data: { name?: string; file?: File; is_active?: boolean; order?: number; [key: string]: any }) => track(() => updateCategory(id, data), "กำลังอัปเดตหมวดหมู่..."),
    updateSubcategory: (id: string, data: any) => track(() => updateSubcategory(id, data), "กำลังอัปเดตแบรนด์..."),
    deleteCategory: (id: string) => track(() => deleteCategory(id), "กำลังลบหมวดหมู่..."),
    deleteSubcategory: (id: string) => track(() => deleteSubcategory(id), "กำลังลบแบรนด์..."),
    uploadImage,
    deleteFolder,
    isCategoryNameDuplicate,
    isSubcategoryNameDuplicate,
  };
}
