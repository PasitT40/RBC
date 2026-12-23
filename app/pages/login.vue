<script setup lang="ts">
import ThemeToggle from "~/components/ThemeToggle.vue";
import { useAuthFirebase } from "~/composables/useAuthFirebase";

definePageMeta({ layout: "login" });
useHead({ title: "เข้าสู่ระบบ · RB Camera" });

const { loading, error, signInWithGoogle, checkRedirectResult } = useAuthFirebase();
const { databaseId, isProduction, databaseLabel } = useDatabaseTag();
const route = useRoute();

const DENIED_MESSAGE = "บัญชีนี้ไม่มีสิทธิ์เข้าใช้งานระบบหลังบ้าน";

const notice = computed<{ tone: "neutral" | "warn" | "danger"; title?: string; text: string } | null>(() => {
  if (error.value === DENIED_MESSAGE || (!error.value && route.query.denied === "1")) {
    return { tone: "danger", title: DENIED_MESSAGE, text: "ลองเข้าด้วยบัญชี Google ของเจ้าของร้าน" };
  }
  if (error.value === OWNER_CHECK_FAILED_MESSAGE) return { tone: "warn", text: error.value };
  if (error.value) {
    return { tone: "danger", title: "เข้าสู่ระบบด้วย Google ไม่สำเร็จ", text: "ตรวจสอบอินเทอร์เน็ต หรืออนุญาตหน้าต่างป๊อปอัป แล้วลองอีกครั้ง" };
  }
  if (route.query.signedout === "draft") return { tone: "neutral", text: "ออกจากระบบแล้ว ร่างสินค้าที่กรอกค้างไว้ในเครื่องนี้ถูกลบแล้ว" };
  if (route.query.signedout) return { tone: "neutral", text: "ออกจากระบบแล้ว" };
  return null;
});

// ข้อความดิบจาก Firebase ไม่ช่วยเจ้าของร้าน แต่ยังต้องหาสาเหตุย้อนหลังได้
watch(error, (message) => { if (message) console.error("เข้าสู่ระบบไม่สำเร็จ:", message); });

onMounted(() => { checkRedirectResult(); });
</script>

<template>
  <main class="login">
    <div class="login__art" aria-hidden="true">
      <div class="login__frame"><img src="/img/logo.png" alt=""><span class="login__focus" /></div>
      <div class="login__caption"><span>RB CAMERA</span><span>ราชบุรี</span></div>
    </div>
    <div class="login__form">
      <div class="login__theme"><ThemeToggle /></div>
      <div class="login__box">
        <div>
          <h1>เข้าสู่ระบบหลังบ้าน</h1>
          <p>สำหรับเจ้าของร้าน RB Camera ใช้จัดการสินค้า การขาย และหน้าเว็บ</p>
        </div>
        <UiNotice v-if="notice" :tone="notice.tone" :icon="notice.tone === 'neutral' ? 'mdi-check' : ''">
          <template v-if="notice.title"><b>{{ notice.title }}</b><br></template>{{ notice.text }}
        </UiNotice>
        <button type="button" class="rbc-btn login__google" :disabled="loading" @click="signInWithGoogle()">
          <template v-if="loading"><span class="rbc-spin" aria-hidden="true" />กำลังเข้าสู่ระบบ...</template>
          <template v-else><img src="/img/ext-google.png" alt="" width="20" height="20">เข้าสู่ระบบด้วย Google</template>
        </button>
        <div class="login__foot">
          เข้าได้เฉพาะบัญชีที่ร้านอนุญาตไว้<template v-if="databaseId"> · ฐานข้อมูล: <b :class="isProduction ? 'rbc-text-ok' : 'rbc-text-warn'">{{ databaseLabel }}</b></template>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.login { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); background: var(--rbc-bg); }
.login__art { position: relative; display: grid; place-items: center; padding: 48px; overflow: hidden; color: var(--rbc-side-ink); background: var(--rbc-side-bg); }
.login__frame { position: relative; display: grid; place-items: center; width: min(440px, 80%); aspect-ratio: 3 / 2; }
.login__frame::after {
  content: ""; position: absolute; inset: 0; opacity: .8; --c: var(--rbc-side-ink); --l: 34px; --t: 2px;
  background:
    linear-gradient(var(--c), var(--c)) left top / var(--l) var(--t), linear-gradient(var(--c), var(--c)) left top / var(--t) var(--l),
    linear-gradient(var(--c), var(--c)) right top / var(--l) var(--t), linear-gradient(var(--c), var(--c)) right top / var(--t) var(--l),
    linear-gradient(var(--c), var(--c)) left bottom / var(--l) var(--t), linear-gradient(var(--c), var(--c)) left bottom / var(--t) var(--l),
    linear-gradient(var(--c), var(--c)) right bottom / var(--l) var(--t), linear-gradient(var(--c), var(--c)) right bottom / var(--t) var(--l);
  background-repeat: no-repeat;
}
.login__frame img { width: 112px; height: 112px; object-fit: contain; padding: 14px; background: #fff; border-radius: var(--rbc-r-lg); }
.login__focus { position: absolute; top: 24%; right: 24%; width: 22px; height: 22px; border: 2px solid var(--rbc-side-accent); border-radius: 3px; }
.login__caption { position: absolute; inset: auto 48px 40px; display: flex; justify-content: space-between; font-size: 13px; color: var(--rbc-side-ink-2); }
.login__form { position: relative; display: grid; place-items: center; padding: 32px 24px; }
.login__box { display: grid; gap: 18px; width: 100%; max-width: 380px; }
.login__box h1 { font-size: 26px; font-weight: 600; line-height: 1.35; }
.login__box p { color: var(--rbc-ink-2); text-wrap: balance; }
.login__google { height: 52px; font-size: 16px; gap: 12px; }
.login__theme { position: absolute; top: 16px; right: 16px; }
.login__foot { padding-top: 14px; font-size: 12.5px; line-height: 1.6; color: var(--rbc-ink-3); border-top: 1px solid var(--rbc-line); }

@media (max-width: 860px) {
  .login { grid-template-columns: minmax(0, 1fr); grid-template-rows: 220px 1fr; }
  .login__art { padding: 24px; }
  .login__frame { width: 220px; }
  .login__frame img { width: 72px; height: 72px; padding: 9px; }
  .login__caption { display: none; }
  .login__form { place-items: start center; }
  .login__theme { top: -206px; }
  .login__theme :deep(.rbc-btn) { color: var(--rbc-side-ink); }
  .login__theme :deep(.rbc-btn:focus-visible) { outline-color: var(--rbc-side-ink); }
  .login__theme :deep(.rbc-btn:hover) { background: var(--rbc-side-active); }
}
</style>
