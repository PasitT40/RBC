<script setup lang="ts">
import SlipPickButton from "./SlipPickButton.vue";
import SlipThumb from "./SlipThumb.vue";
import type { PaymentRow } from "~/utils/paymentForm";

/** สลิปของเงินหนึ่งก้อนในแบบละเอียด */
defineProps<{ row: PaymentRow }>();
const emit = defineEmits<{ (e: "pick", file: File): void; (e: "remove" | "keep" | "view"): void }>();
</script>

<template>
  <div class="slip">
    <template v-if="row.method === 'CASH'"><span class="slip__text">จะลบสลิปเดิมเมื่อกดบันทึก<small>เงินสดไม่มีสลิป</small></span></template>
    <template v-else-if="row.removesSlip">
      <SlipThumb faded />
      <span class="slip__text">จะลบสลิปนี้เมื่อกดบันทึก</span>
      <UiButton size="sm" @click="emit('keep')">เลิกลบ</UiButton>
    </template>
    <template v-else-if="row.slipFile || row.savedSlip">
      <SlipThumb :url="row.slipUrl" label="ดูสลิป" @view="emit('view')" />
      <span class="slip__text">{{ row.slipFile ? "แนบสลิปแล้ว" : "มีสลิป" }}<small>{{ row.slipFile ? "จะอัปโหลดเมื่อกดบันทึก" : "แตะรูปเพื่อดู" }}</small></span>
      <span class="slip__actions">
        <SlipPickButton small @pick="emit('pick', $event)">เปลี่ยน</SlipPickButton>
        <UiButton size="sm" variant="ghost" icon-only icon="mdi-trash-can-outline" aria-label="ลบสลิป" @click="emit('remove')" />
      </span>
    </template>
    <template v-else>
      <SlipPickButton small icon="mdi-receipt" @pick="emit('pick', $event)">แนบสลิป</SlipPickButton>
      <span class="rbc-hint">ไม่บังคับ แนบทีหลังได้</span>
    </template>
  </div>
</template>

<style scoped>
.slip { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-width: 0; padding-top: 10px; border-top: 1px dashed var(--rbc-line-strong); }
.slip__text { flex: 1; min-width: 96px; font-size: 13.5px; font-weight: 600; line-height: 1.4; }
.slip__text small { display: block; font-size: 12.5px; font-weight: 400; color: var(--rbc-ink-3); }
.slip__actions { display: flex; gap: 6px; }
</style>
