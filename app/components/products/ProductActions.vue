<script setup lang="ts">
import type { ProductRecord } from "~/composables/firestore/types";
import { getDisplayStatus } from "~/utils/productState";

const props = defineProps<{ product: ProductRecord }>();
const emit = defineEmits<{ (e: "sale" | "undo" | "restore"): void; (e: "menu", target: HTMLElement): void }>();
const status = computed(() => getDisplayStatus(props.product));
</script>

<template>
  <div class="acts">
    <UiButton v-if="status === 'DELETED'" class="acts__main" size="sm" icon="mdi-restore" @click="emit('restore')">กู้คืน</UiButton>
    <template v-else-if="status === 'SOLD'">
      <UiButton v-if="product.sold_ref" class="acts__main" size="sm" @click="emit('undo')">ยกเลิกการขาย</UiButton>
      <span v-else class="rbc-hint acts__none" title="รายการขายนี้ไม่มีเลขอ้างอิง จึงยกเลิกจากหน้านี้ไม่ได้">ยกเลิกไม่ได้</span>
    </template>
    <UiButton v-else class="acts__main" size="sm" variant="accent" icon="mdi-receipt" @click="emit('sale')">ขาย</UiButton>
    <UiButton
      v-if="status !== 'DELETED'"
      size="sm"
      variant="ghost"
      icon-only
      icon="mdi-dots-vertical"
      aria-haspopup="menu"
      :aria-label="`ตัวเลือกเพิ่มเติมของ ${product.name || product.sku}`"
      @click="emit('menu', $event.currentTarget as HTMLElement)"
    />
    <span v-else class="acts__spacer" />
  </div>
</template>

<style scoped>
.acts { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.acts__main { min-width: 116px; }
.acts__none { min-width: 116px; text-align: center; }
.acts__spacer { width: 34px; }
@media (max-width: 720px) { .acts__main { min-width: 96px; } .acts__spacer { display: none; } }
</style>
