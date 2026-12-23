<script setup lang="ts">
import { PRODUCT_STATUS_META, type ProductDisplayStatus } from "~/utils/productStatus";
defineProps<{ status: ProductDisplayStatus }>();
</script>

<template>
  <span :class="['rbc-badge', PRODUCT_STATUS_META[status].badgeClass]">{{ PRODUCT_STATUS_META[status].label }}</span>
</template>
