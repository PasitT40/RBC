<script setup lang="ts">
import { useForm } from "vee-validate";
import * as yup from "yup";
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import { useUnsavedChangesGuard } from "~/composables/useUnsavedChangesGuard";
import { parsePriceInput, snapshotForm } from "~/utils/productForm";
import ProductEditorForm from "../../components/products/ProductEditorForm.vue";
import { normalizeProductCondition } from "../../composables/firestore/condition";
import type { ProductRecord } from "../../composables/firestore/types";
import StatusBadge from "~/components/products/StatusBadge.vue";
import PostTextDialog from "~/components/products/PostTextDialog.vue";
import { isInStock } from "~/utils/productState";
import { useConfirmPrompt } from "~/composables/useConfirmPrompt";
import { getProductStatus, isSoftDeletedProduct } from "../../composables/firestore/products";
import { isValidProductSlug, normalizeProductSlug, sanitizeProductImageUrls } from "../../composables/firestore/publication";

type SelectOption = {
  title: string;
  value: string;
  props?: { disabled: boolean };
};

type ProductEditFormValues = {
  name: string;
  seo_title: string;
  seo_description: string;
  seo_image: string;
  tiktok_url: string;
  category_id: string;
  brand_id: string;
  cost_price: number | undefined;
  sell_price: number | undefined;
  condition: number;
  shutter: string | null;
  defect_detail: string;
  free_gift_detail: string;
  image_files: File[];
};

type ImageEntry =
  | { kind: "existing"; url: string }
  | { kind: "file"; file: File };

const MAX_DETAIL_IMAGES = 10;

const route = useRoute();
const router = useRouter();
const listUrl = useProductListUrl();
const appToast = useAppToast();
const { getCategories, getBrandsByCategory } = useCategoriesFirestore();
const { getProductById, updateProduct } = useProductsFirestore();

const loading = ref(false);
const pageLoading = ref(true);
const loadError = ref("");
const isSaved = ref(false);
const savedSnapshot = ref<string | null>(null);
const taxonomyRefreshing = ref(false);
const taxonomyError = ref("");
const brandLoading = ref(false);
const seoPanelOpen = ref(false);
const categories = ref<Record<string, any>[]>([]);
const brandMappings = ref<Record<string, any>[]>([]);
const product = ref<ProductRecord | null>(null);
const imageEntries = ref<ImageEntry[]>([]);
const isHydrating = ref(false);
const derivedCoverImageUrl = ref("");

const routeId = computed(() => String(route.params.id ?? ""));

const schema = yup.object({
  name: yup.string().trim().required("กรุณากรอกชื่อสินค้า"),
  seo_title: yup.string().nullable().default(""),
  seo_description: yup.string().nullable().default(""),
  seo_image: yup
    .string()
    .transform((value, originalValue) => (originalValue === "" || originalValue === null ? undefined : value))
    .url("ลิงก์รูป SEO ยังไม่ถูกต้อง")
    .nullable()
    .optional(),
  tiktok_url: yup
    .string()
    .transform((value, originalValue) => (originalValue === "" || originalValue === null ? undefined : value))
    .url("ลิงก์ TikTok ยังไม่ถูกต้อง")
    .nullable()
    .optional(),
  category_id: yup.string().required("กรุณาเลือกหมวดหมู่"),
  brand_id: yup.string().required("กรุณาเลือกแบรนด์"),
  cost_price: yup
    .number()
    .typeError("กรุณากรอกราคาทุน")
    .min(0, "ราคาทุนต้องเป็น 0 หรือมากกว่า")
    .required("กรุณากรอกราคาทุน"),
  sell_price: yup
    .number()
    .typeError("กรุณากรอกราคาขาย")
    .min(0, "ราคาขายต้องเป็น 0 หรือมากกว่า")
    .required("กรุณากรอกราคาขาย"),
  condition: yup
    .number()
    .typeError("กรุณาระบุสภาพสินค้า")
    .min(0, "สภาพสินค้าต้องอยู่ระหว่าง 0 ถึง 5")
    .max(5, "สภาพสินค้าต้องอยู่ระหว่าง 0 ถึง 5")
    .test("step", "สภาพสินค้าต้องเพิ่มทีละ 0.5", (value) =>
      typeof value === "number" ? Number.isInteger(value * 2) : false)
    .required("กรุณาระบุสภาพสินค้า"),
  shutter: yup
    .string()
    .transform((value, originalValue) => (originalValue === "" || originalValue === null ? null : value))
    .nullable()
    .optional(),
  defect_detail: yup.string().trim().required("กรุณากรอกรายละเอียดตำหนิ"),
  free_gift_detail: yup.string().trim().default(""),
  image_files: yup.array().of(yup.mixed<File>()).nullable(),
});

const { handleSubmit, setFieldValue, setFieldError, setValues, values, resetForm } = useForm<ProductEditFormValues>({
  validationSchema: schema,
  initialValues: {
    name: "",
    seo_title: "",
    seo_description: "",
    seo_image: "",
    tiktok_url: "",
    category_id: "",
    brand_id: "",
    cost_price: undefined,
    sell_price: undefined,
    condition: 4,
    shutter: null,
    defect_detail: "",
    free_gift_detail: "",
    image_files: [],
  },
});

const categoryOptions = computed<SelectOption[]>(() => {
  const options: SelectOption[] = categories.value
    .filter((item) => item.is_active !== false)
    .map((item) => ({
      title: item.name,
      value: item.id,
    }));

  // หมวดหมู่เดิมถูกปิดหรือลบไปแล้ว: แสดงชื่อให้รู้ว่าคืออะไร แทนที่จะเห็นเป็นรหัส แต่เลือกกลับไม่ได้
  const current = product.value;
  if (categories.value.length && current?.category_id && !options.some((item) => item.value === current.category_id)) {
    options.push({
      title: `${current.category_name || "หมวดหมู่เดิม"} (ใช้ไม่ได้แล้ว กรุณาเลือกใหม่)`,
      value: current.category_id,
      props: { disabled: true },
    });
  }
  return options;
});

const brandOptions = computed<SelectOption[]>(() =>
  brandMappings.value.map((item) => ({
    title: item.brand_name,
    value: item.brand_id,
  }))
);

const existingPreviewUrls = computed(() =>
  imageEntries.value
    .filter((entry): entry is Extract<ImageEntry, { kind: "existing" }> => entry.kind === "existing")
    .map((entry) => entry.url)
);

// ชื่อไม่เปลี่ยน ลิงก์ต้องไม่เปลี่ยน ทั้งลิงก์ที่เคยแชร์ไว้และลิงก์ที่เติม SKU ตอนกู้คืนจะได้ใช้ต่อได้
const slugPreview = computed(() => {
  const nextSlug = normalizeProductSlug(values.name ?? "");
  const storedSlug = product.value?.slug ?? "";
  const isSameName = nextSlug === normalizeProductSlug(product.value?.name ?? "");
  return isSameName && isValidProductSlug(storedSlug) ? storedSlug : nextSlug;
});

// สภาพสินค้าเดิมเป็นข้อความที่แปลงเป็นคะแนนไม่ได้ ฟอร์มจะขึ้นค่าเริ่มต้นแทน จึงต้องบอกก่อนบันทึกทับ
const unreadableCondition = computed(() => {
  const stored: unknown = product.value?.condition;
  if (stored === undefined || stored === null || stored === "") return "";
  return Number.isNaN(normalizeProductCondition(stored, Number.NaN)) ? String(stored) : "";
});

const displayStatus = computed(() =>
  product.value && isSoftDeletedProduct(product.value) ? "DELETED" : getProductStatus(product.value)
);

const syncImageFilesField = () => {
  setFieldValue(
    "image_files",
    imageEntries.value
      .filter((entry): entry is Extract<ImageEntry, { kind: "file" }> => entry.kind === "file")
      .map((entry) => entry.file)
  );
};

const loadCategories = async () => {
  categories.value = await getCategories({ isActive: true });
};

// เปลี่ยนหมวดหมู่เร็ว ๆ คำตอบเก่าอาจมาทีหลัง ต้องไม่เอาแบรนด์ของหมวดเดิมมาทับหมวดปัจจุบัน
let brandRequestId = 0;
const loadBrands = async (categoryId: string): Promise<boolean> => {
  const requestId = ++brandRequestId;
  brandLoading.value = Boolean(categoryId);
  try {
    const mappings = categoryId ? await getBrandsByCategory(categoryId) : [];
    if (requestId !== brandRequestId) return false;
    brandMappings.value = mappings;
    return true;
  } catch (error) {
    if (requestId !== brandRequestId) return false;
    throw error;
  } finally {
    if (requestId === brandRequestId) brandLoading.value = false;
  }
};

const keepBrandIfAvailable = (brandId: string) => {
  const isAvailable = brandMappings.value.some((item) => item.brand_id === brandId);
  setFieldValue("brand_id", isAvailable ? brandId : "", false);
};

const refreshTaxonomy = async () => {
  taxonomyRefreshing.value = true;
  try {
    await loadCategories();
    if (values.category_id) {
      if (await loadBrands(values.category_id)) keepBrandIfAvailable(values.brand_id);
    } else {
      brandMappings.value = [];
    }
    taxonomyError.value = "";
    appToast.success("โหลดรายการใหม่แล้ว");
  } catch (error) {
    console.error("รีเฟรชหมวดหมู่และแบรนด์ไม่สำเร็จ", error);
    appToast.error(error, "โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ");
  } finally {
    taxonomyRefreshing.value = false;
  }
};

const applyExistingImages = (images: string[]) => {
  // ไม่ตัดจำนวน: รูปที่ไม่อยู่ในรายการนี้จะถูกลบไฟล์ทิ้งตอนบันทึก
  imageEntries.value = images.map((url) => ({ kind: "existing", url }));
  syncImageFilesField();
};

const onDetailSelected = (files: File | File[] | null) => {
  const nextFiles = (Array.isArray(files) ? files : files ? [files] : []).slice(0, MAX_DETAIL_IMAGES);
  imageEntries.value = nextFiles.map((file) => ({
    kind: "file",
    file,
  }));
  syncImageFilesField();
};

const reorderExistingImages = (urls: string[]) => {
  imageEntries.value = urls.map((url) => ({ kind: "existing", url }));
  syncImageFilesField();
};

const removeDetailImage = (index: number) => {
  imageEntries.value = imageEntries.value.filter((_, itemIndex) => itemIndex !== index);
  syncImageFilesField();
};

const revokeDerivedCoverImageUrl = () => {
  if (derivedCoverImageUrl.value.startsWith("blob:")) {
    URL.revokeObjectURL(derivedCoverImageUrl.value);
  }
  derivedCoverImageUrl.value = "";
};

const takeSnapshot = () =>
  snapshotForm({
    values: { ...values, image_files: [] },
    // ลำดับและการลบรูปเดิมอยู่นอกฟอร์ม ต้องเทียบแยก
    images: imageEntries.value.map((entry) => (entry.kind === "existing" ? entry.url : entry.file)),
  });

const isDirty = computed(() => !isSaved.value && savedSnapshot.value !== null && takeSnapshot() !== savedSnapshot.value);
const { leaveDialogOpen, settleLeave } = useUnsavedChangesGuard(() => isDirty.value);

const editorForm = ref<InstanceType<typeof ProductEditorForm> | null>(null);
const postDialog = ref<InstanceType<typeof PostTextDialog> | null>(null);
const actionsTarget = ref<HTMLElement | null>(null);
const actionsMenu = ref<{ close: () => void } | null>(null);
const canCopyPost = computed(() => Boolean(product.value && isInStock(product.value)));
const copyLink = computed(() => ({ path: "/products/create", query: { copyFrom: product.value?.id } }));
const openPostText = () => {
  if (product.value) postDialog.value?.open(product.value);
};

const { isOpen: replaceDialogOpen, ask: askReplaceImages, settle: settleReplaceImages } = useConfirmPrompt();
const confirmReplaceImages = async () => (imageEntries.value.length ? askReplaceImages() : true);

const goBack = () => {
  router.push(listUrl.value);
};

watch(
  () => values.category_id,
  async (categoryId) => {
    // ระหว่างเติมข้อมูลลงฟอร์ม แบรนด์ถูกโหลดและตั้งค่าไว้แล้ว
    if (isHydrating.value) return;

    const previousBrandId = values.brand_id;
    brandMappings.value = [];
    setFieldValue("brand_id", "", false);

    try {
      if ((await loadBrands(categoryId)) && categoryId) keepBrandIfAvailable(previousBrandId);
      taxonomyError.value = "";
    } catch (error) {
      console.error("โหลดแบรนด์ไม่สำเร็จ", error);
      taxonomyError.value = appToast.resolveErrorMessage(error, "โหลดแบรนด์ไม่สำเร็จ");
    }
  }
);

watch(
  imageEntries,
  (entries) => {
    revokeDerivedCoverImageUrl();
    const firstEntry = entries[0];
    if (!firstEntry) return;
    derivedCoverImageUrl.value = firstEntry.kind === "existing" ? firstEntry.url : URL.createObjectURL(firstEntry.file);
  },
  { deep: true, immediate: true }
);

const hydrateForm = async () => {
  pageLoading.value = true;
  loadError.value = "";
  savedSnapshot.value = null;

  try {
    await loadCategories();

    const foundProduct = await getProductById(routeId.value);
    if (!foundProduct) {
      appToast.error("ไม่พบสินค้า");
      router.replace("/products");
      return;
    }

    product.value = foundProduct;
    isHydrating.value = true;
    await loadBrands(foundProduct.category_id);
    const isBrandAvailable = brandMappings.value.some((item) => item.brand_id === foundProduct.brand_id);

    const nextFormValues = {
      name: foundProduct.name ?? "",
      seo_title: foundProduct.seo_title ?? "",
      seo_description: foundProduct.seo_description ?? "",
      seo_image: foundProduct.seo_image ?? "",
      tiktok_url: foundProduct.tiktok_url ?? "",
      category_id: foundProduct.category_id ?? "",
      // แบรนด์ที่ถูกลบหรือปิดต้องเลือกใหม่ เว้นว่างไว้ให้คำเตือนขึ้น แทนที่จะเห็นเป็นรหัส
      brand_id: isBrandAvailable ? foundProduct.brand_id : "",
      cost_price: typeof foundProduct.cost_price === "number" ? foundProduct.cost_price : undefined,
      sell_price: typeof foundProduct.sell_price === "number" ? foundProduct.sell_price : undefined,
      condition: normalizeProductCondition(foundProduct.condition),
      shutter: foundProduct.shutter == null ? null : String(foundProduct.shutter),
      defect_detail: foundProduct.defect_detail ?? "",
      free_gift_detail: foundProduct.free_gift_detail ?? "",
      image_files: [],
    } satisfies ProductEditFormValues;

    resetForm({ values: nextFormValues });
    // รูปแรกคือรูปปก สินค้าเก่าบางตัวเก็บรูปปกแยกไว้หรือไม่ได้อยู่ลำดับแรก
    applyExistingImages(sanitizeProductImageUrls([
      foundProduct.cover_image ?? "",
      ...(Array.isArray(foundProduct.images) ? foundProduct.images : []),
    ]));

    // ProductEditorForm mounts its Vee fields after the loading gate flips off.
    // Re-apply current values on the next tick so registered fields receive them.
    await nextTick();
    setValues(nextFormValues, false);
    seoPanelOpen.value = Boolean(nextFormValues.seo_title || nextFormValues.seo_description || nextFormValues.seo_image);
    savedSnapshot.value = takeSnapshot();
  } catch (error) {
    console.error("โหลดข้อมูลสินค้าไม่สำเร็จ", error);
    loadError.value = appToast.resolveErrorMessage(error, "โหลดข้อมูลสินค้าไม่สำเร็จ");
  } finally {
    isHydrating.value = false;
    pageLoading.value = false;
  }
};

const submit = handleSubmit(async (formValues) => {
  if (loading.value || isSaved.value) return;

  if (!product.value?.id) {
    appToast.error("ไม่พบสินค้า");
    return;
  }

  const selectedCategory = categories.value.find((item) => item.id === formValues.category_id);
  const selectedBrand = brandMappings.value.find((item) => item.brand_id === formValues.brand_id);

  if (!selectedCategory || !selectedBrand) {
    setFieldError(selectedCategory ? "brand_id" : "category_id", "รายการนี้ใช้ไม่ได้แล้ว กรุณาเลือกใหม่");
    void editorForm.value?.showErrors();
    return;
  }

  loading.value = true;

  try {
    const existingImages = imageEntries.value
      .filter((entry): entry is Extract<ImageEntry, { kind: "existing" }> => entry.kind === "existing")
      .map((entry) => entry.url);
    const imageFiles = imageEntries.value
      .filter((entry): entry is Extract<ImageEntry, { kind: "file" }> => entry.kind === "file")
      .map((entry) => entry.file);
    const nextSlug = slugPreview.value;

    await updateProduct({
      id: product.value.id,
      name: formValues.name.trim(),
      slug: nextSlug,
      category_id: selectedCategory.id,
      category_name: selectedCategory.name ?? "",
      brand_id: selectedBrand.brand_id,
      brand_name: selectedBrand.brand_name ?? "",
      seo_title: formValues.seo_title?.trim() ?? "",
      seo_description: formValues.seo_description?.trim() ?? "",
      seo_image: formValues.seo_image?.trim() ?? "",
      tiktok_url: formValues.tiktok_url?.trim() ?? "",
      cost_price: Number(formValues.cost_price),
      sell_price: Number(formValues.sell_price),
      condition: normalizeProductCondition(formValues.condition),
      shutter: formValues.shutter || null,
      defect_detail: formValues.defect_detail?.trim() ?? "",
      free_gift_detail: formValues.free_gift_detail?.trim() ?? "",
      images: existingImages,
      image_files: imageFiles,
    });

    isSaved.value = true;
    appToast.success("บันทึกการแก้ไขแล้ว");
    router.push(listUrl.value);
  } catch (error) {
    console.error("บันทึกการแก้ไขไม่สำเร็จ", error);
    appToast.error(error, "บันทึกการแก้ไขไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
}, () => editorForm.value?.showErrors());

onMounted(hydrateForm);

onBeforeUnmount(() => {
  revokeDerivedCoverImageUrl();
  resetForm();
});
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle">
      <span v-if="product" class="edit-sub"><span class="rbc-num">{{ product.sku || "ไม่มี SKU" }}</span><StatusBadge :status="displayStatus" /></span>
    </TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions">
      <template v-if="product">
        <UiButton v-if="canCopyPost" class="rbc-hide-phone" icon="mdi-text-box-outline" @click="openPostText">คัดลอกข้อความโพสต์</UiButton>
        <UiButton class="rbc-hide-phone" icon="mdi-content-copy" :to="copyLink">คัดลอกเป็นสินค้าใหม่</UiButton>
        <span class="rbc-only-phone"><UiButton variant="ghost" icon-only icon="mdi-dots-vertical" aria-label="ตัวเลือกเพิ่มเติม" aria-haspopup="menu" @click="actionsTarget = $event.currentTarget as HTMLElement" /></span>
      </template>
    </TopbarTeleport>

    <ProductEditorForm
      ref="editorForm"
      v-model:seo-panel-open="seoPanelOpen"
      save-label="บันทึกการแก้ไข"
      :product="product"
      :save-loading="loading"
      :load-error="loadError"
      :page-loading="pageLoading"
      :confirm-replace-images="confirmReplaceImages"
      :category-options="categoryOptions"
      :brand-options="brandOptions"
      :brand-loading="brandLoading"
      :taxonomy-error="taxonomyError"
      :taxonomy-refresh-loading="taxonomyRefreshing"
      :slug="slugPreview"
      :cover-url="derivedCoverImageUrl"
      :image-count="imageEntries.length"
      :cost-price="parsePriceInput(values.cost_price)"
      :sell-price="parsePriceInput(values.sell_price)"
      :preview-urls="existingPreviewUrls"
      @cancel="goBack"
      @submit="submit()"
      @retry-load="hydrateForm"
      @refresh-taxonomy="refreshTaxonomy"
      @select-images="onDetailSelected"
      @reorder-previews="reorderExistingImages"
      @remove-preview="removeDetailImage"
    >
      <template #notices>
        <UiNotice v-if="unreadableCondition" tone="warn">
          สภาพสินค้าเดิมคือ <b>"{{ unreadableCondition }}"</b> ซึ่งแปลงเป็นคะแนนไม่ได้ ฟอร์มจึงขึ้นค่าเริ่มต้นไว้ ตรวจคะแนนสภาพสินค้าก่อนบันทึก
        </UiNotice>
      </template>
      <template #status>
        <span v-if="isDirty" class="is-dirty"><v-icon icon="mdi-alert-outline" size="16" />มีการแก้ไขที่ยังไม่ได้บันทึก</span>
        <span v-else>ยังไม่มีการแก้ไข</span>
      </template>
    </ProductEditorForm>

    <UiMenu ref="actionsMenu" :target="actionsTarget" label="ตัวเลือกเพิ่มเติม" @close="actionsTarget = null">
      <UiMenuItem v-if="canCopyPost" icon="mdi-text-box-outline" label="คัดลอกข้อความโพสต์" @click="actionsMenu?.close(); openPostText()" />
      <UiMenuItem icon="mdi-content-copy" label="คัดลอกเป็นสินค้าใหม่" :to="copyLink" @click="actionsMenu?.close()" />
    </UiMenu>
    <PostTextDialog ref="postDialog" :has-unsaved-changes="isDirty" />

    <ConfirmDialog
      :model-value="leaveDialogOpen"
      title="ออกโดยไม่บันทึก?"
      text="ข้อมูลที่แก้ไว้ในหน้านี้ยังไม่ได้บันทึก ถ้าออกตอนนี้ข้อมูลจะหายไป"
      confirm-label="ออกโดยไม่บันทึก"
      cancel-label="อยู่หน้านี้ต่อ"
      @confirm="settleLeave(true)"
      @cancel="settleLeave(false)"
    />
    <ConfirmDialog
      :model-value="replaceDialogOpen"
      title="แทนที่รูปเดิม?"
      :text="`รูปเดิมทั้งหมด ${imageEntries.length} รูปจะถูกแทนที่ด้วยรูปใหม่`"
      confirm-label="แทนที่รูป"
      @confirm="settleReplaceImages(true)"
      @cancel="settleReplaceImages(false)"
    />
  </div>
</template>

<style scoped>
.edit-sub { display: inline-flex; align-items: center; gap: 8px; }
</style>
