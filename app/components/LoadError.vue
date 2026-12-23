<script setup lang="ts">
withDefaults(defineProps<{ title: string; message?: string; loading?: boolean }>(), { message: "", loading: false });
const emit = defineEmits<{ (e: "retry"): void }>();
</script>

<template>
  <div class="rbc-empty" role="alert">
    <span class="rbc-badge rbc-badge--danger rbc-badge--plain">โหลดไม่สำเร็จ</span>
    <h3>{{ title }}</h3>
    <p v-if="message">{{ message }}</p>
    <div class="rbc-quick">
      <slot name="actions" />
      <UiButton icon="mdi-refresh" :loading="loading" @click="emit('retry')">ลองใหม่</UiButton>
    </div>
  </div>
</template>
