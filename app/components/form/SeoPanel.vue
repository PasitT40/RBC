<script setup lang="ts">
import { useId } from "vue";
import VeeTextArea from "./VeeTextArea.vue";
import VeeTextField from "./VeeTextField.vue";

withDefaults(defineProps<{ subtitle: string; imageHint?: string }>(), { imageHint: "เว้นว่างได้ ระบบจะใช้รูปปก" });

const open = defineModel<boolean>("open", { default: false });
const id = useId();
</script>

<template>
  <div class="seo">
    <button type="button" class="seo__toggle" :aria-expanded="open" :aria-controls="id" @click="open = !open">
      <span class="seo__title">ตั้งค่า SEO</span>
      <span class="seo__sub">{{ subtitle }}</span>
      <v-icon :class="['seo__icon', open && 'seo__icon--open']" icon="mdi-chevron-down" size="20" />
    </button>
    <!-- ใช้ v-show เท่านั้น: ช่องที่ไม่ถูก mount จะไม่มีค่าเดิม และการบันทึกจะเขียนทับ SEO ที่เก็บไว้ด้วยค่าว่าง -->
    <div v-show="open" :id="id" class="seo__fields rbc-stack">
      <VeeTextField name="seo_title" label="ชื่อสำหรับ SEO" />
      <VeeTextArea name="seo_description" label="คำอธิบายสำหรับ SEO" rows="3" auto-grow />
      <VeeTextField name="seo_image" label="ลิงก์รูปสำหรับ SEO" :hint="imageHint" persistent-hint />
    </div>
  </div>
</template>

<style scoped>
.seo { border-top: 1px solid var(--rbc-line); }
.seo__toggle { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 14px 20px; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
.seo__toggle:focus-visible { outline-offset: -3px; }
.seo__title { flex: none; font-size: 15px; font-weight: 600; }
.seo__sub { font-size: 13px; color: var(--rbc-ink-3); line-height: 1.5; }
.seo__icon { margin-left: auto; flex: none; transition: transform .15s; }
.seo__icon--open { transform: rotate(180deg); }
.seo__fields { padding: 4px 20px 20px; }
@media (max-width: 720px) {
  .seo__toggle { flex-wrap: wrap; padding: 12px 14px; }
  .seo__sub { order: 3; flex: 0 0 100%; }
  .seo__fields { padding: 4px 14px 16px; }
}
</style>
