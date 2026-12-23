<script setup lang="ts">
/** รูปสินค้าในกรอบช่องมองภาพ ใช้กับรูปสินค้าเท่านั้น */
const props = withDefaults(defineProps<{ src?: string | null; alt?: string; large?: boolean; emptyText?: string }>(), { src: "", alt: "", emptyText: "ไม่มีรูป" });

const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>

<template>
  <span :class="['rbc-vf', large && 'rbc-vf--lg', (!src || failed) && 'rbc-vf--none']">
    <img v-if="src && !failed" :src="src" :alt="alt" loading="lazy" decoding="async" @error="failed = true">
    <span v-else class="rbc-vf__empty"><v-icon icon="mdi-image-off-outline" :size="large ? 28 : 18" /><span>{{ emptyText }}</span></span>
  </span>
</template>
