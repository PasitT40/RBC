<script setup lang="ts">
/** ป้ายที่ลงท้ายด้วย * จะแสดงดอกจันเป็นสีแดง */
const props = defineProps<{ text: string }>();
const isRequired = computed(() => props.text.trimEnd().endsWith("*"));
const plain = computed(() => (isRequired.value ? props.text.trimEnd().slice(0, -1).trimEnd() : props.text));
</script>

<template>
  <span>{{ plain }}<template v-if="isRequired"><span class="rbc-req">*</span></template></span>
</template>
