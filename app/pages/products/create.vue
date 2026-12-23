<script setup lang="ts">
import { useForm } from "vee-validate";
import * as yup from "yup";
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import { useUnsavedChangesGuard } from "~/composables/useUnsavedChangesGuard";
import { parsePriceInput, snapshotForm } from "~/utils/productForm";
import ProductEditorForm from "../../components/products/ProductEditorForm.vue";
import { normalizeProductCondition } from "../../composables/firestore/condition";
import { getPublicProductIssues, normalizeProductSlug } from "../../composables/firestore/publication";

type SelectOption = {
  title: string;
  value: string;
};

type DetailImageSlot = {
  file: File | null;
  preview: string;
};

type ProductCreateFormValues = {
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
  show: boolean;
};

const MAX_DETAIL_IMAGES = 10;

const router = useRouter();
const appToast = useAppToast();
const { getCategories, getBrandsByCategory } = useCategoriesFirestore();
const { createProduct, getProductById } = useProductsFirestore();
const route = useRoute();

const loading = ref(false);
const isHydrating = ref(false);
const isSaved = ref(false);
// ลิงก์ของสินค้าต้นทางเมื่อเปิดหน้านี้จาก "คัดลอกเป็นสินค้าใหม่"
const copySourceSlug = ref("");
const copySourceName = ref("");
const taxonomyRefreshing = ref(false);
const taxonomyError = ref("");
const brandLoading = ref(false);
const seoPanelOpen = ref(false);
const categories = ref<Record<string, any>[]>([]);
const brandMappings = ref<Record<string, any>[]>([]);
const detailImageSlots = ref<DetailImageSlot[]>(Array.from({ length: MAX_DETAIL_IMAGES }, () => ({ file: null, preview: "" })));

const isFile = (value: unknown): value is File => value instanceof File;

const normalizeFiles = (files: unknown): File[] =>
  Array.isArray(files) ? files.filter(isFile) : [];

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
  image_files: yup.array().of(yup.mixed<File>()).when("show", {
    is: true,
    then: (schema) => schema.min(1, "กรุณาใส่รูปสินค้าอย่างน้อย 1 รูปก่อนเปิดแสดงบนหน้าเว็บ").required("กรุณาใส่รูปสินค้าอย่างน้อย 1 รูปก่อนเปิดแสดงบนหน้าเว็บ"),
    otherwise: (schema) => schema.default([]),
  }),
  show: yup.boolean().default(true),
});

const { handleSubmit, setFieldValue, setValues, values, resetForm } = useForm<ProductCreateFormValues>({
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
    show: true,
  },
});

const categoryOptions = computed<SelectOption[]>(() =>
  categories.value
    .filter((item) => item.is_active !== false)
    .map((item) => ({
      title: item.name,
      value: item.id,
    }))
);

const brandOptions = computed<SelectOption[]>(() =>
  brandMappings.value.map((item) => ({
    title: item.brand_name,
    value: item.brand_id,
  }))
);

const slugPreview = computed(() => normalizeProductSlug(values.name ?? ""));
const skuPreview = "ระบบจะสร้างให้อัตโนมัติเมื่อบันทึก";
const derivedCoverImageLabel = computed(() => {
  const firstSlot = detailImageSlots.value.find((item) => item.file);
  return firstSlot?.file?.name || "";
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
    images: normalizeFiles(values.image_files).map((file) => file.name),
    show: values.show,
  })
);

const revokePreview = (url: string) => {
  if (url) URL.revokeObjectURL(url);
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


const syncDetailFiles = (files: File[]) => {
  detailImageSlots.value.forEach((item) => revokePreview(item.preview));
  detailImageSlots.value = Array.from({ length: MAX_DETAIL_IMAGES }, (_, index) => {
    const file = files[index] ?? null;
    return {
      file,
      preview: file ? URL.createObjectURL(file) : "",
    };
  });
  setFieldValue("image_files", files);
};

const onDetailSelected = (files: File | File[] | null) => {
  const nextFiles = Array.isArray(files) ? files.slice(0, MAX_DETAIL_IMAGES) : files ? [files] : [];
  syncDetailFiles(nextFiles);
};

watch(
  () => values.image_files,
  (files) => {
    const normalizedFiles = normalizeFiles(files);
    const currentFiles = detailImageSlots.value.map((item) => item.file).filter((file): file is File => Boolean(file));
    if (
      normalizedFiles.length === currentFiles.length &&
      normalizedFiles.every((file, index) => file === currentFiles[index])
    ) {
      return;
    }

    syncDetailFiles(normalizedFiles.slice(0, MAX_DETAIL_IMAGES));
  }
);

const initialSnapshot = snapshotForm(values);
const { leaveDialogOpen, settleLeave } = useUnsavedChangesGuard(
  () => !isSaved.value && snapshotForm(values) !== initialSnapshot
);

const goBack = () => {
  router.push("/products");
};

const submit = handleSubmit(async (formValues) => {
  // กด Enter ซ้ำส่งฟอร์มได้หลายครั้งก่อนปุ่มจะปิด ถ้าไม่กันจะได้สินค้าซ้ำ
  if (loading.value || isSaved.value) return;

  const selectedCategory = categories.value.find((item) => item.id === formValues.category_id);
  const selectedBrand = brandMappings.value.find((item) => item.brand_id === formValues.brand_id);

  if (!selectedCategory || !selectedBrand) {
    appToast.error("เลือกหมวดหมู่และแบรนด์ให้ครบก่อนบันทึก");
    return;
  }

  if (copySourceSlug.value && slugPreview.value === copySourceSlug.value) {
    appToast.error("ชื่อสินค้ายังซ้ำกับสินค้าต้นทาง กรุณาแก้ชื่อก่อนบันทึก");
    return;
  }

  loading.value = true;

  try {
    const imageFiles = normalizeFiles(formValues.image_files);

    const created = await createProduct({
      name: formValues.name.trim(),
      slug: slugPreview.value,
      category_id: selectedCategory.id,
      category_name: selectedCategory.name ?? "",
      brand_id: selectedBrand.brand_id,
      brand_name: selectedBrand.brand_name ?? "",
      seo_title: formValues.seo_title?.trim() || undefined,
      seo_description: formValues.seo_description?.trim() || undefined,
      seo_image: formValues.seo_image?.trim() || undefined,
      tiktok_url: formValues.tiktok_url?.trim() || undefined,
      cost_price: Number(formValues.cost_price),
      sell_price: Number(formValues.sell_price),
      condition: normalizeProductCondition(formValues.condition),
      shutter: formValues.shutter || null,
      defect_detail: formValues.defect_detail?.trim() ?? "",
      free_gift_detail: formValues.free_gift_detail?.trim() ?? "",
      image_files: imageFiles,
      status: "ACTIVE",
      show: Boolean(formValues.show),
    });

    appToast.success(`สร้างสินค้าสำเร็จ (${created.sku})`);
    isSaved.value = true;
    router.push("/products");
  } catch (error) {
    console.error("สร้างสินค้าไม่สำเร็จ", error);
    appToast.error(error, "สร้างสินค้าไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
}, ({ errors: submitErrors }) => {
  // ช่อง SEO อยู่ในแผงที่พับไว้ ถ้าไม่เปิดให้ ผู้ใช้จะไม่เห็นว่าผิดตรงไหน
  if (submitErrors.seo_image) seoPanelOpen.value = true;
  const firstError = Object.values(submitErrors)[0];
  appToast.error(typeof firstError === "string" ? firstError : "เช็กข้อมูลที่ยังกรอกไม่ครบอีกนิด");
});

const prefillFromProduct = async (sourceId: string) => {
  const source = await getProductById(sourceId);
  if (!source) throw new Error("ไม่พบสินค้าต้นทาง อาจถูกลบไปแล้ว");

  const hasCategory = categoryOptions.value.some((item) => item.value === source.category_id);
  isHydrating.value = true;
  try {
    if (hasCategory) await loadBrands(source.category_id);
    const hasBrand = hasCategory && brandMappings.value.some((item) => item.brand_id === source.brand_id);

    // รูป ตำหนิ ชัตเตอร์ SKU ลิงก์ ข้อมูลการขาย และ SEO เป็นของเครื่องเดิม จึงไม่คัดลอก
    setValues(
      {
        name: source.name ?? "",
        category_id: hasCategory ? source.category_id : "",
        brand_id: hasBrand ? source.brand_id : "",
        cost_price: parsePriceInput(source.cost_price),
        sell_price: parsePriceInput(source.sell_price),
        condition: normalizeProductCondition(source.condition),
        free_gift_detail: source.free_gift_detail ?? "",
      },
      false
    );
    copySourceName.value = source.name ?? "";
    // ระบบสร้างลิงก์จากชื่อ จึงต้องเทียบกับลิงก์ที่ต้นทางใช้อยู่จริง
    copySourceSlug.value = source.slug || normalizeProductSlug(source.name ?? "");
    await nextTick();
  } finally {
    isHydrating.value = false;
  }
};

onMounted(async () => {
  try {
    await loadCategories();
  } catch (error) {
    console.error("โหลดหมวดหมู่ไม่สำเร็จ", error);
    taxonomyError.value = appToast.resolveErrorMessage(error, "โหลดหมวดหมู่ไม่สำเร็จ");
  }

  const sourceId = typeof route.query.copyFrom === "string" ? route.query.copyFrom : "";
  if (!sourceId) return;

  try {
    await prefillFromProduct(sourceId);
  } catch (error) {
    console.error("คัดลอกข้อมูลสินค้าไม่สำเร็จ", error);
    appToast.error(`คัดลอกข้อมูลสินค้าไม่สำเร็จ: ${appToast.resolveErrorMessage(error, "กรุณาลองใหม่")}`);
  }
});

onBeforeUnmount(() => {
  detailImageSlots.value.forEach((item) => revokePreview(item.preview));
  resetForm();
});
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle">
      <span>กรอกข้อมูลสินค้าใหม่</span>
    </TopbarTeleport>
    <product-editor-form
    :save-loading="loading"
    :category-options="categoryOptions"
    :brand-options="brandOptions"
    :brand-disabled="!values.category_id"
    :brand-loading="brandLoading"
    :taxonomy-error="taxonomyError"
    v-model:seo-panel-open="seoPanelOpen"
    :taxonomy-refresh-loading="taxonomyRefreshing"
    :slug-preview="slugPreview"
    :copy-source-slug="copySourceSlug"
    :sku-value="skuPreview"
    :public-readiness-issues="publicReadinessIssues"
    :hidden-info-message="'สินค้านี้จะถูกบันทึกแบบซ่อนไว้ก่อน และค่อยเปิดแสดงบนหน้าเว็บภายหลังได้'"
    :publish-active="values.show"
    :image-hint="`รูปแรกจะถูกใช้เป็นรูปปกอัตโนมัติ${derivedCoverImageLabel ? ` ตอนนี้รูปปกคือ ${derivedCoverImageLabel}` : ''}`"
    :cost-price="parsePriceInput(values.cost_price)"
    :sell-price="parsePriceInput(values.sell_price)"
    @cancel="goBack"
    @submit="submit()"
    @refresh-taxonomy="refreshTaxonomy"
    @select-images="onDetailSelected"
  >
    <template #summary>
      <v-alert v-if="copySourceName" type="info" variant="tonal" class="mb-6">
        คัดลอกจาก "{{ copySourceName }}" แล้ว กรุณาแก้ชื่อ ใส่รูป และกรอกตำหนิของเครื่องนี้ใหม่
      </v-alert>
    </template>
    <template #top-aside>
      <v-sheet rounded="lg" color="panel-soft" class="pa-4 fill-height">
        <v-row align="center">
          <v-col cols="12" sm="8">
            <div class="text-body-2 font-weight-medium">แสดงบนหน้าเว็บ</div>
            <div class="text-caption text-medium-emphasis">ถ้ายังเตรียมข้อมูลไม่ครบ สามารถซ่อนไว้ก่อนได้</div>
          </v-col>
          <v-col cols="12" sm="4" class="d-flex justify-end">
            <form-vee-switch
              name="show"
              aria-label="แสดงบนหน้าเว็บ"
              color="primary"
              inset
              hide-details
            />
          </v-col>
          <v-col cols="12">
            <div class="text-caption text-medium-emphasis">SKU: {{ skuPreview }}</div>
            <div class="text-caption text-medium-emphasis">ลิงก์สินค้าที่ระบบจะสร้างให้: {{ slugPreview || "-" }}</div>
          </v-col>
        </v-row>
      </v-sheet>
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
  </div>
</template>
