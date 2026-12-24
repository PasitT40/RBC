<script setup lang="ts">
/** รูปที่บันทึกแล้วไม่โหลดล่วงหน้า แสดงเป็นไอคอนจนกว่าจะแตะเพื่อเปิดดู */
defineProps<{ url?: string; label?: string; faded?: boolean }>();
const emit = defineEmits<{ (e: "view"): void }>();
</script>

<template>
  <component :is="label ? 'button' : 'span'" :type="label ? 'button' : undefined" :class="['slip-thumb', faded && 'slip-thumb--faded']" :aria-label="label" @click="label && emit('view')">
    <img v-if="url" :src="url" alt="">
    <v-icon v-else icon="mdi-receipt" size="22" />
  </component>
</template>

<style scoped>
.slip-thumb { flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; overflow: hidden; border: 1px solid var(--rbc-line-strong); border-radius: var(--rbc-r-sm); background: var(--rbc-photo-bg); color: var(--rbc-ink-2); }
.slip-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.slip-thumb--faded { opacity: .4; }
</style>
