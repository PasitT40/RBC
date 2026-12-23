<script setup lang="ts">
import { useFieldValue, useSetFieldValue } from "vee-validate";
import type { ProductRecord } from "~/composables/firestore/types";
import { getProductStatus, isSoftDeletedProduct } from "~/composables/firestore/products";
import StatusBadge from "./StatusBadge.vue";

/** ไม่ส่ง product = กำลังเพิ่มสินค้าใหม่ */
const props = defineProps<{ product?: ProductRecord | null; coverUrl?: string; slug?: string }>();

const showValue = useFieldValue<boolean>("show");
const setShow = useSetFieldValue<boolean>("show");
const status = computed(() => (props.product && isSoftDeletedProduct(props.product) ? "DELETED" : getProductStatus(props.product ?? null)));
</script>

<template>
  <section class="rbc-card summary" aria-label="สรุปสินค้า">
    <UiPhoto class="summary__cover" large :src="coverUrl" alt="รูปปกของสินค้า" empty-text="ยังไม่มีรูปปก" />
    <dl class="kv">
      <dt>สถานะ</dt>
      <dd><StatusBadge v-if="product" :status="status" /><span v-else class="kv__later">จะเป็น "พร้อมขาย" เมื่อบันทึก</span></dd>
      <dt>SKU</dt>
      <dd class="rbc-num"><template v-if="product">{{ product.sku || "–" }}</template><span v-else class="kv__later">ระบบสร้างให้เมื่อบันทึก</span></dd>
      <dt>ลิงก์สินค้า</dt>
      <dd><template v-if="slug">/products/{{ slug }}</template><span v-else class="kv__later">สร้างจากชื่อสินค้า</span></dd>
    </dl>
    <div class="summary__web">
      <div>
        <div class="summary__label">แสดงบนหน้าเว็บ</div>
        <div v-if="product" class="rbc-hint">เปลี่ยนได้ที่<NuxtLink class="rbc-link" to="/products">หน้ารายการสินค้า</NuxtLink></div>
        <div v-else class="rbc-hint">ยังเตรียมข้อมูลไม่ครบ ซ่อนไว้ก่อนได้</div>
      </div>
      <span v-if="product" :class="['rbc-badge rbc-badge--plain', product.show ? 'rbc-badge--ok' : 'rbc-badge--sold']">
        <v-icon :icon="product.show ? 'mdi-eye-outline' : 'mdi-eye-off-outline'" size="16" />{{ product.show ? "แสดงอยู่" : "ซ่อนอยู่" }}
      </span>
      <UiSwitch v-else :model-value="Boolean(showValue)" label="แสดงบนหน้าเว็บ" on-text="แสดง" off-text="ซ่อนไว้ก่อน" @update:model-value="setShow" />
    </div>
  </section>
</template>

<style scoped>
.summary { display: grid; gap: 12px; padding: 20px; }
.summary__cover { width: 100%; aspect-ratio: 4 / 3; }
.kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; align-items: center; margin: 0; font-size: 13.5px; line-height: 1.6; }
.kv dt { color: var(--rbc-ink-3); }
.kv dd { margin: 0; text-align: right; font-weight: 500; overflow-wrap: anywhere; }
.kv__later { font-weight: 400; color: var(--rbc-ink-3); }
.summary__web { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding-top: 12px; border-top: 1px solid var(--rbc-line); }
.summary__web > :last-child { flex: none; }
.summary__label { font-weight: 600; }
@media (max-width: 720px) {
  .summary { padding: 16px 14px; }
  .summary__cover { display: none; }
}
</style>
