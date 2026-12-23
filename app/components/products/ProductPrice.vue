<script setup lang="ts">
import type { ProductRecord } from "~/composables/firestore/types";
import { formatMoney } from "~/utils/format";
import { getDisplayStatus } from "~/utils/productState";

const props = defineProps<{ product: ProductRecord }>();
const soldPrice = computed(() => {
  const { sold_price: sold, sell_price: listed } = props.product;
  return getDisplayStatus(props.product) === "SOLD" && typeof sold === "number" && sold !== listed ? sold : null;
});
</script>

<template>
  <div class="price rbc-num">
    <template v-if="soldPrice !== null">
      <s aria-label="ราคาตั้ง">{{ formatMoney(product.sell_price) }}</s>{{ formatMoney(soldPrice) }}<small>ขายจริง</small>
    </template>
    <template v-else>{{ formatMoney(product.sell_price) }}</template>
  </div>
</template>

<style scoped>
.price { font-weight: 600; font-size: 15px; white-space: nowrap; }
.price s { display: block; font-size: 12.5px; font-weight: 400; color: var(--rbc-ink-3); }
.price small { display: block; font-size: 12px; font-weight: 500; color: var(--rbc-ok-text); }
</style>
