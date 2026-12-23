<script setup lang="ts">
import { useForm } from "vee-validate";
import * as yup from "yup";
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import { useUnsavedChangesGuard } from "~/composables/useUnsavedChangesGuard";
import { parsePriceInput, snapshotForm } from "~/utils/productForm";
import ProductEditorForm from "../../components/products/ProductEditorForm.vue";
import { normalizeProductCondition } from "../../composables/firestore/condition";
import type { ProductRecord } from "../../composables/firestore/types";
import { PRODUCT_STATUS_META } from "~/utils/productStatus";
import { useConfirmPrompt } from "~/composables/useConfirmPrompt";
import { getProductStatus, isSoftDeletedProduct } from "../../composables/firestore/products";
import { getPublicProductIssues, isValidProductSlug, normalizeProductSlug, sanitizeProductImageUrls } from "../../composables/firestore/publication";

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

const { handleSubmit, setFieldValue, setValues, values, resetForm } = useForm<ProductEditFormValues>({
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

const derivedCoverImageLabel = computed(() => {
  const firstEntry = imageEntries.value[0];
  if (!firstEntry) return "";
  return firstEntry.kind === "existing" ? firstEntry.url : firstEntry.file.name;
});

const formatDateTime = (value: unknown) => {
  const date =
    typeof (value as { toDate?: () => Date })?.toDate === "function"
      ? (value as { toDate: () => Date }).toDate()
      : value
        ? new Date(value as string | number | Date)
        : null;

  if (!date || Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const formatCurrency = (value: number | null | undefined) => {
  if (typeof value !== "number" || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat("th-TH").format(value);
};

const displayStatus = computed<keyof typeof PRODUCT_STATUS_META>(() =>
  product.value && isSoftDeletedProduct(product.value) ? "DELETED" : getProductStatus(product.value)
);

const statusMeta = computed(() => PRODUCT_STATUS_META[displayStatus.value]);

const currentCoverImageUrl = computed(() => {
  if (derivedCoverImageUrl.value) return derivedCoverImageUrl.value;
  if (typeof product.value?.cover_image === "string" && product.value.cover_image.trim()) {
    return product.value.cover_image.trim();
  }
  return "";
});

const currentImageCount = computed(() => {
  const imageCount = Array.isArray(product.value?.images) ? product.value?.images.length : 0;
  if (imageEntries.value.length) return imageEntries.value.length;
  return imageCount;
});

const publicReadinessIssues = computed(() =>
  getPublicProductIssues({
    name: values.name,
    slug: slugPreview.value,
    category_id: values.category_id,
    brand_id: values.brand_id,
    cost_price: parsePriceInput(values.cost_price),
    sell_price: parsePriceInput(values.sell_price),
    condition: values.condition,
    shutter: values.shutter || null,
    defect_detail: values.defect_detail,
    free_gift_detail: values.free_gift_detail,
    images: imageEntries.value.map((entry) => (entry.kind === "existing" ? entry.url : entry.file.name)),
    show: Boolean(product.value?.show),
  })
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
    appToast.success("รีเฟรชหมวดหมู่และแบรนด์สำเร็จ");
  } catch (error) {
    console.error("รีเฟรชหมวดหมู่และแบรนด์ไม่สำเร็จ", error);
    appToast.error(error, "รีเฟรชหมวดหมู่และแบรนด์ไม่สำเร็จ");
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

const { leaveDialogOpen, settleLeave } = useUnsavedChangesGuard(
  () => !isSaved.value && savedSnapshot.value !== null && takeSnapshot() !== savedSnapshot.value
);

const { isOpen: replaceDialogOpen, ask: askReplaceImages, settle: settleReplaceImages } = useConfirmPrompt();
const confirmReplaceImages = async () => (imageEntries.value.length ? askReplaceImages() : true);

const goBack = () => {
  router.push("/products");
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
    appToast.error("เลือกหมวดหมู่และแบรนด์ให้ครบก่อนบันทึก");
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

    appToast.success("อัปเดตสินค้าสำเร็จ");
    isSaved.value = true;
    router.push("/products");
  } catch (error) {
    console.error("อัปเดตสินค้าไม่สำเร็จ", error);
    appToast.error(error, "อัปเดตสินค้าไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
}, ({ errors }) => {
  // ช่อง SEO อยู่ในแผงที่พับไว้ ถ้าไม่เปิดให้ ผู้ใช้จะไม่เห็นว่าผิดตรงไหน
  if (errors.seo_image) seoPanelOpen.value = true;
  const firstError = Object.values(errors)[0];
  appToast.error(typeof firstError === "string" ? firstError : "เช็กข้อมูลที่ยังกรอกไม่ครบอีกนิด");
});

onMounted(hydrateForm);

onBeforeUnmount(() => {
  revokeDerivedCoverImageUrl();
  resetForm();
});
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle">
      <span>แก้ไขข้อมูลสินค้า</span>
    </TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions">
      <v-btn
        v-if="product"
        variant="outlined"
        color="neutral"
        prepend-icon="mdi-content-copy"
        :to="{ path: '/products/create', query: { copyFrom: product.id } }"
      >
        คัดลอกเป็นสินค้าใหม่
      </v-btn>
    </TopbarTeleport>
    <product-editor-form
    :save-loading="loading"
    :save-disabled="pageLoading || Boolean(loadError)"
    :load-error="loadError"
    :stored-slug="product?.slug"
    :confirm-replace-images="confirmReplaceImages"
    :page-loading="pageLoading"
    :category-options="categoryOptions"
    :brand-options="brandOptions"
    :brand-disabled="!values.category_id"
    :brand-loading="brandLoading"
    :taxonomy-error="taxonomyError"
    v-model:seo-panel-open="seoPanelOpen"
    :taxonomy-refresh-loading="taxonomyRefreshing"
    :slug-preview="slugPreview"
    :sku-value="product?.sku || '-'"
    :public-readiness-issues="publicReadinessIssues"
    :hidden-info-message="'สินค้านี้ยังถูกซ่อนไว้จากหน้าเว็บอยู่ จึงยังไม่จำเป็นต้องกรอกข้อมูลให้พร้อมแสดงครบทุกจุด'"
    :publish-active="product?.show ?? null"
    :image-hint="`รูปแรกในลำดับจะถูกใช้เป็นรูปปกอัตโนมัติ${derivedCoverImageLabel ? ` ตอนนี้รูปปกคือ ${derivedCoverImageLabel}` : ''}`"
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
    <template #summary>
      <v-alert v-if="unreadableCondition" type="warning" variant="tonal" class="mb-6">
        สภาพสินค้าเดิมคือ "{{ unreadableCondition }}" ซึ่งแปลงเป็นคะแนนไม่ได้ ฟอร์มจึงขึ้นค่าเริ่มต้นไว้ กรุณาตรวจคะแนนสภาพสินค้าก่อนบันทึก
      </v-alert>
      <v-card rounded="xl" elevation="1" class="mb-6">
        <v-card-item>
          <v-row align="center">
            <v-col cols="12" sm="8">
              <v-card-title>ข้อมูลที่บันทึกอยู่ตอนนี้</v-card-title>
              <v-card-subtitle>ดูภาพรวมก่อน แล้วค่อยแก้ข้อมูลด้านล่างได้เลย</v-card-subtitle>
            </v-col>
            <v-col cols="12" sm="4" class="d-flex justify-end">
              <span class="rbc-badge rbc-badge--lg" :class="statusMeta.badgeClass">{{ statusMeta.label }}</span>
            </v-col>
          </v-row>
        </v-card-item>
        <v-card-text>
          <v-row>
            <v-col cols="12" lg="8">
              <v-row>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">SKU</div>
                    <div class="text-body-2 font-weight-medium">{{ product?.sku || "-" }}</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">หมวดหมู่ / แบรนด์</div>
                    <div class="text-body-2 font-weight-medium">{{ product?.category_name || "-" }} / {{ product?.brand_name || "-" }}</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">การแสดงผลบนหน้าเว็บ</div>
                    <div class="text-body-2 font-weight-medium">{{ product?.show ? "เปิดอยู่" : "ซ่อนอยู่" }}</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">ราคาทุน / ราคาขาย</div>
                    <div class="text-body-2 font-weight-medium">{{ formatCurrency(product?.cost_price) }} / {{ formatCurrency(product?.sell_price) }} บาท</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">จำนวนรูป</div>
                    <div class="text-body-2 font-weight-medium">{{ currentImageCount }} รูป</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">สร้างเมื่อ</div>
                    <div class="text-body-2 font-weight-medium">{{ formatDateTime(product?.created_at) }}</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">อัปเดตล่าสุด</div>
                    <div class="text-body-2 font-weight-medium">{{ formatDateTime(product?.updated_at) }}</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">วันที่ขาย</div>
                    <div class="text-body-2 font-weight-medium">{{ formatDateTime(product?.sold_at) }}</div>
                  </v-sheet>
                </v-col>
                <v-col cols="12" sm="6">
                  <v-sheet rounded="lg" color="panel" class="pa-4">
                    <div class="text-caption text-medium-emphasis">ช่องทาง / ราคาที่ขายได้</div>
                    <div class="text-body-2 font-weight-medium">{{ product?.sold_channel || "-" }} / {{ formatCurrency(product?.sold_price) }} บาท</div>
                  </v-sheet>
                </v-col>
              </v-row>
            </v-col>

            <v-col cols="12" lg="4">
              <v-sheet rounded="lg" color="panel" class="pa-4 fill-height">
                <div class="text-body-2 font-weight-medium mb-2">รูปปกตอนนี้</div>
                <v-sheet
                  v-if="currentCoverImageUrl"
                  rounded="lg"
                  color="surface"
                  border
                  class="overflow-hidden mb-3"
                >
                  <v-img :src="currentCoverImageUrl" alt="product-cover-preview" height="208" cover />
                </v-sheet>
                <v-sheet
                  v-else
                  rounded="lg"
                  color="surface"
                  border
                  height="208"
                  class="d-flex align-center justify-center text-body-2 text-medium-emphasis mb-3"
                >
                  ยังไม่มีรูปปกในตอนนี้
                </v-sheet>
                <div class="text-caption text-medium-emphasis">SKU: {{ product?.sku || "-" }}</div>
                <div class="text-caption text-medium-emphasis">ลิงก์สินค้าที่ระบบจะสร้างให้: {{ slugPreview || "-" }}</div>
                <div class="text-caption text-medium-emphasis">หากต้องการเปลี่ยนการแสดงผลบนหน้าเว็บ ให้ไปที่หน้ารายการสินค้า</div>
              </v-sheet>
            </v-col>
          </v-row>
        </v-card-text>
      </v-card>
    </template>

    <template #warning-message>
      สินค้านี้กำลังแสดงอยู่บนหน้าเว็บ แต่ข้อมูลยังไม่ครบ: {{ publicReadinessIssues.join(", ") }}
    </template>
  </product-editor-form>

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
      text="รูปเดิมทั้งหมดจะถูกแทนที่ด้วยรูปใหม่"
      confirm-label="แทนที่รูป"
      icon="mdi-image-refresh-outline"
      @confirm="settleReplaceImages(true)"
      @cancel="settleReplaceImages(false)"
    />
  </div>
</template>
