<script setup lang="ts">
import { useForm } from "vee-validate";
import * as yup from "yup";
import SeoPanel from "~/components/form/SeoPanel.vue";
import VeeFileInput from "~/components/form/VeeFileInput.vue";
import VeeSelect from "~/components/form/VeeSelect.vue";
import VeeTextField from "~/components/form/VeeTextField.vue";
import type { BrandRecord, CategoryRecord } from "~/composables/firestore/types";

/** หมวดของแบรนด์ที่เปิดอยู่ตอนกดแก้ไข */
type BrandLink = { categoryId: string; order: number | null };
type FormValues = {
  name: string;
  seo_title: string;
  seo_description: string;
  seo_image: string;
  category_id: string;
  order: number | null;
  image: File | null;
};

const props = defineProps<{ categories: CategoryRecord[] }>();
const emit = defineEmits<{ (e: "saved", result: { kind: "category" | "brand"; id: string; categoryId: string }): void }>();

const {
  addCategory, updateCategory, addSubcategory, updateSubcategory,
  isCategoryNameDuplicate, isSubcategoryNameDuplicate,
} = useCategoriesFirestore();
const toast = useAppToast();

const IMAGE_CONSTRAINT = { width: 1200, height: 1200, maxSizeKB: 300, label: "1200 x 1200 px" };

const kind = ref<"category" | "brand">("category");
const editing = shallowRef<CategoryRecord | BrandRecord | null>(null);
const link = ref<BrandLink>({ categoryId: "", order: null });
const isOpen = ref(false);
const isSaving = ref(false);
const saveError = ref("");
const seoOpen = ref(false);

const isBrand = computed(() => kind.value === "brand");
const noun = computed(() => (isBrand.value ? "แบรนด์" : "หมวดหมู่"));

const schema = computed(() => yup.object({
  name: yup.string().trim().required(`กรุณากรอกชื่อ${noun.value}`),
  seo_title: yup.string().nullable().default(""),
  seo_description: yup.string().nullable().default(""),
  seo_image: yup
    .string()
    .transform((value, originalValue) => (originalValue === "" || originalValue === null ? undefined : value))
    .url("ลิงก์รูป SEO ต้องเป็น URL ที่ถูกต้อง")
    .nullable()
    .optional(),
  category_id: isBrand.value ? yup.string().required("กรุณาเลือกหมวดหมู่") : yup.string().nullable().optional(),
  order: yup
    .number()
    .typeError("กรุณากรอกเป็นตัวเลข")
    .transform((value, originalValue) => (originalValue === "" || originalValue === null ? null : value))
    .nullable()
    .min(1, "ลำดับต้องเริ่มต้นที่ 1"),
  image: editing.value ? yup.mixed().nullable().optional() : yup.mixed().required("กรุณาเลือกรูปภาพ"),
}));

const { handleSubmit, resetForm, setFieldValue, setFieldError, values } = useForm<FormValues>({ validationSchema: schema });

const open = async (nextKind: "category" | "brand", item: CategoryRecord | BrandRecord | null, nextLink: BrandLink = { categoryId: "", order: null }) => {
  kind.value = nextKind;
  editing.value = item;
  link.value = nextLink;
  saveError.value = "";
  isOpen.value = true;
  await nextTick();
  const order = nextKind === "brand" ? nextLink.order : item?.order;
  resetForm({
    values: {
      name: item?.name ?? "",
      seo_title: item?.seo_title || "",
      seo_description: item?.seo_description || "",
      seo_image: item?.seo_image || "",
      category_id: nextLink.categoryId,
      order: typeof order === "number" ? order : null,
      image: null,
    },
  });
  seoOpen.value = Boolean(item?.seo_title || item?.seo_description || item?.seo_image);
};
defineExpose({ open });

const categoryOptions = computed(() => props.categories.map((item) => ({ title: item.is_active ? item.name : `${item.name} (ปิดอยู่)`, value: item.id })));
const categoryName = (id: string) => props.categories.find((item) => item.id === id)?.name ?? "";
const isMoving = computed(() => Boolean(isBrand.value && editing.value && link.value.categoryId && values.category_id && values.category_id !== link.value.categoryId));

// ลำดับเดิมเป็นของหมวดเดิม ย้ายหมวดแล้วให้ต่อท้าย เว้นแต่ผู้ใช้จะกรอกเอง
watch(() => values.category_id, (categoryId, previous) => {
  if (!isOpen.value || !isBrand.value || !editing.value || !previous || !categoryId) return;
  setFieldValue("order", categoryId === link.value.categoryId ? link.value.order : null, false);
});

const orderHint = computed(() => (editing.value && !isMoving.value
  ? "เลขน้อยแสดงก่อน รายการอื่นจะเลื่อนลำดับให้อัตโนมัติ"
  : "เลขน้อยแสดงก่อน เว้นว่างได้ ระบบจะต่อท้ายให้"));

const normalizeOrder = (value: unknown) => {
  if (value === "" || value === null || value === undefined) return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 1 ? Math.trunc(numeric) : undefined;
};

const formArea = ref<HTMLElement | null>(null);
const focusFirstError = async () => {
  await nextTick();
  formArea.value?.querySelector<HTMLElement>(".v-input--error input, .upzone--error input")?.focus();
};

const save = handleSubmit(async (form) => {
  if (isSaving.value) return;
  isSaving.value = true;
  saveError.value = "";
  const item = editing.value;
  const name = form.name.trim();
  const shared = {
    name,
    seo_title: form.seo_title?.trim() || "",
    seo_description: form.seo_description?.trim() || "",
    seo_image: form.seo_image?.trim() || null,
    ...(form.image ? { file: form.image } : {}),
  };
  const order = normalizeOrder(form.order);
  try {
    const isDuplicate = isBrand.value
      ? await isSubcategoryNameDuplicate(name, form.category_id, item?.id)
      : await isCategoryNameDuplicate(name, item?.id);
    if (isDuplicate) {
      setFieldError("name", isBrand.value ? `ชื่อแบรนด์ "${name}" มีอยู่แล้วในหมวดหมู่นี้` : `ชื่อหมวดหมู่ "${name}" มีอยู่แล้วในระบบ`);
      void focusFirstError();
      return;
    }

    let id = item?.id ?? "";
    if (isBrand.value) {
      const brand = { ...shared, category_id: form.category_id, categoryBrandOrder: order };
      if (item) await updateSubcategory(item.id, { ...brand, previous_category_id: link.value.categoryId || undefined });
      else id = await addSubcategory(brand);
    } else if (item) await updateCategory(item.id, { ...shared, order });
    else id = await addCategory({ ...shared, order });

    toast.success(isMoving.value ? `ย้ายแบรนด์ไป "${categoryName(form.category_id)}" แล้ว` : `${item ? "บันทึก" : "เพิ่ม"}${noun.value}แล้ว`);
    isOpen.value = false;
    emit("saved", { kind: kind.value, id, categoryId: isBrand.value ? form.category_id : id });
  } catch (error) {
    console.error(`บันทึก${noun.value}ไม่สำเร็จ`, error);
    saveError.value = toast.resolveErrorMessage(error, `บันทึก${noun.value}ไม่สำเร็จ กรุณาลองใหม่`);
  } finally {
    isSaving.value = false;
  }
}, ({ errors }) => {
  // ช่อง SEO พับอยู่ ถ้าไม่เปิดให้ ผู้ใช้จะไม่เห็นว่าผิดตรงไหน
  if (errors.seo_image) seoOpen.value = true;
  void focusFirstError();
});
</script>

<template>
  <UiDialog :model-value="isOpen" :title="`${editing ? 'แก้ไข' : 'เพิ่ม'}${noun}`" :width="560" form :busy="isSaving" initial-focus="input" @close="isOpen = false" @submit="save">
    <div ref="formArea" class="rbc-stack">
      <UiNotice v-if="saveError" tone="danger">{{ saveError }}</UiNotice>
      <VeeTextField name="name" :label="`ชื่อ${noun} *`" hint="ระบบจะสร้างลิงก์หน้าเว็บจากชื่อให้อัตโนมัติ" persistent-hint autocomplete="off" />
      <div v-if="isBrand" class="rbc-grid2">
        <VeeSelect name="category_id" label="หมวดหมู่ *" :items="categoryOptions" :hint="editing ? 'เปลี่ยนหมวดหมู่คือการย้ายแบรนด์ออกจากหมวดเดิม' : ''" persistent-hint />
        <VeeTextField name="order" label="ลำดับในหมวดหมู่" type="number" inputmode="numeric" min="1" :hint="orderHint" persistent-hint />
      </div>
      <VeeTextField v-else class="order-field" name="order" label="ลำดับการแสดงผล" type="number" inputmode="numeric" min="1" :hint="orderHint" persistent-hint />
      <UiNotice v-if="isMoving" tone="warn">แบรนด์จะย้ายจาก "{{ categoryName(link.categoryId) }}" ไป "{{ categoryName(values.category_id) }}" สินค้าเดิมยังอยู่ในหมวดเดิม และต้องเลือกแบรนด์ใหม่เมื่อแก้ไข</UiNotice>
      <VeeFileInput
        name="image"
        :label="editing ? `รูปภาพ${noun}` : `รูปภาพ${noun} *`"
        :title="editing ? 'เปลี่ยนรูป' : 'ลากรูปมาวาง หรือกดเลือกรูป'"
        :max-size="8000000"
        :constraint="IMAGE_CONSTRAINT"
        :preview-url="editing?.image_url || undefined"
      />
      <SeoPanel v-model:open="seoOpen" :subtitle="isBrand ? 'ยังไม่ถูกใช้บนหน้าเว็บในตอนนี้ เก็บไว้สำหรับอนาคต' : 'ไม่ต้องกรอกก็ได้ ระบบจะใช้ชื่อและรูปหมวดหมู่ให้อัตโนมัติ'" image-hint="เว้นว่างได้ ระบบจะใช้รูปที่อัปโหลด" />
    </div>
    <template #footer>
      <UiButton :disabled="isSaving" @click="isOpen = false">ยกเลิก</UiButton>
      <UiButton type="submit" variant="primary" icon="mdi-check" :loading="isSaving" loading-text="กำลังบันทึก">บันทึก</UiButton>
    </template>
  </UiDialog>
</template>
