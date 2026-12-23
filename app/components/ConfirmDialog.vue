<script setup lang="ts">
import { useId } from "vue";

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    text?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    icon?: string;
    confirmIcon?: string;
    tone?: "danger" | "primary";
    loading?: boolean;
  }>(),
  {
    text: "",
    confirmLabel: "ยืนยัน",
    cancelLabel: "ยกเลิก",
    icon: "mdi-alert-circle-outline",
    confirmIcon: undefined,
    tone: "danger",
    loading: false,
  },
);

const emit = defineEmits<{
  (e: "confirm"): void;
  (e: "cancel"): void;
}>();

const id = useId();
const cancelButton = ref<{ $el: HTMLElement } | null>(null);

const cancel = () => {
  if (!props.loading) emit("cancel");
};

// โฟกัสที่ปุ่มยกเลิกก่อน กด Enter พลาดจะได้ไม่ลบข้อมูล
const focusCancel = () => cancelButton.value?.$el.focus();
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="400"
    persistent
    role="alertdialog"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="`${id}-text`"
    @after-enter="focusCancel"
    @keydown.esc.stop="cancel"
  >
    <div class="rbc-danger-dialog">
      <div class="rbc-danger-dialog__icon-wrap" :class="{ 'rbc-danger-dialog__icon-wrap--primary': tone === 'primary' }">
        <v-icon size="28">{{ icon }}</v-icon>
      </div>
      <div :id="`${id}-title`" class="rbc-danger-dialog__title">{{ title }}</div>
      <div :id="`${id}-text`" class="rbc-danger-dialog__text">
        <slot>{{ text }}</slot>
      </div>
      <div class="rbc-danger-dialog__actions">
        <v-btn ref="cancelButton" variant="outlined" color="neutral" rounded="lg" :disabled="loading" @click="cancel">
          {{ cancelLabel }}
        </v-btn>
        <v-btn
          :color="tone === 'danger' ? '#dc2626' : undefined"
          :class="{ 'rbc-btn-primary': tone === 'primary' }"
          variant="flat"
          rounded="lg"
          :loading="loading"
          @click="emit('confirm')"
        >
          <v-icon v-if="confirmIcon" start size="16">{{ confirmIcon }}</v-icon>
          {{ confirmLabel }}
        </v-btn>
      </div>
    </div>
  </v-dialog>
</template>
