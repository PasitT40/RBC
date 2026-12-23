<script setup lang="ts">
defineProps<{ product: { name?: string; sku?: string; cover_image?: string } }>();
</script>

<template>
  <div class="rbc-pcard">
    <UiPhoto :src="product.cover_image" />
    <div class="rbc-truncate-box">
      <div class="rbc-pcard__name">{{ product.name || "ไม่มีชื่อ" }}</div>
      <div class="rbc-pcard__meta rbc-num">{{ product.sku }}<slot /></div>
    </div>
  </div>
</template>

<style scoped>
.rbc-truncate-box { min-width: 0; }
</style>
