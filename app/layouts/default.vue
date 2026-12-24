<script setup lang="ts">
import { useThemeMode } from "~/composables/useThemeMode";

const { logout } = useAuthFirebase();
const { databaseId, isProduction, databaseLabel } = useDatabaseTag();
const { shownEmail, initial } = useShellUser();
const { isDark, toggle } = useThemeMode();
const route = useRoute();
const listUrl = useProductListUrl();

const DAILY_MENU = [
  { title: "ภาพรวม", icon: "mdi-view-dashboard-outline", to: "/" },
  { title: "สินค้า", icon: "mdi-camera-outline", to: "/products" },
  { title: "รายงาน", icon: "mdi-chart-bar", to: "/report" },
];
const SETUP_MENU = [
  { title: "หมวดหมู่และแบรนด์", short: "หมวดหมู่", icon: "mdi-tag-multiple-outline", to: "/categories" },
  { title: "บัญชีรับเงิน", short: "รับเงิน", icon: "mdi-bank-outline", to: "/accounts" },
  { title: "หน้าเว็บ", icon: "mdi-web", to: "/settings" },
];
const MENU_GROUPS = [
  { label: "งานประจำวัน", items: DAILY_MENU },
  { label: "ตั้งค่าร้าน", items: SETUP_MENU },
];

const path = computed(() => trimPath(route.path));
const isActive = (to: string) => (to === "/" ? path.value === "/" : path.value === to || path.value.startsWith(`${to}/`));

const isProductForm = computed(() => path.value === "/products/create" || path.value.startsWith("/products/edit"));
// หน้าที่มีแถบบันทึกติดขอบล่าง
const hasSaveBar = computed(() => isProductForm.value || path.value === "/settings");
const pageTitle = computed(() => {
  if (path.value === "/products/create") return "เพิ่มสินค้า";
  if (path.value.startsWith("/products/edit")) return "แก้ไขสินค้า";
  return [...DAILY_MENU, ...SETUP_MENU].find((item) => isActive(item.to))?.title ?? "";
});
const isSetupActive = computed(() => SETUP_MENU.some((item) => isActive(item.to)));

useHead({ title: computed(() => `${pageTitle.value || "ระบบหลังบ้าน"} · RB Camera`) });

const accountTarget = ref<HTMLElement | null>(null);
const accountMenu = ref<{ close: () => void } | null>(null);
const openAccount = (event: MouseEvent) => { accountTarget.value = event.currentTarget as HTMLElement; };

const switchTheme = () => {
  toggle();
  accountMenu.value?.close();
};
const signOut = () => {
  accountMenu.value?.close();
  void logout();
};
watch(() => route.fullPath, () => { accountTarget.value = null; });

// เลื่อนหน้าด้วยล้อเมาส์ขณะเคอร์เซอร์อยู่ในช่องราคา เบราว์เซอร์จะเปลี่ยนตัวเลขให้เองโดยไม่รู้ตัว
const keepNumberOnWheel = (event: WheelEvent) => {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && field.type === "number" && field === event.target) field.blur();
};
onMounted(() => document.addEventListener("wheel", keepNumberOnWheel, { passive: true }));
onBeforeUnmount(() => document.removeEventListener("wheel", keepNumberOnWheel));
</script>

<template>
  <div class="rbc-shell">
    <aside class="rbc-side">
      <div class="rbc-side__brand">
        <div class="rbc-side__logo"><img src="/img/logo.png" alt=""></div>
        <div>
          <div class="rbc-side__name">RB Camera</div>
          <div class="rbc-side__sub">ระบบหลังบ้าน</div>
        </div>
      </div>

      <nav aria-label="เมนูหลัก">
        <template v-for="group in MENU_GROUPS" :key="group.label">
          <div class="rbc-side__group">{{ group.label }}</div>
          <NuxtLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="rbc-side__link"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            :aria-label="item.title"
          >
            <v-icon :icon="item.icon" size="20" />
            <span class="rbc-long">{{ item.title }}</span>
            <span class="rbc-short">{{ "short" in item ? item.short : item.title }}</span>
          </NuxtLink>
        </template>
      </nav>

      <div class="rbc-side__foot">
        <div v-if="databaseId" :class="['rbc-envtag', isProduction && 'rbc-prod']" :title="`ฐานข้อมูล: ${databaseId}`">
          <b>{{ databaseLabel }}</b><span>{{ databaseId }}</span>
        </div>
        <button type="button" class="rbc-profile" aria-haspopup="menu" aria-label="บัญชีและธีม" @click="openAccount">
          <span class="rbc-avatar">{{ initial }}</span>
          <span class="rbc-profile__mail">{{ shownEmail }}</span>
          <v-icon class="rbc-profile__mail-icon" icon="mdi-chevron-up" size="18" />
        </button>
      </div>
    </aside>

    <div class="rbc-main">
      <header class="rbc-top">
        <UiButton
          v-if="isProductForm"
          class="rbc-top__back"
          variant="ghost"
          icon-only
          icon="mdi-arrow-left"
          :to="listUrl"
          aria-label="กลับไปหน้าสินค้า"
        />
        <div class="rbc-top__text">
          <h1 class="rbc-top__title">{{ pageTitle }}</h1>
          <div id="rbc-topbar-subtitle" class="rbc-top__sub" />
        </div>
        <div id="rbc-topbar-actions" class="rbc-top__actions" />
      </header>

      <main :class="['rbc-page', hasSaveBar && 'rbc-page--form', hasSaveBar && !isProductForm && 'rbc-page--nav']">
        <slot />
      </main>
    </div>

    <nav v-if="!isProductForm" class="rbc-bnav" aria-label="เมนูมือถือ">
      <NuxtLink v-for="item in DAILY_MENU.slice(0, 2)" :key="item.to" :to="item.to" :aria-current="isActive(item.to) ? 'page' : undefined">
        <span><v-icon :icon="item.icon" size="24" /></span>{{ item.title }}
      </NuxtLink>
      <NuxtLink to="/products/create" class="rbc-add" aria-label="เพิ่มสินค้า">
        <span><v-icon icon="mdi-plus" size="22" /></span>เพิ่ม
      </NuxtLink>
      <NuxtLink :to="DAILY_MENU[2]!.to" :aria-current="isActive('/report') ? 'page' : undefined">
        <span><v-icon :icon="DAILY_MENU[2]!.icon" size="24" /></span>{{ DAILY_MENU[2]!.title }}
      </NuxtLink>
      <button type="button" aria-haspopup="menu" :aria-current="isSetupActive ? 'page' : undefined" @click="openAccount">
        <span><v-icon icon="mdi-menu" size="24" /></span>เมนู
      </button>
    </nav>

    <UiMenu ref="accountMenu" :target="accountTarget" label="บัญชีและการตั้งค่า" location="top start" @close="accountTarget = null">
      <div class="rbc-menu__head">เข้าสู่ระบบด้วย<b>{{ shownEmail }}</b></div>
      <div class="rbc-menu__sep" />
      <div class="rbc-only-phone">
        <UiMenuItem v-for="item in SETUP_MENU" :key="item.to" :icon="item.icon" :label="item.title" :to="item.to" @click="accountMenu?.close()" />
        <div class="rbc-menu__sep" />
      </div>
      <UiMenuItem
        :icon="isDark ? 'mdi-white-balance-sunny' : 'mdi-weather-night'"
        :label="isDark ? 'ธีมสว่าง' : 'ธีมมืด'"
        @click="switchTheme"
      />
      <UiMenuItem icon="mdi-logout" label="ออกจากระบบ" danger @click="signOut" />
      <div v-if="databaseId" class="rbc-menu__head rbc-only-phone">ฐานข้อมูล: {{ databaseLabel }} ({{ databaseId }})</div>
    </UiMenu>
  </div>
</template>
