import type { ProductDisplayStatus } from "~/utils/productStatus";

const STATUS_KEYS = ["ACTIVE", "RESERVED", "SOLD", "DELETED"] as const;
export const SORT_KEYS = ["updated", "price", "age", "name", "sold"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type ProductView = "table" | "cards";
export type ProductFilterValues = {
  status: ProductDisplayStatus | "ALL";
  category: string;
  brand: string;
  age: "" | "60" | "90";
  show: "" | "1" | "0";
  sort: SortKey;
  ascending: boolean;
  view: ProductView;
  group: boolean;
};

const PREFERENCE_KEY = "rbc-products-view";
const readPreference = (): { view?: ProductView; group?: boolean } => {
  try {
    return JSON.parse(localStorage.getItem(PREFERENCE_KEY) || "{}") ?? {};
  } catch {
    return {};
  }
};

/** ชื่อเรียงจากต้นตัวอักษรก่อน ส่วนอย่างอื่นเรียงจากมากหรือใหม่สุดก่อน */
const defaultAscending = (key: SortKey) => key === "name";

/** ตัวกรองทั้งหมดอยู่ใน URL เพื่อให้ลิงก์จากหน้าภาพรวมและปุ่มย้อนกลับพากลับมาที่เดิม */
export function useProductFilters() {
  const route = useRoute();
  const router = useRouter();
  const isReady = ref(false);
  const preference = ref<{ view?: ProductView; group?: boolean }>({});
  const search = ref("");

  const pick = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
    const value = String(route.query[name] ?? "") as T;
    return allowed.includes(value) ? value : fallback;
  };

  // HTML ที่ generate ไว้ไม่รู้ query จึงใช้ค่าเริ่มต้นจนกว่าจะ mount
  const values = computed<ProductFilterValues>(() => {
    if (!isReady.value) {
      return { status: "ALL", category: "", brand: "", age: "", show: "", sort: "updated", ascending: false, view: "table", group: false };
    }
    const [sortName = "", direction] = String(route.query.sort ?? "").split("-");
    const sort = (SORT_KEYS as readonly string[]).includes(sortName) ? (sortName as SortKey) : "updated";
    return {
      status: pick("status", STATUS_KEYS as readonly (ProductDisplayStatus | "ALL")[], "ALL"),
      category: String(route.query.category ?? ""),
      brand: String(route.query.brand ?? ""),
      age: pick("age", ["60", "90"] as const, "" as "60"),
      show: pick("show", ["1", "0"] as const, "" as "1"),
      sort,
      ascending: direction ? direction === "asc" : defaultAscending(sort),
      view: pick("view", ["table", "cards"], preference.value.view === "cards" ? "cards" : "table"),
      group: route.query.group === undefined ? preference.value.group === true : route.query.group === "1",
    };
  });

  // คำค้นที่หน้านี้เขียนลง URL เอง ผู้ใช้อาจพิมพ์ต่อไปแล้วตอนที่ URL เปลี่ยนเสร็จ
  let writtenSearch: string | null = null;
  const replaceQuery = (patch: Record<string, string | undefined>) => {
    const query: Record<string, any> = { ...route.query, q: search.value.trim(), ...patch };
    writtenSearch = query.q ?? "";
    for (const key of Object.keys(query)) if (!query[key]) delete query[key];
    return router.replace({ query });
  };

  const set = (patch: Partial<ProductFilterValues>) => {
    const next = { ...values.value, ...patch };
    if ("sort" in patch && !("ascending" in patch)) next.ascending = defaultAscending(next.sort);
    if ("category" in patch) next.brand = "";
    if ("view" in patch || "group" in patch) {
      preference.value = { view: next.view, group: next.group };
      try {
        localStorage.setItem(PREFERENCE_KEY, JSON.stringify(preference.value));
      } catch {
        // เก็บค่าไม่ได้ก็ยังใช้ได้จาก URL
      }
    }
    const isDefaultDirection = next.ascending === defaultAscending(next.sort);
    const sort = `${next.sort}${isDefaultDirection ? "" : next.ascending ? "-asc" : "-desc"}`;
    void replaceQuery({
      status: next.status === "ALL" ? undefined : next.status,
      category: next.category,
      brand: next.brand,
      age: next.age,
      show: next.show,
      sort: sort === "updated" ? undefined : sort,
      ...("view" in patch ? { view: next.view } : {}),
      ...("group" in patch ? { group: next.group ? "1" : "0" } : {}),
    });
  };

  const hasActiveFilter = computed(() => {
    const { status, category, brand, age, show } = values.value;
    return status !== "ALL" || Boolean(category || brand || age || show || search.value.trim());
  });

  const clear = () => {
    search.value = "";
    void replaceQuery({ q: undefined, status: undefined, category: undefined, brand: undefined, age: undefined, show: undefined });
  };

  // พิมพ์แล้วกรองทันที แต่รอหยุดพิมพ์ก่อนค่อยเขียน URL
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(search, (text) => {
    clearTimeout(timer);
    if (!isReady.value) return;
    timer = setTimeout(() => { if (text.trim() !== String(route.query.q ?? "")) void replaceQuery({}); }, 300);
  });
  watch(() => route.query.q, (value) => {
    const q = String(value ?? "");
    const isOwnWrite = q === writtenSearch;
    writtenSearch = null;
    if (isReady.value && !isOwnWrite && q !== search.value.trim()) search.value = q;
  });
  // เขียน URL ระหว่างกำลังไปหน้าอื่น จะยกเลิกการเปลี่ยนหน้านั้น
  onBeforeRouteLeave(() => clearTimeout(timer));

  onMounted(() => {
    preference.value = readPreference();
    search.value = String(route.query.q ?? "");
    isReady.value = true;
  });
  onBeforeUnmount(() => clearTimeout(timer));

  return { values, search, set, clear, hasActiveFilter };
}
