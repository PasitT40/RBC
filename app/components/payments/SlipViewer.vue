<script setup lang="ts">
import SlipPickButton from "./SlipPickButton.vue";
import { describeSlipReadError, type PaymentRow } from "~/utils/paymentForm";

/** การขายที่ยกเลิกแล้ว ดูและลบได้อย่างเดียว */
const props = defineProps<{ removeOnly?: boolean }>();
const emit = defineEmits<{ (e: "pick", row: PaymentRow, file: File): void; (e: "remove", row: PaymentRow): void }>();

/** SDK ลองซ้ำเองนานสองนาทีก่อนจะยอมแพ้ นานเกินไปสำหรับคนที่รอดูรูป */
const READ_TIMEOUT_MS = 25_000;
const { readPaymentSlip } = useOrdersFirestore();

const row = shallowRef<PaymentRow | null>(null);
const isOpen = ref(false);
const savedUrl = ref("");
const error = ref("");
let request = 0;

const release = () => {
  request += 1;
  if (savedUrl.value) URL.revokeObjectURL(savedUrl.value);
  savedUrl.value = "";
};

const loadSaved = async (path: string) => {
  release();
  error.value = "";
  const id = request;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const blob = await Promise.race([
      readPaymentSlip(path),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Slip read timed out")), READ_TIMEOUT_MS); }),
    ]);
    if (id === request) savedUrl.value = URL.createObjectURL(blob);
  } catch (cause) {
    console.error("เปิดสลิปไม่สำเร็จ", cause);
    if (id === request) error.value = describeSlipReadError(cause, navigator.onLine);
  } finally {
    clearTimeout(timer);
  }
};

const load = () => {
  if (row.value && !row.value.slipFile && row.value.savedSlip) void loadSaved(row.value.savedSlip);
};
const open = (target: PaymentRow) => {
  row.value = target;
  error.value = "";
  isOpen.value = true;
  load();
};
defineExpose({ open });

const url = computed(() => row.value?.slipUrl || savedUrl.value);

const close = () => { isOpen.value = false; };
const remove = () => {
  if (row.value) emit("remove", row.value);
  close();
};
const replace = (file: File) => {
  if (row.value) emit("pick", row.value, file);
  close();
};

onBeforeUnmount(release);
</script>

<template>
  <UiDialog :model-value="isOpen" title="สลิป" initial-focus="[data-close]" @close="close" @closed="release">
    <UiNotice v-if="error" tone="warn">
      {{ error }}
      <template #actions><UiButton size="sm" icon="mdi-refresh" @click="load">ลองอีกครั้ง</UiButton></template>
    </UiNotice>
    <div v-else class="view" :aria-busy="!url">
      <img v-if="url" :src="url" alt="รูปสลิปที่แนบ">
      <span v-else class="view__wait" role="status"><span class="rbc-spin" aria-hidden="true" />กำลังเปิดสลิป…</span>
    </div>
    <p class="rbc-hint">เก็บไว้เป็นหลักฐานของร้าน เปิดดูได้เฉพาะเจ้าของร้านที่เข้าสู่ระบบ ระบบไม่ตรวจสลิปปลอมและไม่อ่านยอดจากรูป</p>
    <template #footer>
      <UiButton class="rbc-grow" variant="ghost" icon="mdi-trash-can-outline" @click="remove">ลบสลิป</UiButton>
      <SlipPickButton v-if="!props.removeOnly" @pick="replace">เปลี่ยนรูป</SlipPickButton>
      <UiButton data-close variant="primary" @click="close">ปิด</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.view { display: grid; place-items: center; min-height: 160px; padding: 10px; border-radius: var(--rbc-r-md); background: var(--rbc-surface-3); }
.view img { display: block; max-width: 100%; max-height: 52vh; border-radius: var(--rbc-r-sm); }
.view__wait { display: flex; align-items: center; gap: 10px; color: var(--rbc-ink-2); }
</style>
