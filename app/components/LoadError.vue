<script setup lang="ts">
withDefaults(defineProps<{ title: string; message?: string; loading?: boolean }>(), { message: "", loading: false });
const emit = defineEmits<{ (e: "retry"): void }>();
</script>

<template>
  <div class="rbc-load-error" role="alert">
    <v-icon size="32" color="error">mdi-cloud-alert-outline</v-icon>
    <div class="rbc-load-error__title">{{ title }}</div>
    <div v-if="message" class="rbc-load-error__message">{{ message }}</div>
    <v-btn variant="outlined" color="primary" rounded="lg" prepend-icon="mdi-refresh" :loading="loading" @click="emit('retry')">
      ลองใหม่
    </v-btn>
  </div>
</template>
