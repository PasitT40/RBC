<script setup lang="ts">
import SlipThumb from "./SlipThumb.vue";
import type { SlipUpload } from "~/composables/useSlipUpload";

/** ข้อมูลหลักบันทึกแล้ว เหลือแค่รูป text บอกสิ่งที่บันทึกไป */
defineProps<{ upload: SlipUpload; text: string; safeText?: string }>();
</script>

<template>
  <div class="rbc-stack">
    <UiNotice icon="mdi-check"><b>{{ text }}</b><template v-if="upload.status.value === 'failed' && safeText">{{ ` ${safeText}` }}</template></UiNotice>
    <UiNotice v-if="upload.status.value === 'failed'" tone="warn">
      อัปโหลดสลิปไม่สำเร็จ {{ upload.items.value.length }} รูป {{ upload.reason.value || "ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง" }} หรือแนบทีหลังได้ที่ รายงาน › ยอดขาย › รับเงิน
    </UiNotice>
    <div v-for="item in upload.items.value" :key="item.paymentId" class="item">
      <SlipThumb :url="item.url" />
      <span :class="['item__text', upload.status.value === 'failed' && 'rbc-text-danger']">{{ upload.status.value === "failed" ? "ยังไม่ได้อัปโหลด" : "กำลังอัปโหลดสลิป…" }}<small class="rbc-num">{{ item.text }}</small></span>
      <span v-if="upload.status.value !== 'failed'" class="rbc-spin" aria-hidden="true" />
    </div>
  </div>
</template>

<style scoped>
.item { display: flex; align-items: center; gap: 10px; }
.item__text { flex: 1; min-width: 0; font-size: 13.5px; font-weight: 600; line-height: 1.4; }
.item__text small { display: block; font-size: 12.5px; font-weight: 400; color: var(--rbc-ink-3); }
.item .rbc-spin { color: var(--rbc-accent-text); }
</style>
