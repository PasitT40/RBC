<template>
  <!-- แถบบันทึกติดขอบล่างของหน้าฟอร์ม ใส่ class is-dirty หรือ is-phone ในสถานะที่ต้องเห็นบนมือถือด้วย -->
  <div class="rbc-savebar">
    <div class="rbc-savebar__inner">
      <div class="rbc-savebar__status" role="status"><slot name="status" /></div>
      <slot />
    </div>
  </div>
</template>

<style>
.rbc-savebar { position: sticky; bottom: 0; z-index: 18; margin: 20px -28px 0; padding: 12px 28px; background: var(--rbc-surface); border-top: 1px solid var(--rbc-line); }
.rbc-savebar__inner { display: flex; align-items: center; gap: 10px; max-width: 1124px; }
.rbc-savebar__status { display: flex; align-items: center; gap: 6px; min-width: 0; margin-right: auto; font-size: 13px; color: var(--rbc-ink-3); }
.rbc-savebar__status .is-dirty { display: flex; align-items: center; gap: 6px; font-weight: 600; color: var(--rbc-warn-text); }
@media (max-width: 1100px) { .rbc-savebar { margin: 20px -20px 0; padding: 12px 20px; } }
@media (max-width: 720px) {
  .rbc-savebar { margin: 16px -16px 0; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); }
  .rbc-page--nav .rbc-savebar { bottom: calc(65px + env(safe-area-inset-bottom)); padding-bottom: 10px; }
  /* หน้าที่มีเมนูล่างอยู่แล้ว ซ่อนแถบนี้ไว้จนกว่าจะมีอะไรให้บันทึก */
  .rbc-page--nav .rbc-savebar:not(:has(.is-dirty)) { display: none; }
  .rbc-savebar__inner { flex-wrap: wrap; }
  .rbc-savebar__inner > .rbc-btn { flex: 1; }
  .rbc-savebar__status { flex: 0 0 100%; }
  .rbc-savebar__status:not(:has(.is-dirty, .is-phone)) { display: none; }
}
</style>
