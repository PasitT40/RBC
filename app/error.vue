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
  return "หน้านี้ทำงานไม่สำเร็จ กรุณาโหลดหน้านี้ใหม่อีกครั้ง หากยังไม่หาย ให้กลับหน้าหลักแล้วลองใหม่";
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
      <h1 class="error-page__title">{{ title }}</h1>
      <p class="error-page__message">{{ message }}</p>
      <div class="error-page__actions">
        <!-- โหลดทั้งหน้าใหม่ ไม่ใช้ NuxtLink เพื่อเริ่มแอปจากสถานะสะอาด -->
        <a v-if="!isAccessCheckFailed" href="/" class="error-page__button" :class="{ 'error-page__button--primary': isNotFound }">
          กลับหน้าหลัก
        </a>
        <button v-if="!isNotFound" type="button" class="error-page__button error-page__button--primary" @click="reload">
          โหลดหน้านี้ใหม่
        </button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.error-page {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 24px;
  background: var(--rbc-bg);
}

.error-page__card {
  width: 100%;
  max-width: 480px;
  padding: 32px 24px;
  text-align: center;
  background: var(--rbc-surface);
  border: 1px solid var(--rbc-border);
  border-radius: 20px;
}

.error-page__title {
  font-size: 20px;
  font-weight: 700;
  color: var(--rbc-text-strong);
}

.error-page__message {
  margin-top: 8px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--rbc-text-secondary);
}

.error-page__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: center;
  margin-top: 24px;
}

.error-page__button {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 20px;
  font-size: 14px;
  font-weight: 600;
  color: var(--rbc-text-strong);
  text-decoration: none;
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--rbc-border);
  border-radius: 12px;
}

.error-page__button--primary {
  color: #ffffff;
  background: #c2410c;
  border-color: #c2410c;
}

.error-page__button:focus-visible {
  outline: 3px solid var(--rbc-accent-border-strong);
  outline-offset: 2px;
}
</style>
