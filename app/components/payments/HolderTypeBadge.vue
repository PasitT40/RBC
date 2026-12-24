<script setup lang="ts">
import type { AccountHolderType } from "~/composables/firestore/types";

defineProps<{ type: AccountHolderType }>();
</script>

<template>
  <span :class="['rbc-badge rbc-badge--plain', type === 'COMPANY' ? 'rbc-badge--hold' : 'rbc-badge--sold']">{{ type === "COMPANY" ? "บริษัท" : "ส่วนตัว" }}</span>
</template>
