<script setup lang="ts">
import { useId } from "vue"
import { useField } from "vee-validate"
import FieldLabel from "./FieldLabel.vue"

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
  items: Array,
})

const fieldId = useId()
const { value, errorMessage, handleChange } =
  useField(() => props.name)
</script>

<template>
<div class="rbc-form-field" :data-field="name">
  <label v-if="label" :for="fieldId" class="rbc-form-field__label"><FieldLabel :text="label" /></label>
  <v-select
    :id="fieldId"
    v-bind="$attrs"
    :items="items"
    :model-value="value === '' ? null : value"
    @update:model-value="handleChange"
    :error-messages="errorMessage"
    variant="outlined"
    hide-details="auto"
    density="compact"
  />
</div>
</template>
