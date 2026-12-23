<script setup lang="ts">
export type ReadinessItem = { key: string; label: string; done: boolean };

const props = defineProps<{ items: ReadinessItem[] }>();
const emit = defineEmits<{ (e: "go", key: string): void }>();

const { isPhone } = useViewport();
const isOpen = ref(false);
const doneCount = computed(() => props.items.filter((item) => item.done).length);
const isComplete = computed(() => doneCount.value === props.items.length);
const showList = computed(() => !isPhone.value || isOpen.value);
</script>

<template>
  <section class="rbc-card ready" aria-label="พร้อมขึ้นหน้าเว็บ">
    <button v-if="isPhone" type="button" class="ready__toggle" :aria-expanded="isOpen" @click="isOpen = !isOpen">
      <span :class="['rbc-badge rbc-badge--plain rbc-num', isComplete ? 'rbc-badge--ok' : 'rbc-badge--warn']">{{ doneCount }} จาก {{ items.length }}</span>
      พร้อมขึ้นหน้าเว็บ
      <span class="ready__more">{{ isOpen ? "ซ่อนรายการ" : "ดูรายการ" }}<v-icon :icon="isOpen ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="18" /></span>
    </button>
    <h2 v-else class="rbc-sect-title ready__title">พร้อมขึ้นหน้าเว็บ <span class="rbc-num">{{ doneCount }} จาก {{ items.length }}</span></h2>

    <template v-if="showList">
      <div class="ready__meter" role="img" :aria-label="`กรอกแล้ว ${doneCount} จาก ${items.length} รายการ`"><i :style="{ width: `${(doneCount / items.length) * 100}%` }" /></div>
      <ul class="ready__list">
        <li v-for="item in items" :key="item.key">
          <button type="button" :class="item.done ? 'ready__item--done' : 'ready__item--todo'" @click="emit('go', item.key)">
            <span class="ready__dot"><v-icon v-if="item.done" icon="mdi-check-bold" size="12" /></span>
            {{ item.label }}<span class="rbc-sr">{{ item.done ? "กรอกแล้ว" : "ยังไม่ครบ" }}</span>
            <v-icon v-if="!item.done" class="ready__go" icon="mdi-chevron-right" size="18" />
          </button>
        </li>
      </ul>
      <p class="rbc-hint ready__note">{{ isComplete ? "ข้อมูลครบ เปิดแสดงบนหน้าเว็บได้" : "กดรายการที่ยังไม่ครบเพื่อไปยังช่องนั้น บันทึกแบบซ่อนไว้ก่อนได้แม้ยังไม่ครบ" }}</p>
    </template>
  </section>
</template>

<style scoped>
.ready { padding: 20px; }
.ready__title { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.ready__title span { font-size: 13.5px; font-weight: 500; color: var(--rbc-ink-3); }
.ready__toggle { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 0; border: 0; background: none; color: inherit; font-weight: 600; text-align: left; cursor: pointer; }
.ready__more { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; font-size: 13px; font-weight: 500; color: var(--rbc-ink-3); }
.ready__meter { height: 6px; margin: 8px 0 10px; border-radius: 3px; background: var(--rbc-surface-3); overflow: hidden; }
.ready__meter i { display: block; height: 100%; border-radius: 3px; background: var(--rbc-ok-dot); transition: width .2s; }
.ready__list { display: grid; gap: 2px; margin: 0 -8px; padding: 0; list-style: none; }
.ready__list button { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 36px; padding: 4px 8px; border: 0; background: none; border-radius: var(--rbc-r-sm); color: var(--rbc-ink); font-size: 13.5px; text-align: left; cursor: pointer; }
.ready__list button:hover { background: var(--rbc-surface-3); }
.ready__list .ready__item--done { color: var(--rbc-ink-2); }
.ready__list .ready__item--todo { font-weight: 600; }
.ready__dot { width: 18px; height: 18px; flex: none; display: grid; place-items: center; border-radius: 50%; border: 1.5px solid var(--rbc-field-line); }
.ready__item--done .ready__dot { background: var(--rbc-ok-dot); border-color: var(--rbc-ok-dot); color: var(--rbc-surface); }
.ready__go { margin-left: auto; color: var(--rbc-ink-3); }
.ready__note { margin-top: 8px; }
@media (max-width: 720px) {
  .ready { padding: 6px 14px; }
  .ready__list button { min-height: 44px; font-size: 15px; }
  .ready__note { margin-bottom: 8px; }
}
</style>
