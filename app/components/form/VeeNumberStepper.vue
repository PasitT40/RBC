<script setup lang="ts">
import { computed, useId } from "vue";
import { useField } from "vee-validate";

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
  <div class="vee-number-stepper">
    <label v-if="props.label" :for="fieldId" class="rbc-section-label mb-2 d-block">{{ props.label }}</label>
    <div class="vee-number-stepper__controls">
      <v-btn
        icon="mdi-minus"
        :aria-label="`ลด${props.label}`"
        variant="tonal"
        color="primary"
        size="36"
        :disabled="decrementDisabled"
        @click="decrement"
      />
      <v-text-field
        :id="fieldId"
        :aria-describedby="`${fieldId}-hint`"
        v-bind="$attrs"
        :model-value="displayValue"
        readonly
        hide-details
        variant="outlined"
        density="comfortable"
        class="vee-number-stepper__display"
      />
      <v-btn
        icon="mdi-plus"
        :aria-label="`เพิ่ม${props.label}`"
        variant="tonal"
        color="primary"
        size="36"
        :disabled="incrementDisabled"
        @click="increment"
      />
    </div>
    <div :id="`${fieldId}-hint`" class="tw:text-xs tw:text-slate-500 tw:mt-2">
      {{ props.hint || `ปรับได้ตั้งแต่ ${props.min.toFixed(1)} ถึง ${props.max.toFixed(1)} ทีละ ${props.step.toFixed(1)}` }}
    </div>
    <div v-if="errorMessage" class="text-caption text-error mt-1">{{ errorMessage }}</div>
  </div>
</template>

<style scoped>
.vee-number-stepper__controls {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 8px;
  align-items: center;
}

.vee-number-stepper__display :deep(input) {
  text-align: center;
  font-size: 18px;
  font-weight: 700;
}
</style>
