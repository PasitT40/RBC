<script lang="ts" setup>
import { format } from "date-fns";
import { useForm } from "vee-validate";
import * as yup from "yup";
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import SeoPanel from "~/components/form/SeoPanel.vue";

type DialogMode = "category" | "subcategory" | null;
type CategoryLikeItem = Record<string, any>;
type CategoryFormValues = {
  name: string;
  seo_title: string;
  seo_description: string;
  seo_image: string;
  category_id: string;
  order: number | null;
  category_brand_order: number | null;
  image: File | null;
};

const {
  addCategory, updateCategory, deleteCategory,
  addSubcategory, updateSubcategory, deleteSubcategory,
  isCategoryNameDuplicate, isSubcategoryNameDuplicate,
  getCategories, getSubcategories,
} = useCategoriesFirestore();
const { countProductsInCategory, countProductsInBrand } = useProductsFirestore();
const appToast = useAppToast();

const itemCategory = ref<CategoryLikeItem[]>([]);
const itemSubCategory = ref<CategoryLikeItem[]>([]);
const loading = ref(false);
const loadError = ref("");
const saving = ref(false);
const seoPanelOpen = ref(false);
const categorySearch = ref("");
const brandSearch = ref("");
const errorMessage = ref<string | null>(null);
const dialogMode = ref<DialogMode>(null);
const editCategoryItem = ref<CategoryLikeItem | null>(null);
const editSubcategoryItem = ref<CategoryLikeItem | null>(null);

const headers = [
  { title: "ชื่อ", key: "name", align: "center" as const },
  { title: "ลิงก์หน้าเว็บ", key: "slug", align: "center" as const },
  { title: "ลำดับ", key: "order", align: "center" as const },
  { title: "รูปภาพ", key: "image_url", align: "center" as const },
  { title: "อัปเดตล่าสุด", key: "updated_at", align: "center" as const },
  { title: "สถานะ", key: "is_active", align: "center" as const },
  { title: "จัดการ", key: "Action", align: "center" as const },
];

const subcategoryHeaders = [
  { title: "ชื่อ", key: "name", align: "center" as const },
  { title: "ลิงก์หน้าเว็บ", key: "slug", align: "center" as const },
  { title: "หมวดหมู่", key: "category_name", align: "center" as const },
  { title: "ลำดับในหมวดหมู่", key: "category_brand_order", align: "center" as const },
  { title: "รูปภาพ", key: "image_url", align: "center" as const },
  { title: "อัปเดตล่าสุด", key: "updated_at" },
  { title: "สถานะ", key: "is_active" },
  { title: "จัดการ", key: "Action", align: "center" as const },
];

const emptyFormValues = (): CategoryFormValues => ({
  name: "",
  seo_title: "",
  seo_description: "",
  seo_image: "",
  category_id: "",
  order: null,
  category_brand_order: null,
  image: null,
});

const categoryDialog = computed({
  get: () => dialogMode.value === "category",
  set: (value) => {
    if (!value && dialogMode.value === "category") {
      dialogMode.value = null;
      editCategoryItem.value = null;
    }
  },
});

const subcategoryDialog = computed({
  get: () => dialogMode.value === "subcategory",
  set: (value) => {
    if (!value && dialogMode.value === "subcategory") {
      dialogMode.value = null;
      editSubcategoryItem.value = null;
    }
  },
});

const isCategoryEditMode = computed(() => editCategoryItem.value !== null);
const isSubcategoryEditMode = computed(() => editSubcategoryItem.value !== null);
const formatDate = (date: unknown) => {
  if (!date) return "";

  const normalizedDate =
    typeof date === "object" &&
    date !== null &&
    "toDate" in date &&
    typeof (date as { toDate: () => Date }).toDate === "function"
      ? (date as { toDate: () => Date }).toDate()
      : new Date(date as string | number | Date);

  try {
    return format(normalizedDate, "dd/MM/yyyy HH:mm:ss");
  } catch {
    return "";
  }
};

const categoryOptions = computed(() => itemCategory.value.map((item) => ({
  title: item.name,
  value: item.id,
})));

const schema = computed(() => {
  if (dialogMode.value === "subcategory") {
    return yup.object({
      name: yup.string().required("กรุณากรอกชื่อแบรนด์"),
      seo_title: yup.string().nullable().default(""),
      seo_description: yup.string().nullable().default(""),
      seo_image: yup
        .string()
        .transform((value, originalValue) => (originalValue === "" || originalValue === null ? undefined : value))
        .url("ลิงก์รูป SEO ต้องเป็น URL ที่ถูกต้อง")
        .nullable()
        .optional(),
      category_id: yup.string().required("กรุณาเลือกหมวดหมู่"),
      order: yup
        .number()
        .transform((value, originalValue) => (originalValue === "" || originalValue === null ? null : value))
        .nullable()
        .min(1, "ลำดับรวมต้องเริ่มต้นที่ 1"),
      category_brand_order: yup
        .number()
        .transform((value, originalValue) => (originalValue === "" || originalValue === null ? null : value))
        .nullable()
        .min(1, "ลำดับในหมวดหมู่ต้องเริ่มต้นที่ 1"),
      image: isSubcategoryEditMode.value
        ? yup.mixed().nullable().optional()
        : yup.mixed().required("กรุณาเลือกรูปภาพ"),
    });
  }

  return yup.object({
    name: yup.string().required("กรุณากรอกชื่อหมวดหมู่"),
    seo_title: yup.string().nullable().default(""),
    seo_description: yup.string().nullable().default(""),
    seo_image: yup
      .string()
      .transform((value, originalValue) => (originalValue === "" || originalValue === null ? undefined : value))
      .url("ลิงก์รูป SEO ต้องเป็น URL ที่ถูกต้อง")
      .nullable()
      .optional(),
    category_id: yup.string().nullable().optional(),
    order: yup
      .number()
      .transform((value, originalValue) => (originalValue === "" || originalValue === null ? null : value))
      .nullable()
      .min(1, "ลำดับต้องเริ่มต้นที่ 1"),
    category_brand_order: yup.number().nullable().optional(),
    image: isCategoryEditMode.value
      ? yup.mixed().nullable().optional()
      : yup.mixed().required("กรุณาเลือกรูปภาพ"),
  });
});

const { handleSubmit, resetForm } = useForm<CategoryFormValues>({
  validationSchema: schema,
});

const loadPageData = async () => {
  loading.value = true;
  try {
    [itemCategory.value, itemSubCategory.value] = await Promise.all([getCategories(), getSubcategories()]);
    loadError.value = "";
  } catch (error) {
    console.error("โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ", error);
    loadError.value = appToast.resolveErrorMessage(error, "โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
};

const resetDialogForm = (values: CategoryFormValues) => {
  errorMessage.value = null;
  resetForm({ values });
  seoPanelOpen.value = Boolean(values.seo_title || values.seo_description || values.seo_image);
};

const closeCategoryDialog = () => {
  categoryDialog.value = false;
  editCategoryItem.value = null;
};

const closeSubcategoryDialog = () => {
  subcategoryDialog.value = false;
  editSubcategoryItem.value = null;
};

const openCreateCategory = async () => {
  editCategoryItem.value = null;
  dialogMode.value = "category";
  await nextTick();
  resetDialogForm(emptyFormValues());
};

const toggleCategoryEdit = async (item: CategoryLikeItem) => {
  editCategoryItem.value = item;
  dialogMode.value = "category";
  await nextTick();
  resetDialogForm({
    name: item.name,
    seo_title: item.seo_title || "",
    seo_description: item.seo_description || "",
    seo_image: item.seo_image || "",
    category_id: "",
    order: typeof item.order === "number" ? item.order : null,
    category_brand_order: null,
    image: null,
  });
};

const openCreateSubcategory = async () => {
  editSubcategoryItem.value = null;
  dialogMode.value = "subcategory";
  await nextTick();
  resetDialogForm(emptyFormValues());
};

const toggleSubcategoryEdit = async (item: CategoryLikeItem) => {
  editSubcategoryItem.value = item;
  dialogMode.value = "subcategory";
  await nextTick();
  resetDialogForm({
    name: item.name,
    seo_title: item.seo_title || "",
    seo_description: item.seo_description || "",
    seo_image: item.seo_image || "",
    category_id: item.category_id || "",
    order: typeof item.order === "number" ? item.order : null,
    category_brand_order: typeof item.category_brand_order === "number" ? item.category_brand_order : null,
    image: null,
  });
};

const showDuplicateError = (label: string, name: string) => {
  errorMessage.value = `ชื่อ${label} "${name}" มีอยู่แล้วในระบบ`;
  appToast.error(errorMessage.value);
};

const normalizePositiveOrder = (value: number | string | null | undefined) => {
  if (value === "" || value === null || value === undefined) return undefined;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue >= 1 ? Math.trunc(numericValue) : undefined;
};

const submitCategory = async (values: CategoryFormValues, trimmedName: string) => {
  if (isCategoryEditMode.value && editCategoryItem.value) {
    const isDuplicate = await isCategoryNameDuplicate(trimmedName, editCategoryItem.value.id);
    if (isDuplicate) {
      showDuplicateError("หมวดหมู่", trimmedName);
      return false;
    }

    await updateCategory(editCategoryItem.value.id, {
      name: trimmedName,
      seo_title: values.seo_title?.trim() || "",
      seo_description: values.seo_description?.trim() || "",
      seo_image: values.seo_image?.trim() || null,
      order: normalizePositiveOrder(values.order),
      ...(values.image ? { file: values.image } : {}),
    });
    appToast.success("อัปเดตหมวดหมู่สำเร็จ");
    closeCategoryDialog();
    return true;
  }

  const isDuplicate = await isCategoryNameDuplicate(trimmedName);
  if (isDuplicate) {
    showDuplicateError("หมวดหมู่", trimmedName);
    return false;
  }

  await addCategory({
    name: trimmedName,
    seo_title: values.seo_title?.trim() || "",
    seo_description: values.seo_description?.trim() || "",
    seo_image: values.seo_image?.trim() || null,
    order: normalizePositiveOrder(values.order),
    ...(values.image ? { file: values.image } : {}),
  });
  appToast.success("สร้างหมวดหมู่สำเร็จ");
  closeCategoryDialog();
  return true;
};

const submitSubcategory = async (values: CategoryFormValues, trimmedName: string) => {
  if (isSubcategoryEditMode.value && editSubcategoryItem.value) {
    const isDuplicate = await isSubcategoryNameDuplicate(trimmedName, values.category_id, editSubcategoryItem.value.id);
    if (isDuplicate) {
      showDuplicateError("แบรนด์", trimmedName);
      return false;
    }

    await updateSubcategory(editSubcategoryItem.value.id, {
      name: trimmedName,
      category_id: values.category_id,
      previous_category_id: editSubcategoryItem.value.category_id || undefined,
      seo_title: values.seo_title?.trim() || "",
      seo_description: values.seo_description?.trim() || "",
      seo_image: values.seo_image?.trim() || null,
      categoryBrandOrder: normalizePositiveOrder(values.category_brand_order),
      ...(values.image ? { file: values.image } : {}),
    });
    appToast.success("อัปเดตแบรนด์สำเร็จ");
    closeSubcategoryDialog();
    return true;
  }

  const isDuplicate = await isSubcategoryNameDuplicate(trimmedName, values.category_id);
  if (isDuplicate) {
    showDuplicateError("แบรนด์", trimmedName);
    return false;
  }

  await addSubcategory({
    name: trimmedName,
    category_id: values.category_id,
    seo_title: values.seo_title?.trim() || "",
    seo_description: values.seo_description?.trim() || "",
    seo_image: values.seo_image?.trim() || null,
    categoryBrandOrder: normalizePositiveOrder(values.category_brand_order),
    ...(values.image ? { file: values.image } : {}),
  });
  appToast.success("สร้างแบรนด์สำเร็จ");
  closeSubcategoryDialog();
  return true;
};

const submit = handleSubmit(async (values) => {
  if (saving.value) return;
  saving.value = true;
  try {
    errorMessage.value = null;
    const trimmedName = values.name?.trim() || "";
    let shouldReload = false;

    if (dialogMode.value === "category") {
      shouldReload = await submitCategory(values, trimmedName);
    } else if (dialogMode.value === "subcategory") {
      shouldReload = await submitSubcategory(values, trimmedName);
    }

    if (shouldReload) {
      await loadPageData();
    }
  } catch (error) {
    console.error("เกิดข้อผิดพลาด:", error);
    errorMessage.value = appToast.resolveErrorMessage(error, "เกิดข้อผิดพลาด กรุณาลองใหม่");
    appToast.error(errorMessage.value);
  } finally {
    saving.value = false;
  }
}, ({ errors }) => {
  // ช่อง SEO อยู่ในแผงที่พับไว้ ถ้าไม่เปิดให้ ผู้ใช้จะไม่เห็นว่าผิดตรงไหน
  if (errors.seo_image) seoPanelOpen.value = true;
});

type UsageKind = "category" | "brand";
type UsageAction = "delete" | "deactivate";
type UsagePrompt = { kind: UsageKind; action: UsageAction; item: CategoryLikeItem };

const usagePrompt = ref<UsagePrompt | null>(null);
const usageDialogOpen = ref(false);
const usageSubmitting = ref(false);
const usageText = ref("");
let usageRequestId = 0;

const usageKindLabel = (kind: UsageKind) => (kind === "category" ? "หมวดหมู่" : "แบรนด์");

const usageCopy = computed(() => {
  const prompt = usagePrompt.value;
  if (!prompt) return { title: "", effect: "", confirmLabel: "", icon: "" };
  const kindLabel = usageKindLabel(prompt.kind);
  return prompt.action === "delete"
    ? {
        title: `ลบ${kindLabel} "${prompt.item.name || "-"}"?`,
        effect: `การลบ${kindLabel}จะลบรูปภาพทั้งหมดที่เกี่ยวข้องด้วย และไม่สามารถกู้คืนได้`,
        confirmLabel: "ยืนยันลบ",
        icon: "mdi-trash-can-outline",
      }
    : {
        title: `ปิดใช้งาน${kindLabel} "${prompt.item.name || "-"}"?`,
        effect: `จะเลือก${kindLabel}นี้ในหน้าสินค้าไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง`,
        confirmLabel: "ปิดใช้งาน",
        icon: "mdi-eye-off-outline",
      };
});

// จำนวนสินค้าเป็นแค่คำเตือน นับไม่ได้ก็ยังทำรายการต่อได้
const openUsagePrompt = async (prompt: UsagePrompt) => {
  const requestId = ++usageRequestId;
  const kindLabel = usageKindLabel(prompt.kind);
  usagePrompt.value = prompt;
  usageText.value = "กำลังตรวจสอบจำนวนสินค้าที่ใช้อยู่...";
  usageDialogOpen.value = true;

  let nextText: string;
  try {
    const count = prompt.kind === "category"
      ? await countProductsInCategory(prompt.item.id)
      : await countProductsInBrand(prompt.item.id);
    // ปิดหมวดหมู่ไม่ได้ปิดการจับคู่กับแบรนด์ สินค้าเดิมจึงยังเปิดแสดงได้ แต่บันทึกหน้าแก้ไขไม่ได้
    const consequence = prompt.kind === "category" && prompt.action === "deactivate"
      ? `สินค้าเหล่านี้ยังแสดงบนหน้าเว็บตามเดิม แต่ต้องเลือก${kindLabel}ใหม่ถ้าจะแก้ไข`
      : `สินค้าจะไม่ถูกลบ แต่ต้องเลือก${kindLabel}ใหม่ก่อนแก้ไขหรือเปิดแสดงบนหน้าเว็บอีกครั้ง`;
    nextText = count > 0
      ? `มีสินค้า ${count.toLocaleString("th-TH")} รายการใช้${kindLabel}นี้อยู่ ${consequence}`
      : `ไม่มีสินค้าที่ใช้${kindLabel}นี้`;
  } catch (error) {
    console.error("นับสินค้าที่ใช้อยู่ไม่สำเร็จ", error);
    nextText = `ตรวจสอบไม่ได้ว่ามีสินค้าใช้${kindLabel}นี้อยู่กี่รายการ`;
  }
  if (requestId === usageRequestId) usageText.value = nextText;
};

const confirmCategoryDelete = (item: CategoryLikeItem) => openUsagePrompt({ kind: "category", action: "delete", item });
const confirmSubcategoryDelete = (item: CategoryLikeItem) => openUsagePrompt({ kind: "brand", action: "delete", item });

const closeUsagePrompt = () => {
  usageRequestId += 1;
  usageDialogOpen.value = false;
  // สวิตช์ถูกเลื่อนไปแล้วตอนกด ต้องเลื่อนกลับเมื่อผู้ใช้ไม่ยืนยัน
  if (usagePrompt.value?.action === "deactivate") usagePrompt.value.item.is_active = true;
};

const handleDelete = async (kind: UsageKind, id: string) => {
  const kindLabel = usageKindLabel(kind);
  try {
    await (kind === "category" ? deleteCategory(id) : deleteSubcategory(id));
    appToast.success(`ลบ${kindLabel}สำเร็จ`);
    await loadPageData();
  } catch (error) {
    console.error("ลบไม่สำเร็จ:", error);
    appToast.error(error, `ลบ${kindLabel}ไม่สำเร็จ`);
  }
};

const runUsageAction = async () => {
  const prompt = usagePrompt.value;
  if (!prompt || usageSubmitting.value) return;

  usageSubmitting.value = true;
  try {
    if (prompt.action === "delete") await handleDelete(prompt.kind, prompt.item.id);
    else if (prompt.kind === "category") await saveCategoryActive(prompt.item, false);
    else await saveSubcategoryActive(prompt.item, false);
  } finally {
    usageRequestId += 1;
    usageSubmitting.value = false;
    usageDialogOpen.value = false;
  }
};

const toggleActive = (kind: UsageKind, item: CategoryLikeItem, nextValue: boolean) => {
  if (!nextValue) {
    item.is_active = false;
    openUsagePrompt({ kind, action: "deactivate", item });
    return;
  }
  if (kind === "category") saveCategoryActive(item, true);
  else saveSubcategoryActive(item, true);
};

const saveCategoryActive = async (item: CategoryLikeItem, nextValue: boolean) => {
  const previousValue = !nextValue;
  item.is_active = nextValue;

  try {
    await updateCategory(item.id, { is_active: nextValue });
    appToast.success("อัปเดตสถานะหมวดหมู่สำเร็จ");
  } catch (error) {
    item.is_active = previousValue;
    console.error("อัปเดตสถานะหมวดหมู่ไม่สำเร็จ:", error);
    errorMessage.value = appToast.resolveErrorMessage(error, "อัปเดตสถานะหมวดหมู่ไม่สำเร็จ");
    appToast.error(errorMessage.value);
  }
};

const saveSubcategoryActive = async (item: CategoryLikeItem, nextValue: boolean) => {
  const previousValue = !nextValue;
  item.is_active = nextValue;

  try {
    await updateSubcategory(item.id, { is_active: nextValue });
    appToast.success("อัปเดตสถานะแบรนด์สำเร็จ");
  } catch (error) {
    item.is_active = previousValue;
    console.error("อัปเดตสถานะแบรนด์ไม่สำเร็จ:", error);
    errorMessage.value = appToast.resolveErrorMessage(error, "อัปเดตสถานะแบรนด์ไม่สำเร็จ");
    appToast.error(errorMessage.value);
  }
};

onMounted(loadPageData);
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle">
      <span>{{ itemCategory.length }} หมวดหมู่ · {{ itemSubCategory.length }} แบรนด์</span>
    </TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions">
      <v-btn variant="outlined" color="primary" class="mr-2" prepend-icon="mdi-plus" @click="openCreateSubcategory()">
        เพิ่มแบรนด์
      </v-btn>
      <v-btn class="rbc-btn-primary" prepend-icon="mdi-plus" @click="openCreateCategory()">
        เพิ่มหมวดหมู่
      </v-btn>
    </TopbarTeleport>

  <div class="pa-5">
    <ModalCategory
      v-model="categoryDialog"
      persistent
      :title="isCategoryEditMode ? 'แก้ไขหมวดหมู่' : 'เพิ่มหมวดหมู่'"
      :icon="isCategoryEditMode ? 'mdi-pencil' : 'mdi-tag-plus-outline'"
    >
      <template #default>
        <v-form class="category-form">
          <form-vee-text-field
            name="name"
            label="ชื่อหมวดหมู่ *"
            hint="ระบบจะสร้างลิงก์หน้าเว็บจากชื่อให้อัตโนมัติ"
            persistent-hint
          />
          <form-vee-text-field
            name="order"
            label="ลำดับการแสดงผล"
            type="number"
            min="1"
            :hint="isCategoryEditMode ? 'เลขน้อยแสดงก่อน รายการอื่นจะเลื่อนลำดับให้อัตโนมัติ' : 'เลขน้อยแสดงก่อน เว้นว่างได้ ระบบจะต่อท้ายให้'"
            persistent-hint
          />
          <form-vee-file-input
            name="image"
            :label="isCategoryEditMode ? 'รูปภาพหมวดหมู่' : 'รูปภาพหมวดหมู่ *'"
            :max-size="8000000"
            :constraint="{ width: 1200, height: 1200, maxSizeKB: 300, label: '1200 x 1200 px' }"
            :preview-url="isCategoryEditMode ? editCategoryItem?.image_url : undefined"
          />
          <SeoPanel v-model:open="seoPanelOpen" subtitle="ไม่ต้องกรอกก็ได้ ระบบจะใช้ชื่อและรูปหมวดหมู่ให้อัตโนมัติ" />
        </v-form>
        <div v-if="errorMessage" class="tw:mt-3 tw:rounded-xl tw:border-l-4 tw:border-red-400 tw:bg-red-50 tw:px-4 tw:py-3 tw:text-sm tw:text-red-700">
          {{ errorMessage }}
        </div>
      </template>
      <template #actions>
        <v-btn variant="outlined" color="neutral" rounded="lg" :disabled="saving" @click="closeCategoryDialog">ยกเลิก</v-btn>
        <v-btn class="rbc-btn-primary" :loading="saving" @click="submit()">
          <v-icon start size="16">mdi-content-save-outline</v-icon>
          บันทึก
        </v-btn>
      </template>
    </ModalCategory>

    <ModalCategory
      v-model="subcategoryDialog"
      persistent
      :title="isSubcategoryEditMode ? 'แก้ไขแบรนด์' : 'เพิ่มแบรนด์'"
      :icon="isSubcategoryEditMode ? 'mdi-pencil' : 'mdi-store'"
    >
      <template #default>
        <v-form class="category-form">
          <form-vee-text-field name="name" label="ชื่อแบรนด์ *" />
          <form-vee-select
            name="category_id"
            label="หมวดหมู่ *"
            item-title="title"
            item-value="value"
            :items="categoryOptions"
          />
          <form-vee-text-field
            name="category_brand_order"
            label="ลำดับในหมวดหมู่"
            type="number"
            min="1"
            :hint="isSubcategoryEditMode ? 'เลขน้อยแสดงก่อนในรายการแบรนด์ของหมวดหมู่นี้' : 'เลขน้อยแสดงก่อนในรายการแบรนด์ของหมวดหมู่นี้ เว้นว่างได้ ระบบจะต่อท้ายให้'"
            persistent-hint
          />
          <form-vee-file-input
            name="image"
            :label="isSubcategoryEditMode ? 'รูปภาพแบรนด์' : 'รูปภาพแบรนด์ *'"
            :max-size="8000000"
            :constraint="{ width: 1200, height: 1200, maxSizeKB: 300, label: '1200 x 1200 px' }"
            :preview-url="isSubcategoryEditMode ? editSubcategoryItem?.image_url : undefined"
          />
          <SeoPanel v-model:open="seoPanelOpen" subtitle="ยังไม่ถูกใช้บนหน้าเว็บในตอนนี้ เก็บไว้สำหรับอนาคต" />
        </v-form>
        <div v-if="errorMessage" class="tw:mt-3 tw:rounded-xl tw:border-l-4 tw:border-red-400 tw:bg-red-50 tw:px-4 tw:py-3 tw:text-sm tw:text-red-700">
          {{ errorMessage }}
        </div>
      </template>
      <template #actions>
        <v-btn variant="outlined" color="neutral" rounded="lg" :disabled="saving" @click="closeSubcategoryDialog">ยกเลิก</v-btn>
        <v-btn class="rbc-btn-primary" :loading="saving" @click="submit()">
          <v-icon start size="16">mdi-content-save-outline</v-icon>
          บันทึก
        </v-btn>
      </template>
    </ModalCategory>

    <LoadError
      v-if="loadError"
      class="rbc-card"
      title="โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ"
      :message="loadError"
      :loading="loading"
      @retry="loadPageData()"
    />

    <div v-else class="tw:flex tw:flex-col tw:gap-8 tw:mt-2">

      <!-- หมวดหมู่ section -->
      <div class="rbc-table-section">
        <div class="rbc-table-section__header">
          <div class="rbc-table-section__title">
            <v-icon size="18" color="primary" class="mr-1">mdi-tag-multiple-outline</v-icon>
            <span class="rbc-section-label">หมวดหมู่</span>
            <span class="rbc-table-section__count">{{ itemCategory.length }} รายการ</span>
          </div>
          <v-text-field
            v-model="categorySearch"
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-magnify"
            placeholder="ค้นหาหมวดหมู่..."
            aria-label="ค้นหาหมวดหมู่"
            hide-details
            clearable
            class="rbc-search"
          />
        </div>

        <div class="rbc-table-wrap">
          <v-data-table
            :headers="headers"
            :items="itemCategory"
            :search="categorySearch"
            :items-per-page="10"
            :loading="loading"
            no-data-text="ไม่พบข้อมูลหมวดหมู่"
            hover
          >
            <template #item.image_url="{ item }">
              <div class="tw:py-1">
                <v-img
                  v-if="item.image_url"
                  :src="item.image_url"
                  width="52" height="52"
                  contain
                  class="rbc-table-thumb"
                />
                <div v-else class="rbc-table-thumb--empty">
                  <v-icon size="20" color="grey-lighten-1">mdi-image-off</v-icon>
                </div>
              </div>
            </template>

            <template #item.name="{ item }">
              <span class="tw:text-[15px] tw:font-semibold tw:text-slate-800">{{ item.name || "-" }}</span>
            </template>

            <template #item.slug="{ item }">
              <code class="tw:rounded tw:bg-slate-100 tw:px-2 tw:py-0.5 tw:text-xs tw:text-slate-500">{{ item.slug || "-" }}</code>
            </template>

            <template #item.order="{ item }">
              <span class="tw:text-[14px] tw:font-semibold tw:text-slate-700">{{ item.order ?? "-" }}</span>
            </template>

            <template #item.updated_at="{ item }">
              <div class="tw:flex tw:items-center tw:gap-1">
                <v-icon size="12" color="grey-lighten-1">mdi-clock-outline</v-icon>
                <span class="tw:whitespace-nowrap tw:text-xs tw:text-slate-500">{{ formatDate(item.updated_at) }}</span>
              </div>
            </template>

            <template #item.is_active="{ item }">
              <div class="tw:flex tw:items-center tw:gap-2">
                <form-vee-switch
                  :model-value="Boolean(item.is_active)"
                  :aria-label="`เปิดใช้งานหมวดหมู่ ${item.name || ''}`"
                  color="primary"
                  density="compact"
                  hide-details
                  inset
                  @update:model-value="toggleActive('category', item, Boolean($event))"
                />
                <span :class="['tw:text-xs tw:font-semibold', item.is_active ? 'tw:text-emerald-600' : 'tw:text-slate-500']">
                  {{ item.is_active ? "เปิด" : "ปิด" }}
                </span>
              </div>
            </template>

            <template #item.Action="{ item }">
              <div class="rbc-table-actions">
                <v-btn icon variant="text" size="small" color="primary" title="แก้ไข" :aria-label="`แก้ไขหมวดหมู่ ${item.name || ''}`" @click="toggleCategoryEdit(item)">
                  <v-icon size="16">mdi-pencil</v-icon>
                </v-btn>
                <v-btn icon variant="text" size="small" color="error" title="ลบ" :aria-label="`ลบหมวดหมู่ ${item.name || ''}`" @click="confirmCategoryDelete(item)">
                  <v-icon size="16">mdi-delete</v-icon>
                </v-btn>
              </div>
            </template>
          </v-data-table>
        </div>
      </div>

      <!-- แบรนด์ section -->
      <div class="rbc-table-section">
        <div class="rbc-table-section__header">
          <div class="rbc-table-section__title">
            <v-icon size="18" color="primary" class="mr-1">mdi-store-outline</v-icon>
            <span class="rbc-section-label">แบรนด์</span>
            <span class="rbc-table-section__count">{{ itemSubCategory.length }} รายการ</span>
          </div>
          <v-text-field
            v-model="brandSearch"
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-magnify"
            placeholder="ค้นหาแบรนด์..."
            aria-label="ค้นหาแบรนด์"
            hide-details
            clearable
            class="rbc-search"
          />
        </div>

        <div class="rbc-table-wrap">
          <v-data-table
            :headers="subcategoryHeaders"
            :items="itemSubCategory"
            :search="brandSearch"
            :items-per-page="10"
            :loading="loading"
            no-data-text="ไม่พบข้อมูลแบรนด์"
            hover
          >
            <template #item.image_url="{ item }">
              <div class="tw:py-1">
                <v-img
                  v-if="item.image_url"
                  :src="item.image_url"
                  width="52" height="52"
                  contain
                  class="rbc-table-thumb"
                />
                <div v-else class="rbc-table-thumb--empty">
                  <v-icon size="20" color="grey-lighten-1">mdi-image-off</v-icon>
                </div>
              </div>
            </template>

            <template #item.name="{ item }">
              <span class="tw:text-[15px] tw:font-semibold tw:text-slate-800">{{ item.name || "-" }}</span>
            </template>

            <template #item.slug="{ item }">
              <code class="tw:rounded tw:bg-slate-100 tw:px-2 tw:py-0.5 tw:text-xs tw:text-slate-500">{{ item.slug || "-" }}</code>
            </template>

            <template #item.category_name="{ item }">
              <span class="tw:text-[15px] tw:font-semibold tw:text-slate-800">{{ item.category_name || "-" }}</span>
            </template>

            <template #item.category_brand_order="{ item }">
              <span class="tw:text-[14px] tw:font-semibold tw:text-slate-700">{{ item.category_brand_order ?? "-" }}</span>
            </template>

            <template #item.updated_at="{ item }">
              <div class="tw:flex tw:items-center tw:gap-1">
                <v-icon size="12" color="grey-lighten-1">mdi-clock-outline</v-icon>
                <span class="tw:whitespace-nowrap tw:text-xs tw:text-slate-500">{{ formatDate(item.updated_at) }}</span>
              </div>
            </template>

            <template #item.is_active="{ item }">
              <div class="tw:flex tw:items-center tw:gap-2">
                <form-vee-switch
                  :model-value="Boolean(item.is_active)"
                  :aria-label="`เปิดใช้งานแบรนด์ ${item.name || ''}`"
                  color="primary"
                  density="compact"
                  hide-details
                  inset
                  @update:model-value="toggleActive('brand', item, Boolean($event))"
                />
                <span :class="['tw:text-xs tw:font-semibold', item.is_active ? 'tw:text-emerald-600' : 'tw:text-slate-500']">
                  {{ item.is_active ? "เปิด" : "ปิด" }}
                </span>
              </div>
            </template>

            <template #item.Action="{ item }">
              <div class="rbc-table-actions">
                <v-btn icon variant="text" size="small" color="primary" title="แก้ไข" :aria-label="`แก้ไขแบรนด์ ${item.name || ''}`" @click="toggleSubcategoryEdit(item)">
                  <v-icon size="16">mdi-pencil</v-icon>
                </v-btn>
                <v-btn icon variant="text" size="small" color="error" title="ลบ" :aria-label="`ลบแบรนด์ ${item.name || ''}`" @click="confirmSubcategoryDelete(item)">
                  <v-icon size="16">mdi-delete</v-icon>
                </v-btn>
              </div>
            </template>
          </v-data-table>
        </div>
      </div>

    </div>

  </div>

  <ConfirmDialog
    :model-value="usageDialogOpen"
    :title="usageCopy.title"
    :confirm-label="usageCopy.confirmLabel"
    :icon="usageCopy.icon"
    :loading="usageSubmitting"
    @confirm="runUsageAction()"
    @cancel="closeUsagePrompt()"
  >
    <div role="status"><strong>{{ usageText }}</strong></div>
    <div>{{ usageCopy.effect }}</div>
  </ConfirmDialog>

  </div>
</template>

<style scoped>
.category-form {
  display: grid;
  gap: 16px;
  padding-bottom: 12px;
}
</style>
