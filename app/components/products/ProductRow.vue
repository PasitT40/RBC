<script setup lang="ts">
import ProductActions from "./ProductActions.vue";
import ProductPrice from "./ProductPrice.vue";
import ProductStatusLine from "./ProductStatusLine.vue";
import StatusBadge from "./StatusBadge.vue";
import StockAge from "./StockAge.vue";
import type { ProductRecord, ReservationRecord } from "~/composables/firestore/types";
import { formatDateShort, formatDateTimeShort } from "~/utils/format";
import { getDisplayStatus } from "~/utils/productState";

const props = defineProps<{ product: ProductRecord; reservation: ReservationRecord | null; showBusy: boolean; soldColumn: boolean }>();
const emit = defineEmits<{ (e: "sale" | "undo" | "restore"): void; (e: "menu", target: HTMLElement): void; (e: "show", value: boolean): void }>();

const status = computed(() => getDisplayStatus(props.product));
const editPath = computed(() => `/products/edit-${props.product.id}`);
const meta = computed(() => [props.product.category_name, props.product.brand_name].filter(Boolean).join(" · "));
</script>

<template>
  <tr :class="{ 'is-deleted': status === 'DELETED' }">
    <td class="c-photo"><NuxtLink :to="editPath" tabindex="-1" aria-hidden="true"><UiPhoto :src="product.cover_image" /></NuxtLink></td>
    <td class="c-product">
      <NuxtLink :to="editPath" class="p-name" :title="product.name">{{ product.name || "ไม่มีชื่อ" }}</NuxtLink>
      <div class="p-meta"><span class="rbc-num p-sku">{{ product.sku }}</span><template v-if="meta"> · {{ meta }}</template></div>
    </td>
    <td class="rbc-r"><ProductPrice :product="product" /></td>
    <td><StatusBadge :status="status" /><ProductStatusLine v-if="!soldColumn" :product="product" :reservation="reservation" /></td>
    <td v-if="soldColumn" class="c-date">{{ formatDateShort(product.sold_at) }}<div class="p-meta">{{ product.sold_channel }}</div></td>
    <td v-else><StockAge :product="product" /></td>
    <td>
      <UiSwitch
        :model-value="Boolean(product.show)"
        :disabled="status === 'DELETED' || showBusy"
        :label="`แสดง ${product.name || product.sku} บนหน้าเว็บ`"
        on-text="แสดง"
        off-text="ซ่อน"
        @update:model-value="emit('show', $event)"
      />
    </td>
    <td class="c-date c-updated rbc-muted rbc-num">{{ formatDateTimeShort(product.updated_at ?? product.created_at) }}</td>
    <td><ProductActions :product="product" @sale="emit('sale')" @undo="emit('undo')" @restore="emit('restore')" @menu="emit('menu', $event)" /></td>
  </tr>
</template>

<style scoped>
.c-photo { width: 76px; }
.c-photo .rbc-vf { width: 52px; height: 52px; }
.c-product { min-width: 212px; max-width: 420px; }
.c-date { white-space: nowrap; }
.p-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 14.5px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.p-name:hover { color: var(--rbc-accent-text); }
.p-meta { margin-top: 1px; font-size: 12.5px; line-height: 1.5; color: var(--rbc-ink-3); }
.p-sku { color: var(--rbc-ink-2); }
.is-deleted .p-name { color: var(--rbc-ink-2); text-decoration: line-through; }
.is-deleted .rbc-vf { opacity: .55; }
/* แถบข้างกินที่ไป จอ 1280 จึงต้องซ่อนคอลัมน์นี้ ไม่งั้นปุ่มท้ายแถวหลุดขอบ */
@media (max-width: 1340px) { .c-updated { display: none; } }
</style>
