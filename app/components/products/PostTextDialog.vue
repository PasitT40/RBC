<script setup lang="ts">
import ProductStrip from "./ProductStrip.vue";
import type { ProductRecord } from "~/composables/firestore/types";
import { buildPostText, buildProductUrl } from "~/utils/postText";

const props = defineProps<{ /** ฟอร์มมีการแก้ที่ยังไม่บันทึก */ hasUnsavedChanges?: boolean }>();

const storefrontUrl = String(useRuntimeConfig().public.storefrontUrl || "");
const toast = useAppToast();

const product = ref<ProductRecord | null>(null);
const isOpen = ref(false);
const text = ref("");
const copyFailed = ref(false);
const textarea = ref<HTMLTextAreaElement | null>(null);

const reset = () => { text.value = product.value ? buildPostText(product.value, storefrontUrl) : ""; };

const open = (target: ProductRecord) => {
  product.value = target;
  copyFailed.value = false;
  reset();
  isOpen.value = true;
};
defineExpose({ open });

const copy = async () => {
  try {
    await navigator.clipboard.writeText(text.value);
    isOpen.value = false;
    toast.success("คัดลอกข้อความแล้ว");
  } catch (error) {
    console.error("คัดลอกข้อความไม่สำเร็จ", error);
    copyFailed.value = true;
    textarea.value?.focus();
    textarea.value?.select();
  }
};

const missingLinkReason = computed(() => {
  if (!product.value || buildProductUrl(product.value, storefrontUrl)) return "";
  return product.value.show === true
    ? "ยังไม่ได้ตั้งที่อยู่หน้าเว็บในระบบ ใส่ลิงก์เองได้ก่อนคัดลอก"
    : "เพราะสินค้าซ่อนจากหน้าเว็บอยู่ เปิดแสดงบนหน้าเว็บก่อน ถ้าต้องการให้มีลิงก์";
});
</script>

<template>
  <UiDialog :model-value="isOpen" title="คัดลอกข้อความโพสต์" :width="600" initial-focus="textarea" @close="isOpen = false">
    <template v-if="product">
      <ProductStrip :product="product" />
      <UiNotice v-if="copyFailed" tone="danger">คัดลอกไม่สำเร็จ เลือกข้อความแล้วคัดลอกเองได้</UiNotice>
      <UiField label="ข้อความ (แก้ได้ก่อนคัดลอก)">
        <template #default="{ id, describedBy }"><textarea :id="id" ref="textarea" v-model="text" class="rbc-textarea" rows="10" :aria-describedby="describedBy" /></template>
        <template #hint>
          <span class="post-hint"><span>ข้อความนี้ไม่มีราคาทุนและข้อมูลผู้จอง การแก้ที่นี่ไม่เปลี่ยนข้อมูลสินค้า</span><span class="rbc-num">{{ text.length }} ตัวอักษร</span></span>
        </template>
      </UiField>
      <UiNotice v-if="props.hasUnsavedChanges">ข้อความนี้ใช้ข้อมูลที่บันทึกล่าสุด ยังไม่รวมที่แก้ค้างอยู่</UiNotice>
      <UiNotice v-if="missingLinkReason" tone="warn" icon="mdi-link-off"><b>ข้อความนี้ไม่มีลิงก์</b> {{ missingLinkReason }}</UiNotice>
      <UiNotice v-if="!product.defect_detail">สินค้านี้ยังไม่ได้กรอกตำหนิ ข้อความจึงไม่มีบรรทัดตำหนิ</UiNotice>
    </template>
    <template #footer>
      <UiButton class="rbc-grow" variant="ghost" icon="mdi-undo" @click="reset">คืนข้อความเดิม</UiButton>
      <UiButton @click="isOpen = false">ปิด</UiButton>
      <UiButton variant="primary" icon="mdi-content-copy" @click="copy">คัดลอกข้อความ</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.post-hint { display: flex; justify-content: space-between; gap: 12px; }
.post-hint > :last-child { flex: none; }
</style>
