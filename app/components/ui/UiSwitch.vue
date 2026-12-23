<script setup lang="ts">
defineProps<{ modelValue: boolean; onText?: string; offText?: string; prefix?: string; disabled?: boolean; label?: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: boolean): void }>();
</script>

<template>
  <button
    type="button"
    class="rbc-sw"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    @click="emit('update:modelValue', !modelValue)"
  >
    <i aria-hidden="true" />
    <span v-if="onText || offText || $slots.default"><slot>{{ prefix }}{{ modelValue ? onText : offText }}</slot></span>
  </button>
</template>
