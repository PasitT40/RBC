<script setup lang="ts">
import ProductActions from "./ProductActions.vue";
import ProductPrice from "./ProductPrice.vue";
import ProductStatusLine from "./ProductStatusLine.vue";
import StatusBadge from "./StatusBadge.vue";
import StockAge from "./StockAge.vue";
import type { ProductRecord, ReservationRecord } from "~/composables/firestore/types";
import { getDisplayStatus, getStockAgeDays } from "~/utils/productState";

const props = defineProps<{ product: ProductRecord; reservation: ReservationRecord | null; showBusy: boolean }>();
const emit = defineEmits<{ (e: "sale" | "undo" | "restore"): void; (e: "menu", target: HTMLElement): void; (e: "show", value: boolean): void }>();

const status = computed(() => getDisplayStatus(props.product));
const editPath = computed(() => `/products/edit-${props.product.id}`);
const age = computed(() => getStockAgeDays(props.product));
const isAging = computed(() => (age.value ?? 0) > 60);
</script>

<template>
  <article :class="['card', status === 'DELETED' && 'is-deleted']">
    <div class="card__photo"><UiPhoto :src="product.cover_image" large /></div>
    <div class="card__body">
      <NuxtLink :to="editPath" class="card__name">{{ product.name || "ไม่มีชื่อ" }}</NuxtLink>
      <div class="card__meta">
        <span class="rbc-num">{{ product.sku }}</span><template v-if="product.brand_name"> · {{ product.brand_name }}</template><template v-if="age !== null && !isAging"> · สต็อก {{ age }} วัน</template>
      </div>
      <div class="card__row"><ProductPrice :product="product" /><StatusBadge :status="status" /></div>
      <div class="card__row"><ProductStatusLine :product="product" :reservation="reservation" /><StockAge v-if="isAging" :product="product" /></div>
    </div>
    <div class="card__foot">
      <UiSwitch
        :model-value="Boolean(product.show)"
        :disabled="status === 'DELETED' || showBusy"
        :label="`แสดง ${product.name || product.sku} บนหน้าเว็บ`"
        prefix="หน้าเว็บ: "
        on-text="แสดง"
        off-text="ซ่อน"
        @update:model-value="emit('show', $event)"
      />
      <ProductActions :product="product" @sale="emit('sale')" @undo="emit('undo')" @restore="emit('restore')" @menu="emit('menu', $event)" />
    </div>
  </article>
</template>

<style scoped>
.card { position: relative; display: flex; flex-direction: column; min-width: 0; background: var(--rbc-surface); border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-lg); }
.card__photo { padding: 10px 10px 0; }
.card__photo .rbc-vf { width: 100%; aspect-ratio: 4 / 3; }
.card__body { display: grid; flex: 1; align-content: start; gap: 4px; min-width: 0; padding: 10px 12px 4px; }
.card__name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 14.5px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.card__name:hover { color: var(--rbc-accent-text); }
/* กดตรงไหนของรูปหรือข้อมูลก็เปิดหน้าแก้ไข ส่วนแถบล่างอยู่ชั้นบนกว่า */
.card__name::after { content: ""; position: absolute; inset: 0; }
.card__meta { font-size: 12.5px; line-height: 1.5; color: var(--rbc-ink-3); }
.card__row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; }
.card__row:empty { display: none; }
.card__foot { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px; margin-top: 8px; padding: 6px 8px 8px 12px; border-top: 1px solid var(--rbc-line); }
.card__foot :deep(.acts) { margin-left: auto; }
.card__foot :deep(.acts__main) { min-width: 0; }
.is-deleted .card__name { color: var(--rbc-ink-2); text-decoration: line-through; }
.is-deleted .rbc-vf { opacity: .55; }

@media (max-width: 720px) {
  .card { display: grid; grid-template-columns: 90px minmax(0, 1fr); }
  .card__photo { padding: 10px 0 0 10px; }
  .card__photo .rbc-vf { width: 80px; aspect-ratio: 1; }
  .card__body { gap: 1px; padding: 8px 12px 0; }
  .card__name { font-size: 15px; }
  .card__foot { grid-column: 1 / -1; padding: 5px 4px 5px 10px; }
}
</style>
