<script setup lang="ts">
/** เมนูเดียวที่ย้ายไปเกาะปุ่มที่กด: เป็นกล่องลอยบน desktop และแผงจากขอบล่างบนมือถือ */
const props = defineProps<{ target: HTMLElement | null; label: string; location?: "bottom end" | "top start" | "bottom start" }>();
const emit = defineEmits<{ (e: "close"): void }>();

const { isPhone } = useViewport();
const panel = ref<HTMLElement | null>(null);
const isOpen = computed(() => Boolean(props.target));

// ระหว่างที่เมนูกำลังปิดยังต้องรู้ตำแหน่งเดิม ไม่อย่างนั้นจะกระโดดไปมุมจอ
const anchor = shallowRef<HTMLElement>();
watch(() => props.target, (target) => { if (target) anchor.value = target; }, { flush: "sync", immediate: true });

const FOCUSABLE = "button:not([disabled]), a[href], select, input";
// รายการที่มีเฉพาะบนมือถือยังอยู่ใน DOM แต่โฟกัสไม่ได้
const items = () => [...(panel.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((item) => item.getClientRects().length > 0);

const close = () => {
  // คืนโฟกัสก่อนปิด กล่องที่เปิดต่อจากเมนูจะได้รู้ว่าต้องคืนโฟกัสให้ปุ่มไหน
  props.target?.focus();
  emit("close");
};

const onUpdate = (open: boolean) => {
  if (!open && isOpen.value) close();
};

const onKeydown = (event: KeyboardEvent) => {
  if (event.key === "Escape") {
    event.stopPropagation();
    close();
    return;
  }
  // Tab วนอยู่ในเมนู ไม่หลุดไปหน้าด้านหลังทั้งที่เมนูยังเปิดอยู่
  const isSelect = (event.target as HTMLElement).tagName === "SELECT";
  if (isSelect && event.key !== "Tab") return;
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : event.key === "Tab" ? (event.shiftKey ? -1 : 1) : 0;
  if (!step) return;
  event.preventDefault();
  const all = items();
  const index = all.indexOf(document.activeElement as HTMLElement);
  all[(index + step + all.length) % all.length]?.focus();
};

const focusFirst = () => items()[0]?.focus();

defineExpose({ close });
</script>

<template>
  <v-bottom-sheet
    v-if="isPhone"
    :model-value="isOpen"
    class="rbc-sheet-overlay"
    :aria-label="label"
    @update:model-value="onUpdate"
    @after-enter="focusFirst"
  >
    <div ref="panel" class="rbc-sheet" @keydown="onKeydown"><div class="rbc-menu rbc-menu--popover"><slot :close="close" /></div></div>
  </v-bottom-sheet>
  <v-menu
    v-else
    :model-value="isOpen"
    :target="anchor"
    :location="location ?? 'bottom end'"
    :close-on-content-click="false"
    offset="4"
    @update:model-value="onUpdate"
    @after-enter="focusFirst"
  >
    <div ref="panel" class="rbc-menu rbc-menu--popover" role="group" :aria-label="label" @keydown="onKeydown"><slot :close="close" /></div>
  </v-menu>
</template>
