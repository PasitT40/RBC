<script setup lang="ts">
import { useFieldValue, useFormErrors, useSetFieldValue } from "vee-validate";
import LoadError from "~/components/LoadError.vue";
import SeoPanel from "~/components/form/SeoPanel.vue";
import ProductReadiness, { type ReadinessItem } from "./ProductReadiness.vue";
import ProductSummaryCard from "./ProductSummaryCard.vue";
import StockAge from "./StockAge.vue";
import type { ProductRecord } from "~/composables/firestore/types";
import { formatDateTimeShort, formatMoney, formatSigned } from "~/utils/format";

type SelectOption = { title: string; value: string; props?: { disabled: boolean } };

const NO_DEFECT_TEXT = "ไม่มีตำหนิ";
const MAX_IMAGES = 10;
const CONDITION_SCALE = [
  { value: 5, label: "5", text: "ใหม่ ยังไม่ผ่านการใช้งาน" },
  { value: 4.5, label: "4.5", text: "เหมือนใหม่" },
  { value: 4, label: "4", text: "สวย มีร่องรอยเล็กน้อย" },
  { value: 3, label: "3", text: "ใช้งานปกติ มีร่องรอยชัดเจน" },
  { value: 2.5, label: "ต่ำกว่า 3", text: "มีตำหนิมากหรือมีจุดที่ต้องซ่อม" },
];
/** ลำดับช่องตามที่เห็นบนหน้าจอ ใช้หาช่องแรกที่ต้องแก้ */
const FIELD_ORDER = [
  "image_files", "name", "category_id", "brand_id", "cost_price", "sell_price", "condition", "shutter",
  "defect_detail", "free_gift_detail", "tiktok_url", "seo_title", "seo_description", "seo_image",
];

const props = defineProps<{
  /** มีค่า = กำลังแก้สินค้าเดิม */
  product?: ProductRecord | null;
  saveLabel: string;
  saveLoading?: boolean;
  pageLoading?: boolean;
  /** โหลดหน้าไม่สำเร็จ: ซ่อนฟอร์มทั้งหมดและให้ลองใหม่ */
  loadError?: string;
  /** โหลดเฉพาะหมวดหมู่ / แบรนด์ไม่สำเร็จ: ฟอร์มยังใช้ได้ */
  taxonomyError?: string;
  taxonomyHint?: string;
  taxonomyRefreshLoading?: boolean;
  categoryOptions: SelectOption[];
  brandOptions: SelectOption[];
  brandLoading?: boolean;
  slug?: string;
  /** ลิงก์ของสินค้าต้นทางเมื่อคัดลอก ใช้เตือนว่าต้องเปลี่ยนชื่อ */
  copySourceSlug?: string;
  coverUrl?: string;
  imageCount: number;
  imageHint?: string;
  previewUrls?: string[];
  confirmReplaceImages?: () => Promise<boolean>;
  costPrice?: number;
  sellPrice?: number;
}>();

const emit = defineEmits<{
  (e: "cancel" | "submit" | "retry-load" | "refresh-taxonomy"): void;
  (e: "select-images", value: File | File[] | null): void;
  (e: "reorder-previews", value: string[]): void;
  (e: "remove-preview", index: number): void;
}>();

const seoPanelOpen = defineModel<boolean>("seoPanelOpen", { default: false });

const { isPhone } = useViewport();
const root = ref<HTMLElement | null>(null);

const nameValue = useFieldValue<string>("name");
const categoryValue = useFieldValue<string>("category_id");
const brandValue = useFieldValue<string>("brand_id");
const defectValue = useFieldValue<string>("defect_detail");
const setDefect = useSetFieldValue<string>("defect_detail");
const errors = useFormErrors();

const nameWarning = computed(() => {
  if (!nameValue.value?.trim()) return "";
  if (!props.slug) return "ชื่อต้องมีตัวอักษรภาษาอังกฤษหรือตัวเลขอย่างน้อย 1 ตัว เพื่อใช้สร้างลิงก์สินค้า";
  if (props.copySourceSlug && props.slug === props.copySourceSlug) return "ชื่อยังซ้ำกับสินค้าต้นทาง แก้ชื่อก่อนบันทึก เช่น เติมสีหรือหมายเลขเครื่อง";
  const storedSlug = props.product?.slug;
  if (storedSlug && props.slug !== storedSlug) return `ถ้าเปลี่ยนชื่อ ลิงก์สินค้าบนหน้าเว็บจะเปลี่ยนเป็น ${props.slug} ลิงก์เดิมที่เคยแชร์ไว้จะเปิดไม่ได้`;
  return "";
});

const profit = computed(() =>
  props.costPrice !== undefined && props.sellPrice !== undefined && props.costPrice >= 0 && props.sellPrice >= 0
    ? props.sellPrice - props.costPrice
    : null,
);

const readiness = computed<ReadinessItem[]>(() => [
  { key: "name", label: "ชื่อสินค้า", done: Boolean(nameValue.value?.trim() && props.slug) },
  { key: categoryValue.value ? "brand_id" : "category_id", label: "หมวดหมู่และแบรนด์", done: Boolean(categoryValue.value && brandValue.value) },
  { key: "cost_price", label: "ราคาทุน", done: props.costPrice !== undefined },
  { key: "sell_price", label: "ราคาขาย", done: props.sellPrice !== undefined },
  { key: "defect_detail", label: "รายละเอียดตำหนิ", done: Boolean(defectValue.value?.trim()) },
  { key: "image_files", label: "รูปสินค้าอย่างน้อย 1 รูป", done: props.imageCount > 0 },
]);

const isLiveButIncomplete = computed(() => props.product?.show === true && readiness.value.some((item) => !item.done));

const conditionScale = (value: number) => {
  const current = CONDITION_SCALE.find((item) => (item.value === 2.5 ? value < 3 : item.value === value));
  return { current: current?.text ?? "อยู่ระหว่างสวยกับใช้งานปกติ", others: CONDITION_SCALE.filter((item) => item !== current) };
};

const focusField = async (name: string) => {
  if (name.startsWith("seo_")) seoPanelOpen.value = true;
  await nextTick();
  const field = root.value?.querySelector<HTMLElement>(`[data-field="${name}"]`);
  if (!field) return;
  const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  field.scrollIntoView({ behavior: isReduced ? "auto" : "smooth", block: "center" });
  field.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
};

// เตือนรวมที่หัวหน้าเฉพาะหลังกดบันทึกแล้ว ระหว่างกรอกให้ดูที่แต่ละช่องพอ
const hasTriedToSave = ref(false);
const invalidFields = computed(() => FIELD_ORDER.filter((name) => errors.value[name]));
const goToFirstError = () => {
  if (invalidFields.value[0]) void focusField(invalidFields.value[0]);
};
const showErrors = async () => {
  hasTriedToSave.value = true;
  await nextTick();
  goToFirstError();
};
defineExpose({ showErrors });
</script>

<template>
  <div ref="root" class="editor">
    <div v-if="pageLoading" class="form2" aria-busy="true" aria-label="กำลังโหลดข้อมูลสินค้า">
      <div class="fcol">
        <div v-for="height in [120, 200, 140]" :key="height" class="rbc-card rbc-card__body rbc-stack"><div class="rbc-sk" style="width: 30%" /><div class="rbc-sk" :style="{ height: `${height}px` }" /></div>
      </div>
      <div class="rbc-card rbc-card__body"><div class="rbc-sk" style="height: 240px" /></div>
    </div>

    <div v-else-if="loadError" class="rbc-card">
      <LoadError title="โหลดข้อมูลสินค้าไม่สำเร็จ" :message="loadError" @retry="emit('retry-load')">
        <template #actions><UiButton to="/products">กลับไปหน้าสินค้า</UiButton></template>
      </LoadError>
    </div>

    <template v-else>
      <div class="notices">
        <slot name="notices" />
        <UiNotice v-if="taxonomyError" tone="danger">
          <b>โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ</b> ยังเลือกไม่ได้จนกว่าจะโหลดสำเร็จ
          <template #actions><UiButton size="sm" icon="mdi-refresh" :loading="taxonomyRefreshLoading" @click="emit('refresh-taxonomy')">ลองใหม่</UiButton></template>
        </UiNotice>
        <UiNotice v-if="isLiveButIncomplete" tone="warn"><b>สินค้านี้กำลังแสดงอยู่บนหน้าเว็บ แต่ข้อมูลยังไม่ครบ</b> ดูรายการที่ขาดในกล่อง "พร้อมขึ้นหน้าเว็บ"</UiNotice>
        <UiNotice v-if="hasTriedToSave && invalidFields.length" tone="danger">
          <b>ยังบันทึกไม่ได้ มี {{ invalidFields.length }} จุดที่ต้องแก้</b> ช่องที่ต้องแก้ขึ้นกรอบแดงไว้แล้ว
          <template #actions><UiButton size="sm" @click="goToFirstError">ไปช่องแรก</UiButton></template>
        </UiNotice>
      </div>

      <div class="form2">
        <ProductReadiness v-if="isPhone" :items="readiness" @go="focusField" />

        <div class="fcol">
          <section class="rbc-card">
            <div class="rbc-card__head"><h2 class="rbc-card__title">รูปสินค้า</h2><span class="rbc-hint rbc-num head-note">{{ imageCount }} จาก {{ MAX_IMAGES }} รูป</span></div>
            <div class="rbc-card__body">
              <form-vee-file-input
                name="image_files"
                accept="image/*"
                multiple
                sortable
                removable
                :max-size="10000000"
                :max-files="MAX_IMAGES"
                hint="รูปแรกเป็นรูปปก · ไฟล์ละไม่เกิน 10 MB · ระบบย่อเป็น 1200 x 1200 px ให้อัตโนมัติ"
                :constraint="{ width: 1200, height: 1200, maxSizeKB: 300, label: '1200 x 1200 px' }"
                :preview-urls="previewUrls"
                :confirm-replace="confirmReplaceImages"
                @update:model-value="emit('select-images', $event)"
                @reorder-previews="emit('reorder-previews', $event)"
                @remove-preview="emit('remove-preview', $event)"
              />
              <div v-if="imageHint && !imageCount" class="field-warning" role="status"><v-icon icon="mdi-image-plus" size="16" /><span>{{ imageHint }}</span></div>
            </div>
          </section>

          <section class="rbc-card">
            <div class="rbc-card__head"><h2 class="rbc-card__title">ข้อมูลสินค้า</h2></div>
            <div class="rbc-card__body rbc-stack">
              <div>
                <form-vee-text-field name="name" label="ชื่อสินค้า *" placeholder="เช่น Fujifilm X-T4 Body สีเงิน" hint="ขึ้นต้นด้วยแบรนด์และรุ่น ลูกค้าจะค้นเจอง่าย" persistent-hint />
                <div v-if="nameWarning" class="field-warning" role="status"><v-icon icon="mdi-alert-outline" size="16" /><span>{{ nameWarning }}</span></div>
              </div>
              <div class="rbc-grid2">
                <form-vee-select name="category_id" label="หมวดหมู่ *" :items="categoryOptions" placeholder="เลือกหมวดหมู่" no-data-text="ยังไม่มีหมวดหมู่ให้เลือก" />
                <div>
                  <form-vee-select
                    name="brand_id"
                    label="แบรนด์ *"
                    :items="brandOptions"
                    :disabled="!categoryValue || brandLoading"
                    :loading="brandLoading"
                    :placeholder="categoryValue ? 'เลือกแบรนด์' : 'เลือกหมวดหมู่ก่อน'"
                    no-data-text="หมวดหมู่นี้ยังไม่มีแบรนด์"
                  />
                  <div class="rbc-hint brand-hint">ไม่เจอแบรนด์ที่ต้องการ? <button type="button" class="rbc-link reload" :disabled="taxonomyRefreshLoading" @click="emit('refresh-taxonomy')">{{ taxonomyRefreshLoading ? "กำลังโหลด..." : "โหลดรายการใหม่" }}</button></div>
                </div>
              </div>
              <div v-if="taxonomyHint && !brandValue" class="field-warning" role="status"><v-icon icon="mdi-alert-outline" size="16" /><span>{{ taxonomyHint }}</span></div>
            </div>
          </section>

          <section class="rbc-card">
            <div class="rbc-card__head"><h2 class="rbc-card__title">ราคา</h2></div>
            <div class="rbc-card__body rbc-stack">
              <div class="rbc-grid2">
                <form-vee-text-field name="cost_price" label="ราคาทุน (บาท) *" type="number" min="0" suffix="บาท" hint="ไม่แสดงบนหน้าเว็บ" persistent-hint />
                <form-vee-text-field name="sell_price" label="ราคาขาย (บาท) *" type="number" min="0" suffix="บาท" hint="ราคาที่ลูกค้าเห็นบนหน้าเว็บ" persistent-hint />
              </div>
              <div v-if="profit !== null" :class="['profit', profit < 0 && 'profit--loss']">
                <div><div>กำไรโดยประมาณ</div><b class="rbc-num">{{ formatSigned(profit) }} บาท</b></div>
                <div v-if="costPrice"><div>กำไรต่อทุน</div><b class="rbc-num">{{ ((profit / costPrice) * 100).toFixed(1) }}%</b></div>
                <div v-if="profit < 0" class="profit__note">ราคาขายต่ำกว่าราคาทุน ตรวจสอบราคาอีกครั้งก่อนบันทึก</div>
              </div>
            </div>
          </section>

          <section class="rbc-card">
            <div class="rbc-card__head"><h2 class="rbc-card__title">สภาพและตำหนิ</h2></div>
            <div class="rbc-card__body rbc-stack">
              <div class="rbc-grid2">
                <form-vee-number-stepper name="condition" label="สภาพสินค้า (0 ถึง 5) *" :min="0" :max="5" :step="0.5">
                  <template #hint="{ value }">
                    <b class="scale-now">{{ value }} {{ conditionScale(value).current }}</b>
                    <template v-for="item in conditionScale(value).others" :key="item.label"> · {{ item.label }} {{ item.text }}</template>
                  </template>
                </form-vee-number-stepper>
                <form-vee-text-field name="shutter" label="จำนวนชัตเตอร์ (ครั้ง)" inputmode="numeric" placeholder="เช่น 12500" hint="ไม่ทราบหรือไม่ใช่กล้อง ให้เว้นว่าง" persistent-hint />
              </div>
              <div class="defect">
                <form-vee-text-area name="defect_detail" label="รายละเอียดตำหนิ *" rows="4" auto-grow placeholder="เช่น รอยขนแมวที่ฝาหลัง ยางกริปบวมเล็กน้อย" hint="ข้อความนี้แสดงให้ลูกค้าเห็นบนหน้าเว็บ" persistent-hint />
                <UiButton v-if="!defectValue?.trim()" class="defect__quick" size="sm" @click="setDefect(NO_DEFECT_TEXT)">{{ NO_DEFECT_TEXT }}</UiButton>
              </div>
              <form-vee-text-area name="free_gift_detail" label="ของแถม" rows="2" auto-grow placeholder="เช่น แบตเตอรี่ 2 ก้อน ที่ชาร์จ สายคล้อง" />
            </div>
          </section>

          <section class="rbc-card">
            <div class="rbc-card__head"><h2 class="rbc-card__title">เพิ่มเติม</h2><span class="rbc-hint head-note">ไม่บังคับ</span></div>
            <div class="rbc-card__body">
              <form-vee-text-field name="tiktok_url" label="ลิงก์วิดีโอ TikTok" inputmode="url" placeholder="https://vt.tiktok.com/..." hint="วางลิงก์จากปุ่มแชร์ของ TikTok" persistent-hint />
            </div>
            <SeoPanel v-model:open="seoPanelOpen" subtitle="ไม่ต้องกรอกก็ได้ ระบบใช้ชื่อสินค้า รายละเอียด และรูปปกให้อัตโนมัติ" />
          </section>
        </div>

        <aside class="aside" aria-label="สรุปและความพร้อม">
          <ProductSummaryCard :product="product" :cover-url="coverUrl" :slug="slug" />
          <section v-if="product" class="rbc-card saved">
            <h2 class="rbc-sect-title">ข้อมูลที่บันทึกแล้ว</h2>
            <dl class="kv rbc-num">
              <dt>สร้างเมื่อ</dt><dd>{{ formatDateTimeShort(product.created_at) }}</dd>
              <dt>อัปเดตล่าสุด</dt><dd>{{ formatDateTimeShort(product.updated_at) }}</dd>
              <dt>อายุสต็อก</dt><dd><StockAge :product="product" /></dd>
              <dt>วันที่ขาย</dt><dd>{{ formatDateTimeShort(product.sold_at, "ยังไม่ขาย") }}</dd>
              <dt>ช่องทาง / ราคาที่ขายได้</dt>
              <dd>{{ product.sold_at ? `${product.sold_channel || "–"} / ${formatMoney(product.sold_price)} บาท` : "–" }}</dd>
            </dl>
          </section>
          <!-- อยู่ท้ายสุดเพื่อให้ติดจอไว้ตลอดระหว่างเลื่อนกรอกฟอร์ม -->
          <ProductReadiness v-if="!isPhone" class="aside__sticky" :items="readiness" @go="focusField" />
        </aside>
      </div>

      <UiSaveBar>
        <template #status><slot name="status" /></template>
        <UiButton :disabled="saveLoading" @click="emit('cancel')">ยกเลิก</UiButton>
        <UiButton variant="primary" :loading="saveLoading" loading-text="กำลังบันทึก" @click="emit('submit')">{{ saveLabel }}</UiButton>
      </UiSaveBar>
    </template>
  </div>
</template>

<style scoped>
.editor > :not(.rbc-savebar) { max-width: 1124px; }
.notices { display: grid; gap: 12px; margin-bottom: 16px; }
.notices:not(:has(*)) { display: none; }
.form2 { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 24px; align-items: start; }
.fcol { display: grid; gap: 16px; min-width: 0; }
.aside { display: flex; flex-direction: column; gap: 16px; min-width: 0; align-self: stretch; }
.aside__sticky { position: sticky; top: 92px; }
.head-note { margin-left: auto; }
.brand-hint { margin-top: 6px; }
.reload { padding: 0; border: 0; background: none; font-size: inherit; font-weight: 500; }
.field-warning { display: flex; gap: 6px; margin-top: 6px; font-size: 12.5px; font-weight: 600; line-height: 1.5; color: var(--rbc-warn-text); overflow-wrap: anywhere; }
.profit { display: flex; flex-wrap: wrap; gap: 28px; padding: 12px 14px; border-radius: var(--rbc-r-md); background: var(--rbc-ok-bg); color: var(--rbc-ok-text); font-size: 12.5px; }
.profit b { font-size: 20px; font-weight: 600; line-height: 1.3; }
.profit__note { flex: 0 0 100%; margin-top: -18px; font-size: 13px; font-weight: 600; }
.profit--loss { background: var(--rbc-danger-bg); color: var(--rbc-danger-text); }
.scale-now { font-weight: 600; color: var(--rbc-ink); }
.defect { position: relative; }
.defect__quick { position: absolute; top: -14px; right: 0; }
.saved { display: grid; gap: 10px; padding: 20px; }
.kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; margin: 0; font-size: 13.5px; line-height: 1.6; }
.kv dt { color: var(--rbc-ink-3); }
.kv dd { margin: 0; text-align: right; font-weight: 500; overflow-wrap: anywhere; }

@media (max-width: 1100px) {
  .form2 { grid-template-columns: minmax(0, 1fr) 280px; gap: 16px; }
}
@media (max-width: 720px) {
  .form2 { grid-template-columns: minmax(0, 1fr); }
  .editor :deep(.rbc-card__body) { padding: 16px 14px; }
  .editor :deep(.rbc-card__head) { padding: 12px 14px; }
  .saved { padding: 16px 14px; }
  .defect__quick { position: static; margin-top: 6px; }
}
</style>
