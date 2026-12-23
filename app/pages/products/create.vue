<script setup lang="ts">
import { useForm } from "vee-validate";
import * as yup from "yup";
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import { useUnsavedChangesGuard } from "~/composables/useUnsavedChangesGuard";
import { parsePriceInput, snapshotForm } from "~/utils/productForm";
import { DRAFT_FIELDS } from "~/utils/productDraft";
import { formatDateShort, formatTime } from "~/utils/format";
import ProductEditorForm from "../../components/products/ProductEditorForm.vue";
import { normalizeProductCondition } from "../../composables/firestore/condition";
import { normalizeProductSlug } from "../../composables/firestore/publication";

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

const { handleSubmit, setFieldValue, setFieldError, setValues, validateField, errors, values, resetForm } = useForm<ProductCreateFormValues>({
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
const coverUrl = computed(() => detailImageSlots.value.find((item) => item.file)?.preview ?? "");
const imageCount = computed(() => normalizeFiles(values.image_files).length);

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
    appToast.success("โหลดรายการใหม่แล้ว");
  } catch (error) {
    console.error("รีเฟรชหมวดหมู่และแบรนด์ไม่สำเร็จ", error);
    appToast.error(error, "โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ");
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

// เลือกซ่อนไว้ก่อนแล้วไม่ต้องมีรูป ข้อความเตือนเรื่องรูปที่ค้างอยู่ต้องหายไปด้วย
watch(() => values.show, () => {
  if (errors.value.image_files) void validateField("image_files");
});

/* ---------- ร่างอัตโนมัติ (เฉพาะข้อความ และไม่ใช้กับหน้าคัดลอก) ---------- */
const draft = useProductDraft();
// HTML ที่ generate ไว้ไม่รู้ query จึงรอ mount ก่อน
const isMounted = ref(false);
const isCopy = computed(() => isMounted.value && typeof route.query.copyFrom === "string" && route.query.copyFrom !== "");
const isDraftReady = ref(false);
const isFromDraft = ref(false);
const taxonomyHint = ref("");

const pickText = () => Object.fromEntries(DRAFT_FIELDS.map((field) => [field, values[field]]));
const initialText = snapshotForm(pickText());
const textSnapshot = computed(() => snapshotForm(pickText()));

watch(textSnapshot, (snapshot) => {
  if (!isDraftReady.value || isCopy.value || isHydrating.value || isSaved.value) return;
  if (snapshot === initialText && !draft.found.value) draft.clear();
  else draft.schedule(pickText());
});

const resumeDraft = async () => {
  const saved = draft.resume();
  if (!saved) return;
  const { category_id: categoryId = "", brand_id: brandId = "", ...texts } = saved.values;

  isHydrating.value = true;
  try {
    const hasCategory = categoryOptions.value.some((item) => item.value === categoryId);
    let hasBrand = false;
    if (hasCategory) {
      try {
        await loadBrands(String(categoryId));
        hasBrand = brandMappings.value.some((item) => item.brand_id === brandId);
      } catch (error) {
        console.error("โหลดแบรนด์ไม่สำเร็จ", error);
        taxonomyError.value = appToast.resolveErrorMessage(error, "โหลดแบรนด์ไม่สำเร็จ");
      }
    }
    if (!taxonomyError.value && ((categoryId && !hasCategory) || (brandId && !hasBrand))) {
      taxonomyHint.value = "หมวดหมู่หรือแบรนด์ในร่างไม่มีแล้ว เลือกใหม่";
    }
    setValues({ ...texts, category_id: hasCategory ? String(categoryId) : "", brand_id: hasBrand ? String(brandId) : "" } as Partial<ProductCreateFormValues>, false);
    if (texts.seo_title || texts.seo_description || texts.seo_image) seoPanelOpen.value = true;
    isFromDraft.value = true;
    await nextTick();
  } finally {
    isHydrating.value = false;
  }
  appToast.success("กรอกต่อจากร่างแล้ว อย่าลืมเลือกรูปใหม่");
};

const discardDraft = () => {
  draft.clear();
  // ถ้าเริ่มกรอกไปก่อนแล้ว ให้เก็บข้อความที่อยู่บนหน้าจอต่อเลย
  if (textSnapshot.value !== initialText) draft.schedule(pickText());
  appToast.success("เริ่มกรอกใหม่ ลบร่างเดิมแล้ว");
};

const draftStatus = computed(() => {
  if (isCopy.value) return "หน้านี้ไม่บันทึกร่าง กรอกแล้วกดบันทึกสินค้าให้เสร็จในครั้งเดียว";
  if (draft.unavailable.value) return "เครื่องนี้บันทึกร่างไม่ได้ กรอกแล้วกดบันทึกสินค้าให้เสร็จในครั้งเดียว";
  if (draft.found.value) return "เลือกว่าจะกรอกต่อหรือเริ่มใหม่ก่อน ระบบจึงจะบันทึกร่างให้";
  if (draft.savedAt.value) return `บันทึกร่างในเครื่องนี้แล้ว ${formatTime(draft.savedAt.value)} น. (ไม่รวมรูป)`;
  return "ระบบจะบันทึกร่างให้อัตโนมัติระหว่างกรอก";
});

const LEAVE_TEXT = "ข้อมูลที่แก้ไว้ในหน้านี้ยังไม่ได้บันทึก ถ้าออกตอนนี้ข้อมูลจะหายไป";
const leaveText = ref(LEAVE_TEXT);
const { leaveDialogOpen, settleLeave } = useUnsavedChangesGuard(() => {
  if (isSaved.value) return false;
  const hasText = textSnapshot.value !== initialText;
  const isTextKept = !hasText || (!isCopy.value && draft.flush());
  leaveText.value = hasText && isTextKept ? "ร่างข้อความถูกเก็บไว้แล้ว แต่รูปที่เลือกจะหายไป" : imageCount.value && !hasText ? "รูปที่เลือกไว้จะหายไป" : LEAVE_TEXT;
  return !isTextKept || imageCount.value > 0;
});

const editorForm = ref<InstanceType<typeof ProductEditorForm> | null>(null);

const goBack = () => {
  router.push("/products");
};

const submit = handleSubmit(async (formValues) => {
  // กด Enter ซ้ำส่งฟอร์มได้หลายครั้งก่อนปุ่มจะปิด ถ้าไม่กันจะได้สินค้าซ้ำ
  if (loading.value || isSaved.value) return;

  const selectedCategory = categories.value.find((item) => item.id === formValues.category_id);
  const selectedBrand = brandMappings.value.find((item) => item.brand_id === formValues.brand_id);

  if (!selectedCategory || !selectedBrand) {
    setFieldError(selectedCategory ? "brand_id" : "category_id", "รายการนี้ใช้ไม่ได้แล้ว กรุณาเลือกใหม่");
    void editorForm.value?.showErrors();
    return;
  }

  if (copySourceSlug.value && slugPreview.value === copySourceSlug.value) {
    setFieldError("name", "ชื่อยังซ้ำกับสินค้าต้นทาง แก้ชื่อก่อนบันทึก");
    void editorForm.value?.showErrors();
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

    isSaved.value = true;
    if (!isCopy.value) draft.clear();
    appToast.success(`เพิ่มสินค้าแล้ว (${created.sku})`);
    router.push("/products");
  } catch (error) {
    console.error("เพิ่มสินค้าไม่สำเร็จ", error);
    appToast.error(error, "เพิ่มสินค้าไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
}, () => editorForm.value?.showErrors());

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
  isMounted.value = true;
  try {
    await loadCategories();
  } catch (error) {
    console.error("โหลดหมวดหมู่ไม่สำเร็จ", error);
    taxonomyError.value = appToast.resolveErrorMessage(error, "โหลดหมวดหมู่ไม่สำเร็จ");
  }

  if (!isCopy.value) {
    draft.load();
    // กรอกไปก่อนที่หมวดหมู่จะโหลดเสร็จ ก็ต้องเก็บร่างไว้ด้วย
    if (textSnapshot.value !== initialText) draft.schedule(pickText());
    isDraftReady.value = true;
    return;
  }

  try {
    await prefillFromProduct(String(route.query.copyFrom));
  } catch (error) {
    console.error("คัดลอกข้อมูลสินค้าไม่สำเร็จ", error);
    appToast.error(`คัดลอกข้อมูลสินค้าไม่สำเร็จ: ${appToast.resolveErrorMessage(error, "กรุณาลองใหม่")}`);
  }
});

onBeforeUnmount(() => {
  if (!isSaved.value && !isCopy.value) draft.flush();
  isDraftReady.value = false;
  detailImageSlots.value.forEach((item) => revokePreview(item.preview));
  resetForm();
});
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle"><span>{{ isCopy ? "คัดลอกจากสินค้าเดิม" : "กรอกข้อมูลสินค้าใหม่" }}</span></TopbarTeleport>

    <ProductEditorForm
      ref="editorForm"
      v-model:seo-panel-open="seoPanelOpen"
      save-label="บันทึกสินค้า"
      :save-loading="loading"
      :category-options="categoryOptions"
      :brand-options="brandOptions"
      :brand-loading="brandLoading"
      :taxonomy-error="taxonomyError"
      :taxonomy-hint="taxonomyHint"
      :taxonomy-refresh-loading="taxonomyRefreshing"
      :slug="slugPreview"
      :copy-source-slug="copySourceSlug"
      :cover-url="coverUrl"
      :image-count="imageCount"
      :image-hint="isFromDraft ? 'ร่างไม่ได้เก็บรูปไว้ เลือกรูปของสินค้านี้ใหม่' : ''"
      :cost-price="parsePriceInput(values.cost_price)"
      :sell-price="parsePriceInput(values.sell_price)"
      @cancel="goBack"
      @submit="submit()"
      @refresh-taxonomy="refreshTaxonomy"
      @select-images="onDetailSelected"
    >
      <template #notices>
        <UiNotice v-if="draft.found.value" tone="info" icon="mdi-content-save-outline">
          <b>มีร่างที่กรอกค้างไว้</b> บันทึกเมื่อ {{ formatDateShort(draft.found.value.saved_at) }} เวลา {{ formatTime(draft.found.value.saved_at) }} น.
          {{ draft.found.value.values.name ? `ชื่อสินค้า "${draft.found.value.values.name}"` : "ยังไม่ได้ตั้งชื่อ" }}<br>
          ร่างเก็บเฉพาะข้อความ <b>รูปต้องเลือกใหม่</b>
          <template #actions>
            <UiButton size="sm" @click="discardDraft">เริ่มใหม่</UiButton>
            <UiButton size="sm" variant="primary" @click="resumeDraft">กรอกต่อ</UiButton>
          </template>
        </UiNotice>
        <UiNotice v-if="copySourceName" tone="info" icon="mdi-content-copy">
          คัดลอกจาก <b>"{{ copySourceName }}"</b> แล้ว แก้ชื่อ ใส่รูป และกรอกตำหนิของเครื่องนี้ใหม่ รูป ตำหนิ และจำนวนชัตเตอร์ของเครื่องเดิมไม่ได้คัดลอกมา
        </UiNotice>
      </template>
      <template #status><span :class="draftStatus && 'is-phone'">{{ draftStatus }}</span></template>
    </ProductEditorForm>

    <ConfirmDialog
      :model-value="leaveDialogOpen"
      title="ออกโดยไม่บันทึก?"
      :text="leaveText"
      confirm-label="ออกโดยไม่บันทึก"
      cancel-label="อยู่หน้านี้ต่อ"
      @confirm="settleLeave(true)"
      @cancel="settleLeave(false)"
    />
  </div>
</template>
