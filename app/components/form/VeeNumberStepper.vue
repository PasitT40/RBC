<script setup lang="ts">
import { computed, useId } from "vue";
import { useField } from "vee-validate";
import FieldLabel from "./FieldLabel.vue";

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{
  name?: string;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  /** คำอธิบายใต้ช่อง ถ้าไม่ใส่จะแสดงช่วงค่าที่ปรับได้ */
  hint?: string;
}>(), {
  name: undefined,
  min: 0,
  max: 5,
  step: 0.5,
  label: "",
  hint: "",
});

const modelValue = defineModel<number | null>({
  default: null,
});

const fieldId = useId();
const plainLabel = computed(() => props.label.replace(/\s*(\(.*\))?\s*\*?$/, ""));
const hasFieldName = computed(() => Boolean(props.name));
const field = props.name
  ? useField<number | null>(() => props.name as string)
  : null;

const clampValue = (value: number) => Math.min(props.max, Math.max(props.min, value));
const roundToStep = (value: number) => Math.round(value / props.step) * props.step;

const numericValue = computed<number>({
  get() {
    const rawValue = hasFieldName.value && field ? field.value.value : modelValue.value;
    const nextValue = typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : props.min;
    return clampValue(roundToStep(nextValue));
  },
  set(nextValue) {
    const normalized = clampValue(roundToStep(nextValue));
    if (hasFieldName.value && field) {
      field.handleChange(normalized);
      return;
    }
    modelValue.value = normalized;
  },
});

const displayValue = computed(() => numericValue.value.toFixed(1));
const decrementDisabled = computed(() => numericValue.value <= props.min);
const incrementDisabled = computed(() => numericValue.value >= props.max);
const errorMessage = computed(() => {
  if (!hasFieldName.value || !field) return undefined;
  return field.errorMessage.value;
});

const decrement = () => {
  numericValue.value = numericValue.value - props.step;
};

const increment = () => {
  numericValue.value = numericValue.value + props.step;
};
</script>

<template>
  <div class="rbc-form-field" :data-field="name">
    <label v-if="label" :for="fieldId" class="rbc-form-field__label"><FieldLabel :text="label" /></label>
    <div class="stepper">
      <UiButton icon-only icon="mdi-minus" :aria-label="`ลด${plainLabel}`" :disabled="decrementDisabled" @click="decrement" />
      <input
        :id="fieldId"
        v-bind="$attrs"
        class="rbc-input rbc-num"
        role="spinbutton"
        readonly
        :value="displayValue"
        :aria-valuenow="numericValue"
        :aria-valuemin="min"
        :aria-valuemax="max"
        :aria-describedby="`${fieldId}-hint`"
        @keydown.up.prevent="increment"
        @keydown.down.prevent="decrement"
      >
      <UiButton icon-only icon="mdi-plus" :aria-label="`เพิ่ม${plainLabel}`" :disabled="incrementDisabled" @click="increment" />
    </div>
    <div v-if="errorMessage" class="rbc-errmsg" role="alert"><v-icon icon="mdi-alert-circle-outline" size="16" /><span>{{ errorMessage }}</span></div>
    <div :id="`${fieldId}-hint`" class="rbc-hint"><slot name="hint" :value="numericValue">{{ hint || `ปรับได้ตั้งแต่ ${min.toFixed(1)} ถึง ${max.toFixed(1)} ทีละ ${step.toFixed(1)}` }}</slot></div>
  </div>
</template>

<style scoped>
.stepper { display: grid; grid-template-columns: var(--rbc-ctl) minmax(0, 1fr) var(--rbc-ctl); gap: 6px; }
.stepper .rbc-input { text-align: center; font-weight: 600; font-size: 16px; }
</style>
