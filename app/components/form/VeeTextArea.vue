<script setup lang="ts">
import { useId } from "vue"
import { useField } from "vee-validate"

defineOptions({ inheritAttrs: false })

const props = defineProps({
  name: {
    type: String,
    required: true,
  },
  label: {
    type: String,
    default: "",
  },
})

const fieldId = useId()
const { value, errorMessage, handleChange } =
  useField(() => props.name)
</script>

<template>
<div class="rbc-form-field">
  <label v-if="label" :for="fieldId" class="rbc-form-field__label">{{ label }}</label>
  <v-textarea
    :id="fieldId"
    v-bind="$attrs"
    :model-value="value"
    @update:model-value="handleChange"
    :error-messages="errorMessage"
    variant="outlined"
    hide-details="auto"
    density="compact"
  />
</div>
</template>