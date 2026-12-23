<script setup lang="ts">
/** รูปหมวดหมู่ (เหลี่ยม) หรือโลโก้แบรนด์ (กลม) ไม่มีรูปหรือโหลดไม่ได้ให้แสดงตัวอักษรแรกแทน */
const props = defineProps<{ src?: string | null; name?: string; round?: boolean; icon?: string; size?: number }>();
const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>

<template>
  <span :class="['thumb', round && 'thumb--round']" :style="{ width: `${size ?? 40}px`, height: `${size ?? 40}px` }" aria-hidden="true">
    <img v-if="src && !failed" :src="src" alt="" loading="lazy" decoding="async" @error="failed = true">
    <v-icon v-else-if="icon" :icon="icon" size="20" />
    <template v-else>{{ (name ?? "").trim().charAt(0) || "?" }}</template>
  </span>
</template>

<style scoped>
.thumb { display: grid; place-items: center; flex: none; overflow: hidden; border-radius: var(--rbc-r-sm); background: var(--rbc-surface-3); color: var(--rbc-ink-2); font-size: 13px; font-weight: 600; }
.thumb--round { border-radius: 50%; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.thumb--round img { object-fit: contain; background: #fff; }
</style>
