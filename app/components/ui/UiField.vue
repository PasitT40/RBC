<script setup lang="ts">
import { useId } from "vue";
import FieldLabel from "~/components/form/FieldLabel.vue";

/** ป้ายอยู่เหนือช่อง ข้อความผิดพลาดหรือคำแนะนำอยู่ใต้ช่อง ผูก id ให้ช่องผ่าน slot */
defineProps<{ label: string; hint?: string; error?: string }>();
const id = useId();
</script>

<template>
  <div :class="['rbc-field', error && 'rbc-err']">
    <label :for="id"><FieldLabel :text="label" /></label>
    <slot :id="id" :described-by="error || hint || $slots.hint ? `${id}-note` : undefined" :invalid="Boolean(error)" />
    <div v-if="error" :id="`${id}-note`" class="rbc-errmsg" role="alert"><v-icon icon="mdi-alert-circle-outline" size="16" /><span>{{ error }}</span></div>
    <div v-else-if="hint || $slots.hint" :id="`${id}-note`" class="rbc-hint"><slot name="hint">{{ hint }}</slot></div>
  </div>
</template>
