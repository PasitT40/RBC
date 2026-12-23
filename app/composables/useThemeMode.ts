import { useTheme } from "vuetify";

export type ThemeMode = "light" | "dark";

// ต้องตรงกับสคริปต์กันจอขาววาบใน nuxt.config.ts
export const THEME_STORAGE_KEY = "rbc-theme";

const readStoredMode = (): ThemeMode => {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
};

const storeMode = (mode: ThemeMode) => {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // เบราว์เซอร์ปิด storage ไว้ ธีมยังใช้ได้จนกว่าจะรีเฟรชหน้า
  }
};

export function useThemeMode() {
  const theme = useTheme();
  const nuxtApp = useNuxtApp();
  const mode = useState<ThemeMode>("theme:mode", () => "light");
  const isDark = computed(() => mode.value === "dark");

  const apply = (nextMode: ThemeMode) => {
    mode.value = nextMode;
    theme.change(nextMode);
    const root = document.documentElement;
    root.setAttribute("data-theme", nextMode);
    root.style.colorScheme = nextMode;
  };

  const setMode = (nextMode: ThemeMode) => {
    apply(nextMode);
    storeMode(nextMode);
  };

  const toggle = () => setMode(isDark.value ? "light" : "dark");

  /**
   * เรียกครั้งเดียวจาก app.vue
   * HTML ที่ generate ไว้เป็นธีมสว่างเสมอ จึงต้องรอให้ hydrate ครบก่อนค่อยสลับธีมของ Vuetify
   * ไม่อย่างนั้น class ของ component ที่ยัง hydrate ไม่เสร็จจะค้างเป็นธีมสว่าง
   */
  const initThemeMode = () => {
    if (!import.meta.client) return;
    const applyStored = () => apply(readStoredMode());
    if (nuxtApp.isHydrating) nuxtApp.hooks.hookOnce("app:suspense:resolve", applyStored);
    else applyStored();
  };

  return { mode, isDark, setMode, toggle, initThemeMode };
}
