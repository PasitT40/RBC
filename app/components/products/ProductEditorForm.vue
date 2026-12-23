<script setup lang="ts">
import { useFieldValue, useSetFieldValue } from "vee-validate";
import LoadError from "~/components/LoadError.vue";
import SeoPanel from "~/components/form/SeoPanel.vue";

type SelectOption = {
  title: string;
  value: string;
  props?: { disabled: boolean };
};

const NO_DEFECT_TEXT = "ไม่มีตำหนิ";
const CONDITION_HINT =
  "5 = ใหม่ ยังไม่ผ่านการใช้งาน · 4.5 = เหมือนใหม่ · 4 = สวย มีร่องรอยเล็กน้อย · 3 = ใช้งานปกติ มีร่องรอยชัดเจน · ต่ำกว่า 3 = มีตำหนิมากหรือมีจุดที่ต้องซ่อม";

const props = defineProps<{
  saveLabel?: string;
  saveLoading?: boolean;
  saveDisabled?: boolean;
  pageLoading?: boolean;
  /** โหลดหน้าไม่สำเร็จ: ซ่อนฟอร์มทั้งหมดและให้ลองใหม่ */
  loadError?: string;
  /** โหลดเฉพาะหมวดหมู่ / แบรนด์ไม่สำเร็จ: ฟอร์มยังใช้ได้ */
  taxonomyError?: string;
  categoryOptions: SelectOption[];
  brandOptions: SelectOption[];
  brandDisabled?: boolean;
  brandLoading?: boolean;
  taxonomyRefreshLoading?: boolean;
  slugPreview?: string;
  /** ลิงก์ที่บันทึกไว้แล้ว ใช้เตือนเมื่อเปลี่ยนชื่อแล้วลิงก์เปลี่ยน */
  storedSlug?: string;
  /** ลิงก์ของสินค้าต้นทางเมื่อคัดลอก ใช้เตือนว่าต้องเปลี่ยนชื่อ */
  copySourceSlug?: string;
  skuValue?: string;
  publicReadinessIssues?: string[];
  hiddenInfoMessage?: string;
  publishActive?: boolean | null;
  imageHint?: string;
  previewUrls?: string[];
  confirmReplaceImages?: () => Promise<boolean>;
  costPrice?: number;
  sellPrice?: number;
}>();

const emit = defineEmits<{
  (e: "cancel"): void;
  (e: "submit"): void;
  (e: "retry-load"): void;
  (e: "refresh-taxonomy"): void;
  (e: "select-images", value: File | File[] | null): void;
  (e: "reorder-previews", value: string[]): void;
  (e: "remove-preview", index: number): void;
}>();

const seoPanelOpen = defineModel<boolean>("seoPanelOpen", { default: false });

const nameValue = useFieldValue<string>("name");
const defectValue = useFieldValue<string>("defect_detail");
const setDefect = useSetFieldValue<string>("defect_detail");

const hasWarning = computed(() => Boolean(props.publishActive && props.publicReadinessIssues?.length));
const hasHiddenInfo = computed(() => props.publishActive === false && Boolean(props.hiddenInfoMessage));

const nameWarning = computed(() => {
  if (!nameValue.value?.trim()) return "";
  if (!props.slugPreview) {
    return "ชื่อต้องมีตัวอักษรภาษาอังกฤษหรือตัวเลขอย่างน้อย 1 ตัว เพื่อใช้สร้างลิงก์สินค้า";
  }
  if (props.copySourceSlug && props.slugPreview === props.copySourceSlug) {
    return "ชื่อนี้ซ้ำกับสินค้าต้นทาง กรุณาแก้ชื่อก่อนบันทึก เช่น เติมสีหรือหมายเลขเครื่อง";
  }
  if (props.storedSlug && props.slugPreview !== props.storedSlug) {
    return `ถ้าเปลี่ยนชื่อ ลิงก์สินค้าบนหน้าเว็บจะเปลี่ยนเป็น ${props.slugPreview} ลิงก์เดิมที่เคยแชร์ไว้จะเปิดไม่ได้`;
  }
  return "";
});

const estimatedProfit = computed(() =>
  props.costPrice !== undefined && props.sellPrice !== undefined && props.costPrice >= 0 && props.sellPrice >= 0
    ? props.sellPrice - props.costPrice
    : null,
);
</script>

<template>
  <div>
    <div class="rbc-page-container tw:py-6" style="max-width: 1000px">
      <div v-if="pageLoading" class="py-16 d-flex justify-center">
        <v-progress-circular indeterminate color="primary" />
      </div>

      <LoadError v-else-if="loadError" title="โหลดข้อมูลสินค้าไม่สำเร็จ" :message="loadError" @retry="emit('retry-load')" />

      <template v-else>
        <slot name="summary" />

        <v-alert v-if="taxonomyError" type="error" variant="tonal" class="mb-6">
          <div class="d-flex flex-wrap align-center justify-space-between ga-3">
            <span>โหลดหมวดหมู่ / แบรนด์ไม่สำเร็จ: {{ taxonomyError }}</span>
            <v-btn
              variant="outlined"
              size="small"
              prepend-icon="mdi-refresh"
              :loading="taxonomyRefreshLoading"
              @click="emit('refresh-taxonomy')"
            >
              ลองใหม่
            </v-btn>
          </div>
        </v-alert>

        <v-alert v-if="hasWarning" type="warning" variant="tonal" class="mb-6">
          <slot name="warning-message">
            ยังเปิดขายบนหน้าเว็บไม่ได้ เพราะข้อมูลยังไม่ครบ: {{ publicReadinessIssues?.join(", ") }}
          </slot>
        </v-alert>
        <v-alert v-else-if="hasHiddenInfo" type="info" variant="tonal" class="mb-6">
          {{ hiddenInfoMessage }}
        </v-alert>

        <div class="mb-6">
          <slot name="top-aside">
            <v-sheet rounded="lg" color="panel" class="pa-4">
              <div class="text-caption text-medium-emphasis">SKU: {{ skuValue || "ระบบจะสร้างให้อัตโนมัติเมื่อบันทึก" }}</div>
              <div class="text-caption text-medium-emphasis">ลิงก์สินค้าที่ระบบจะสร้างให้: {{ slugPreview || "-" }}</div>
            </v-sheet>
          </slot>
        </div>

        <section class="rbc-card mb-6">
          <div class="rbc-card__header">
            <h2 class="rbc-card__title"><v-icon size="16" color="primary">mdi-package-variant</v-icon>ข้อมูลสินค้า</h2>
          </div>
          <div class="rbc-card__body">
            <v-row>
              <v-col cols="12">
                <form-vee-text-field name="name" label="ชื่อสินค้า *" />
                <div v-if="nameWarning" class="rbc-field-warning" role="status">
                  <v-icon size="16">mdi-alert-outline</v-icon>
                  <span>{{ nameWarning }}</span>
                </div>
              </v-col>
              <v-col cols="12" md="6">
                <form-vee-select
                  name="category_id"
                  label="หมวดหมู่ *"
                  item-title="title"
                  item-value="value"
                  :items="categoryOptions"
                />
              </v-col>
              <v-col cols="12" md="6">
                <form-vee-select
                  name="brand_id"
                  label="แบรนด์ *"
                  item-title="title"
                  item-value="value"
                  :items="brandOptions"
                  :disabled="brandDisabled || brandLoading"
                  :loading="brandLoading"
                  :placeholder="brandDisabled ? 'เลือกหมวดหมู่ก่อน' : undefined"
                />
                <div class="d-flex justify-end mt-1">
                  <v-btn
                    variant="text"
                    color="primary"
                    size="small"
                    :loading="taxonomyRefreshLoading"
                    prepend-icon="mdi-refresh"
                    @click="emit('refresh-taxonomy')"
                  >
                    รีเฟรชหมวดหมู่ / แบรนด์
                  </v-btn>
                </div>
              </v-col>
              <v-col cols="12" md="6">
                <form-vee-number-stepper
                  name="condition"
                  label="สภาพสินค้า (0-5) *"
                  :min="0"
                  :max="5"
                  :step="0.5"
                  :hint="CONDITION_HINT"
                />
              </v-col>
              <v-col cols="12" md="6">
                <form-vee-text-field
                  name="shutter"
                  label="จำนวนชัตเตอร์ (ครั้ง)"
                  inputmode="numeric"
                  placeholder="เช่น 12500"
                  hint="ไม่ทราบหรือไม่ใช่กล้อง ให้เว้นว่าง"
                  persistent-hint
                />
              </v-col>
            </v-row>
          </div>
        </section>

        <section class="rbc-card mb-6">
          <div class="rbc-card__header">
            <h2 class="rbc-card__title"><v-icon size="16" color="primary">mdi-image-multiple-outline</v-icon>รูปสินค้า</h2>
          </div>
          <div class="rbc-card__body">
            <div class="text-caption text-medium-emphasis mb-4">{{ imageHint }}</div>
            <form-vee-file-input
              name="image_files"
              label="เลือกรูปสินค้า"
              accept="image/*"
              multiple
              :max-size="10000000"
              :max-files="10"
              :constraint="{ width: 1200, height: 1200, maxSizeKB: 300, label: '1200 x 1200 px' }"
              :preview-urls="previewUrls"
              :confirm-replace="confirmReplaceImages"
              sortable
              removable
              @update:model-value="emit('select-images', $event)"
              @reorder-previews="emit('reorder-previews', $event)"
              @remove-preview="emit('remove-preview', $event)"
            />
          </div>
        </section>

        <section class="rbc-card mb-6">
          <div class="rbc-card__header">
            <h2 class="rbc-card__title"><v-icon size="16" color="primary">mdi-cash</v-icon>ราคา</h2>
          </div>
          <div class="rbc-card__body">
            <v-row>
              <v-col cols="12" md="6">
                <form-vee-text-field
                  name="cost_price"
                  label="ราคาทุน (บาท) *"
                  type="number"
                  min="0"
                  hint="ไม่แสดงบนหน้าเว็บ"
                  persistent-hint
                />
              </v-col>
              <v-col cols="12" md="6">
                <form-vee-text-field
                  name="sell_price"
                  label="ราคาขาย (บาท) *"
                  type="number"
                  min="0"
                  hint="ราคาที่ลูกค้าเห็นบนหน้าเว็บ"
                  persistent-hint
                />
              </v-col>
              <v-col v-if="estimatedProfit !== null" cols="12">
                <div class="rbc-profit-strip">
                  <div>
                    <div class="rbc-profit-strip__label">กำไรโดยประมาณ</div>
                    <div
                      class="tw:text-2xl tw:font-bold tw:mt-1"
                      :style="{ color: estimatedProfit >= 0 ? 'var(--rbc-tone-profit)' : 'var(--rbc-danger-strong)' }"
                    >
                      {{ estimatedProfit >= 0 ? "+" : "" }}{{ estimatedProfit.toLocaleString("th-TH") }} ฿
                    </div>
                  </div>
                  <div v-if="costPrice" class="rbc-profit-strip__ratio">
                    <div class="rbc-profit-strip__label">กำไรต่อทุน</div>
                    <div class="tw:text-lg tw:font-bold tw:mt-1 tw:text-slate-700">
                      {{ ((estimatedProfit / costPrice) * 100).toFixed(1) }}%
                    </div>
                  </div>
                </div>
              </v-col>
            </v-row>
          </div>
        </section>

        <section class="rbc-card mb-6">
          <div class="rbc-card__header">
            <h2 class="rbc-card__title"><v-icon size="16" color="primary">mdi-text-box-outline</v-icon>รายละเอียด</h2>
          </div>
          <div class="rbc-card__body">
            <v-row>
              <v-col cols="12">
                <button
                  v-if="!defectValue?.trim()"
                  type="button"
                  class="rbc-filter-chip tw:mb-2"
                  @click="setDefect(NO_DEFECT_TEXT)"
                >
                  {{ NO_DEFECT_TEXT }}
                </button>
                <form-vee-text-area
                  name="defect_detail"
                  label="รายละเอียดตำหนิ *"
                  rows="5"
                  auto-grow
                  placeholder="เช่น รอยขนแมวที่ฝาหลัง ยางกริปบวมเล็กน้อย"
                  hint="ข้อความนี้แสดงให้ลูกค้าเห็นบนหน้าเว็บ"
                  persistent-hint
                />
              </v-col>
              <v-col cols="12">
                <form-vee-text-area
                  name="free_gift_detail"
                  label="ของแถม"
                  rows="3"
                  auto-grow
                  placeholder="เช่น แบตเตอรี่ 2 ก้อน ที่ชาร์จ สายคล้อง"
                />
              </v-col>
              <v-col cols="12">
                <form-vee-text-field
                  name="tiktok_url"
                  label="ลิงก์วิดีโอ TikTok"
                  prepend-inner-icon="mdi-video"
                  placeholder="https://vt.tiktok.com/..."
                  hint="ไม่บังคับ วางลิงก์จากปุ่มแชร์ของ TikTok"
                  persistent-hint
                />
              </v-col>
            </v-row>
          </div>
        </section>

        <SeoPanel
          v-model:open="seoPanelOpen"
          class="mb-6"
          subtitle="ไม่ต้องกรอกก็ได้ ระบบจะใช้ชื่อสินค้า รายละเอียด และรูปปกให้อัตโนมัติ"
        />
      </template>
    </div>

    <div class="rbc-form-sticky-bar">
      <div class="rbc-form-sticky-bar__inner">
        <v-btn variant="outlined" color="neutral" rounded="lg" @click="emit('cancel')">ยกเลิก</v-btn>
        <v-btn class="rbc-btn-primary" rounded="lg" :loading="saveLoading" :disabled="saveDisabled" @click="emit('submit')">
          {{ saveLabel || "บันทึก" }}
        </v-btn>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rbc-field-warning {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  margin-top: 6px;
  padding: 8px 10px;
  border: 1px solid var(--rbc-warning-border);
  border-radius: 8px;
  background: var(--rbc-warning-bg);
  color: var(--rbc-warning-text);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.rbc-profit-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
  align-items: center;
  padding: 16px;
  border: 1px solid var(--rbc-accent-border);
  border-radius: 12px;
  background: var(--rbc-accent-bg);
}

.rbc-profit-strip__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--rbc-text-secondary);
}

.rbc-profit-strip__ratio {
  padding-left: 24px;
  border-left: 1px solid var(--rbc-accent-border);
}

.rbc-form-sticky-bar {
  position: sticky;
  bottom: 0;
  background: var(--rbc-surface-glass);
  backdrop-filter: blur(8px);
  border-top: 1px solid var(--rbc-border-subtle);
  padding: 12px 0;
  z-index: 10;
}

.rbc-form-sticky-bar__inner {
  max-width: 1000px;
  margin: 0 auto;
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 0 24px;
}
</style>
