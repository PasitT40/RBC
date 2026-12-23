<script setup lang="ts">
import type { NuxtError } from "#app";

// ใช้ HTML กับ token สีล้วน ๆ ไม่ใช้ component ของ Vuetify เพราะหน้านี้อาจแสดงก่อนแอปโหลดธีมเสร็จ
// ส่วน data-theme ถูกตั้งไว้แล้วโดยสคริปต์ใน <head>
const props = defineProps<{ error: NuxtError }>();

const statusCode = computed(() => Number(props.error?.statusCode ?? 500));
const isNotFound = computed(() => statusCode.value === 404);
const isAccessCheckFailed = computed(() => statusCode.value === 503);

const title = computed(() => {
  if (isNotFound.value) return "ไม่พบหน้านี้";
  if (isAccessCheckFailed.value) return "เชื่อมต่อระบบไม่ได้";
  return "เกิดข้อผิดพลาด";
});

const message = computed(() => {
  if (isNotFound.value) return "ลิงก์อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว";
  // แสดงเฉพาะข้อความไทยที่ระบบเขียนไว้ ข้อความดิบภาษาอังกฤษไม่ช่วยผู้ใช้
  const raw = props.error?.message ?? "";
  if (isAccessCheckFailed.value && /[\u0E00-\u0E7F]/.test(raw)) return raw;
  return "หน้านี้ทำงานไม่สำเร็จ กรุณาโหลดหน้านี้ใหม่อีกครั้ง หากยังไม่หาย ให้กลับหน้าภาพรวมแล้วลองใหม่";
});

// ไม่ใช้ useHead เพราะถ้า error เกิดตอนเปิดหน้าครั้งแรก Nuxt จะยังไม่อัปเดต <head> ให้
onMounted(() => {
  document.title = title.value;
});

const reload = () => window.location.reload();
</script>

<template>
  <main class="error-page">
    <section class="error-page__card" role="alert">
      <h1>{{ title }}</h1>
      <p>{{ message }}</p>
      <div class="error-page__actions">
        <!-- โหลดทั้งหน้าใหม่ ไม่ใช้ NuxtLink เพื่อเริ่มแอปจากสถานะสะอาด -->
        <a v-if="!isAccessCheckFailed" href="/" class="rbc-btn" :class="{ 'rbc-btn--primary': isNotFound }">กลับหน้าภาพรวม</a>
        <button v-if="!isNotFound" type="button" class="rbc-btn rbc-btn--primary" @click="reload">โหลดหน้านี้ใหม่</button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.error-page { display: grid; place-items: center; min-height: 100vh; padding: 24px; font-family: var(--rbc-font); color: var(--rbc-ink); background: var(--rbc-bg); }
.error-page__card { width: 100%; max-width: 480px; padding: 32px 24px; text-align: center; background: var(--rbc-surface); border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-lg); }
.error-page__card h1 { font-size: 22px; font-weight: 600; line-height: 1.35; }
.error-page__card p { margin-top: 8px; line-height: 1.7; color: var(--rbc-ink-2); }
.error-page__actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 24px; }
</style>
