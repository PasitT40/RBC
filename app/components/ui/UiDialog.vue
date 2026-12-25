<script setup lang="ts">
import { useId } from "vue";

const props = withDefaults(defineProps<{
  modelValue: boolean;
  title: string;
  width?: number;
  /** เป็นฟอร์ม กด Enter ในช่องเท่ากับกดปุ่มบันทึก (ปุ่มนั้นต้องเป็น type="submit") */
  form?: boolean;
  /** กำลังบันทึกอยู่ ห้ามปิดกล่อง */
  busy?: boolean;
  role?: "dialog" | "alertdialog";
  /** ช่องหรือปุ่มที่ควรได้โฟกัสเมื่อเปิด */
  initialFocus?: string;
}>(), { width: 480, busy: false, role: "dialog", initialFocus: "" });

const emit = defineEmits<{ (e: "close" | "closed" | "submit"): void }>();

const id = useId();
const panel = ref<HTMLElement | null>(null);
const returnFocus = useReturnFocus(() => props.modelValue);

const close = () => {
  if (!props.busy) emit("close");
};

const onOpened = () => {
  const target = props.initialFocus ? panel.value?.querySelector<HTMLElement>(props.initialFocus) : null;
  (target ?? panel.value)?.focus();
};

const onClosed = () => {
  returnFocus();
  emit("closed");
};
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :max-width="width"
    persistent
    no-click-animation
    class="rbc-dialog-overlay"
    :role="role"
    aria-modal="true"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="role === 'alertdialog' ? `${id}-body` : undefined"
    @after-enter="onOpened"
    @after-leave="onClosed"
    @keydown.esc.stop="close"
  >
    <component :is="form ? 'form' : 'div'" ref="panel" class="rbc-dialog" tabindex="-1" novalidate @submit.prevent="emit('submit')">
      <div class="rbc-dialog__head">
        <h2 :id="`${id}-title`" class="rbc-dialog__title">{{ title }}</h2>
        <slot name="head" />
        <UiButton class="rbc-dialog__close" variant="ghost" size="sm" icon-only icon="mdi-close" aria-label="ปิด" :disabled="busy" @click="close" />
      </div>
      <div :id="`${id}-body`" class="rbc-dialog__body"><slot /></div>
      <div v-if="$slots.footer" class="rbc-dialog__foot"><slot name="footer" /></div>
    </component>
  </v-dialog>
</template>
