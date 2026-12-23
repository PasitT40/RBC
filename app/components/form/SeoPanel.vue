<script setup lang="ts">
import VeeTextArea from "./VeeTextArea.vue";
import VeeTextField from "./VeeTextField.vue";

defineProps<{ subtitle: string }>();

const open = defineModel<boolean>("open", { default: false });
</script>

<template>
  <v-expansion-panels
    class="rbc-seo-panel"
    :model-value="open ? 'seo' : undefined"
    @update:model-value="open = $event === 'seo'"
  >
    <v-expansion-panel value="seo" elevation="0" rounded="lg">
      <v-expansion-panel-title>
        <div>
          <div class="rbc-seo-panel__title">ตั้งค่า SEO (ไม่บังคับ)</div>
          <div class="rbc-seo-panel__subtitle">{{ subtitle }}</div>
        </div>
      </v-expansion-panel-title>
      <!-- ต้อง eager เสมอ: ช่องที่ไม่ถูก mount จะไม่มีค่าเดิม และการบันทึกจะเขียนทับ SEO ที่เก็บไว้ด้วยค่าว่าง -->
      <v-expansion-panel-text eager>
        <div class="rbc-seo-panel__fields">
          <VeeTextField name="seo_title" label="ชื่อสำหรับ SEO" />
          <VeeTextArea name="seo_description" label="คำอธิบายสำหรับ SEO" rows="3" auto-grow />
          <VeeTextField name="seo_image" label="ลิงก์รูปสำหรับ SEO" hint="เว้นว่างได้ ระบบจะใช้รูปปก" persistent-hint />
        </div>
      </v-expansion-panel-text>
    </v-expansion-panel>
  </v-expansion-panels>
</template>

<style scoped>
.rbc-seo-panel :deep(.v-expansion-panel) {
  border: 1px solid var(--rbc-border);
  background: var(--rbc-surface);
  color: var(--rbc-text-strong);
}

.rbc-seo-panel__title {
  font-size: 14px;
  font-weight: 700;
}

.rbc-seo-panel__subtitle {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--rbc-text-muted);
}

.rbc-seo-panel__fields {
  display: grid;
  gap: 16px;
  padding-top: 8px;
}
</style>
