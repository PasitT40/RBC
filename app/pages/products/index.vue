<script setup lang="ts">
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import PostTextDialog from "~/components/products/PostTextDialog.vue";
import ProductCard from "~/components/products/ProductCard.vue";
import ProductRow from "~/components/products/ProductRow.vue";
import ReserveDialog from "~/components/products/ReserveDialog.vue";
import SaleDialog from "~/components/products/SaleDialog.vue";
import { normalizeProductSearchText } from "~/composables/firestore/products";
import type { ProductRecord } from "~/composables/firestore/types";
import type { ProductView, SortKey } from "~/composables/useProductFilters";
import { formatMoney } from "~/utils/format";
import { getDisplayStatus, getStockAgeDays, isInStock } from "~/utils/productState";
import { PRODUCT_STATUS_META, type ProductDisplayStatus } from "~/utils/productStatus";
import { toLocalDate } from "~/utils/salesPeriod";

const { getAllProducts, toggleShow, deleteProduct, restoreProduct } = useProductsFirestore();
const { getOrder, undoSale } = useOrdersFirestore();
const { releaseReservation } = useReservationsFirestore();
const toast = useAppToast();
const { isPhone, isCompact } = useViewport();
const { values: filters, search, set: setFilters, clear: clearFilters, hasActiveFilter } = useProductFilters();
const reservations = useReservationRecords();

// ----- โหลดข้อมูล -----
const products = ref<ProductRecord[]>([]);
const loading = ref(true);
const loadError = ref("");

const loadProducts = async () => {
  loading.value = true;
  loadError.value = "";
  try {
    products.value = await getAllProducts({ includeDeleted: true }) as ProductRecord[];
  } catch (error) {
    console.error("โหลดสินค้าไม่สำเร็จ", error);
    loadError.value = toast.resolveErrorMessage(error, "เชื่อมต่อฐานข้อมูลไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่ ข้อมูลสินค้ายังอยู่ครบ");
  } finally {
    loading.value = false;
  }
};

onMounted(() => {
  void loadProducts();
  void reservations.load();
});

const patchProduct = (id: string, patch: Partial<ProductRecord>) => {
  products.value = products.value.map((item) => (item.id === id ? { ...item, ...patch } : item));
};

// ----- กรอง เรียง จัดกลุ่ม -----
const searchWords = computed(() => normalizeProductSearchText(search.value).split(" ").filter(Boolean));
const searchable = computed(() => products.value.map((item) => ({
  item,
  text: normalizeProductSearchText([item.sku, item.name, item.slug, item.category_name, item.brand_name].filter(Boolean).join(" ")),
})));

/** ผ่านทุกตัวกรองยกเว้นสถานะ ใช้นับตัวเลขบนแท็บด้วย */
const matchedAnyStatus = computed(() => {
  const { category, brand, age, show } = filters.value;
  return searchable.value.filter(({ item, text }) => {
    if (category && item.category_id !== category) return false;
    if (brand && item.brand_id !== brand) return false;
    if (age && (getStockAgeDays(item) ?? -1) <= Number(age)) return false;
    if (show && (item.is_deleted || Boolean(item.show) !== (show === "1"))) return false;
    return searchWords.value.every((word) => text.includes(word));
  }).map(({ item }) => item);
});

const STATUS_TABS = ["ALL", "ACTIVE", "RESERVED", "SOLD", "DELETED"] as const;
const tabs = computed(() => {
  const counts = { ALL: matchedAnyStatus.value.length, ACTIVE: 0, RESERVED: 0, SOLD: 0, DELETED: 0 };
  for (const item of matchedAnyStatus.value) counts[getDisplayStatus(item)] += 1;
  return STATUS_TABS.map((key) => ({ key, label: key === "ALL" ? "ทั้งหมด" : PRODUCT_STATUS_META[key].label, count: counts[key] }));
});

const time = (value: unknown) => toLocalDate(value)?.getTime() ?? 0;
const updatedTime = (item: ProductRecord) => time(item.updated_at ?? item.created_at);
const COMPARE: Record<SortKey, (a: ProductRecord, b: ProductRecord) => number> = {
  updated: (a, b) => updatedTime(a) - updatedTime(b),
  price: (a, b) => Number(a.sell_price ?? 0) - Number(b.sell_price ?? 0),
  age: (a, b) => (getStockAgeDays(a) ?? -1) - (getStockAgeDays(b) ?? -1),
  name: (a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "th", { numeric: true }),
  sold: (a, b) => time(a.sold_at) - time(b.sold_at),
};

const sortedProducts = computed(() => {
  const { status, sort, ascending, group } = filters.value;
  const direction = ascending ? 1 : -1;
  const rank = (item: ProductRecord) => PRODUCT_STATUS_META[getDisplayStatus(item)].rank;
  return matchedAnyStatus.value
    .filter((item) => status === "ALL" || getDisplayStatus(item) === status)
    .sort((a, b) =>
      (group ? String(a.category_name ?? "").localeCompare(String(b.category_name ?? ""), "th") || String(a.category_id ?? "").localeCompare(String(b.category_id ?? "")) : 0)
      || (sort === "updated" ? rank(a) - rank(b) : 0)
      || direction * COMPARE[sort](a, b)
      || updatedTime(b) - updatedTime(a));
});

const SORT_LABELS: Record<string, string> = {
  "updated-desc": "อัปเดตล่าสุด",
  "price-desc": "ราคาสูงไปต่ำ",
  "price-asc": "ราคาต่ำไปสูง",
  "age-desc": "ค้างสต็อกนานสุด",
  "name-asc": "ชื่อ ก ถึง ฮ / A ถึง Z",
  "sold-desc": "วันที่ขายล่าสุด",
  "updated-asc": "อัปเดตเก่าสุด",
  "age-asc": "เข้าสต็อกล่าสุด",
  "name-desc": "ชื่อ ฮ ถึง ก / Z ถึง A",
  "sold-asc": "วันที่ขายเก่าสุด",
};
const sortValue = computed(() => `${filters.value.sort}-${filters.value.ascending ? "asc" : "desc"}`);
const setSort = (value: string) => {
  const [sort, direction] = value.split("-");
  setFilters({ sort: sort as SortKey, ascending: direction === "asc" });
};
const onHeaderSort = (key: SortKey) =>
  setFilters(filters.value.sort === key ? { ascending: !filters.value.ascending } : { sort: key });

const isSoldTab = computed(() => filters.value.status === "SOLD");
const columns = computed<{ key?: SortKey; label: string; class?: string; hidden?: boolean }[]>(() => [
  { label: "รูป", hidden: true },
  { key: "name", label: "สินค้า" },
  { key: "price", label: "ราคา (บาท)", class: "rbc-r" },
  { label: "สถานะ" },
  isSoldTab.value ? { key: "sold", label: "วันที่ขาย" } : { key: "age", label: "อายุสต็อก" },
  { label: "หน้าเว็บ" },
  { key: "updated", label: "อัปเดตล่าสุด", class: "c-updated" },
  { label: "จัดการ", hidden: true },
]);
const ariaSort = (key?: SortKey) => (key && key === filters.value.sort ? (filters.value.ascending ? "ascending" : "descending") : undefined);

// ----- ตัวเลือกหมวดหมู่และแบรนด์ มาจากสินค้าที่มีจริง -----
type Option = { value: string; label: string };
const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, "th", { numeric: true });

const categoryOptions = computed<Option[]>(() => {
  const names = new Map<string, string>();
  for (const item of products.value) if (item.category_id && !names.has(item.category_id)) names.set(item.category_id, item.category_name || item.category_id);
  return [...names].map(([value, label]) => ({ value, label })).sort(byLabel);
});

const brandOptions = computed<Option[]>(() => {
  const brands = new Map<string, { name: string; category: string }>();
  for (const item of products.value) {
    if (!item.brand_id || brands.has(item.brand_id) || (filters.value.category && item.category_id !== filters.value.category)) continue;
    brands.set(item.brand_id, { name: item.brand_name || item.brand_id, category: item.category_name || "" });
  }
  const nameCount = new Map<string, number>();
  for (const { name } of brands.values()) nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
  // แบรนด์ชื่อเดียวกันอาจเป็นคนละรายการ จึงต่อชื่อหมวดให้แยกออก
  return [...brands].map(([value, { name, category }]) => ({ value, label: nameCount.get(name)! > 1 && category ? `${name} (${category})` : name })).sort(byLabel);
});

const AGE_OPTIONS: Option[] = [{ value: "60", label: "ค้างเกิน 60 วัน" }, { value: "90", label: "ค้างเกิน 90 วัน" }];
const SHOW_OPTIONS: Option[] = [{ value: "1", label: "แสดงบนหน้าเว็บ" }, { value: "0", label: "ซ่อนจากหน้าเว็บ" }];

const selects = computed(() => [
  { key: "category" as const, label: "หมวดหมู่", all: "ทั้งหมด", options: categoryOptions.value },
  { key: "brand" as const, label: "แบรนด์", all: filters.value.category ? "ทุกแบรนด์ในหมวด" : "ทั้งหมด", options: brandOptions.value },
  { key: "age" as const, label: "อายุสต็อก", all: "ทั้งหมด", options: AGE_OPTIONS },
  { key: "show" as const, label: "หน้าเว็บ", all: "ทั้งหมด", options: SHOW_OPTIONS },
]);
/** ตัวกรองที่วางบนแถวได้พอดีกับความกว้างจอ ที่เหลือไปอยู่ในเมนู */
const inlineSelects = computed(() => (isPhone.value ? [] : selects.value.slice(0, isCompact.value ? 2 : 4)));
const menuSelects = computed(() => selects.value.slice(inlineSelects.value.length));
const onSelect = (key: "category" | "brand" | "age" | "show", event: Event) => setFilters({ [key]: (event.target as HTMLSelectElement).value });

const hiddenTags = computed(() => menuSelects.value.flatMap(({ key, options }) => {
  const current = options.find((option) => option.value === filters.value[key]);
  return current ? [{ key, label: current.label }] : [];
}));

const filterMenu = ref<HTMLElement | null>(null);
const filterMenuLabel = computed(() => {
  if (isPhone.value) {
    const count = hiddenTags.value.length;
    return count ? `ตัวกรอง (${count})` : "ตัวกรอง";
  }
  if (isCompact.value) return `ตัวกรองเพิ่มเติม${filters.value.group ? " · จัดกลุ่ม" : ""}${sortValue.value !== "updated-desc" ? " · เรียงใหม่" : ""}`;
  return `เรียง: ${SORT_LABELS[sortValue.value]}${filters.value.group ? " · จัดกลุ่ม" : ""}`;
});

// ----- แบ่งหน้า -----
const PAGE_SIZES = [10, 25, 50];
const page = ref(1);
const pageSize = ref(25);
const pageCount = computed(() => Math.max(1, Math.ceil(sortedProducts.value.length / pageSize.value)));
const listTop = ref<HTMLElement | null>(null);

// แก้ไขสินค้าเสร็จแล้วกลับมาที่ผลค้นหาและตัวกรองเดิม
const route = useRoute();
const listUrl = useProductListUrl();
watch(() => route.fullPath, (path) => { if (trimPath(route.path) === "/products") listUrl.value = path; }, { immediate: true });

// มือถือแถบสถานะเลื่อนได้ แท็บที่เลือกจากลิงก์ต้องมองเห็น
const tabRow = ref<HTMLElement | null>(null);
const showSelectedTab = async () => {
  await nextTick();
  tabRow.value?.querySelector(".rbc-tab[aria-pressed='true']")?.scrollIntoView({ inline: "center", block: "nearest" });
};
watch(() => [filters.value.status, loading.value], showSelectedTab);
onMounted(showSelectedTab);

watch([filters, searchWords, pageSize], () => { page.value = 1; });
watch(pageCount, (count) => { if (page.value > count) page.value = count; });

const firstIndex = computed(() => (isPhone.value ? 0 : (page.value - 1) * pageSize.value));
const lastIndex = computed(() => Math.min(sortedProducts.value.length, page.value * pageSize.value));
const goToPage = (next: number) => {
  page.value = next;
  listTop.value?.scrollIntoView({ block: "start" });
};

const view = computed<ProductView>(() => (isPhone.value ? "cards" : filters.value.view));
const groups = computed(() => {
  const rows = sortedProducts.value.slice(firstIndex.value, lastIndex.value);
  if (!filters.value.group) return [{ key: "", label: "", total: 0, rows }];
  const result: { key: string; label: string; total: number; rows: ProductRecord[] }[] = [];
  for (const item of rows) {
    const key = item.category_id || "none";
    let group = result.find((entry) => entry.key === key);
    if (!group) {
      const total = sortedProducts.value.filter((entry) => (entry.category_id || "none") === key).length;
      result.push(group = { key, label: item.category_name || "ไม่มีหมวดหมู่", total, rows: [] });
    }
    group.rows.push(item);
  }
  return result;
});

// ----- ทำรายการกับสินค้า -----
const saleDialog = ref<InstanceType<typeof SaleDialog> | null>(null);
const reserveDialog = ref<InstanceType<typeof ReserveDialog> | null>(null);
const postDialog = ref<InstanceType<typeof PostTextDialog> | null>(null);

const showUpdatingIds = ref(new Set<string>());
const onToggleShow = async (item: ProductRecord, nextValue: boolean) => {
  const previousValue = Boolean(item.show);
  if (previousValue === nextValue || showUpdatingIds.value.has(item.id)) return;
  showUpdatingIds.value.add(item.id);
  patchProduct(item.id, { show: nextValue });
  try {
    await toggleShow(item.id, nextValue);
    toast.success(nextValue ? "แสดงบนหน้าเว็บแล้ว" : "ซ่อนจากหน้าเว็บแล้ว");
  } catch (error) {
    // คืนค่าเดิม ไม่อย่างนั้นสวิตช์จะค้างในตำแหน่งที่ยังไม่ได้บันทึก
    patchProduct(item.id, { show: previousValue });
    console.error("อัปเดตการแสดงผลไม่สำเร็จ", error);
    toast.error(error, nextValue ? "แสดงบนหน้าเว็บไม่สำเร็จ" : "ซ่อนจากหน้าเว็บไม่สำเร็จ");
  } finally {
    showUpdatingIds.value.delete(item.id);
  }
};

const menuTarget = ref<HTMLElement | null>(null);
const menuProduct = ref<ProductRecord | null>(null);
const productMenu = ref<{ close: () => void } | null>(null);
const openMenu = (item: ProductRecord, target: HTMLElement) => {
  menuProduct.value = item;
  menuTarget.value = target;
};
const fromMenu = (run: (item: ProductRecord) => void) => {
  const item = menuProduct.value;
  productMenu.value?.close();
  if (item) run(item);
};
const menuReservation = computed(() => reservations.find(menuProduct.value));
const menuReservationText = computed(() => {
  const record = menuReservation.value;
  if (!record) return menuProduct.value?.reservation_id && reservations.status.value !== "ready" ? "ยังโหลดข้อมูลผู้จองไม่ได้" : "ยังไม่มีข้อมูลผู้จอง";
  return [record.customer_name || "ไม่ได้ใส่ชื่อ", record.deposit_amount ? `มัดจำ ${formatMoney(record.deposit_amount)} บาท` : ""].filter(Boolean).join(" · ");
});

type RowAction = "delete" | "undo" | "restore";
const confirmTarget = ref<{ action: RowAction; item: ProductRecord } | null>(null);
const confirmOpen = ref(false);
const confirmLoading = ref(false);
/** unknown = ยังโหลดไม่ได้ ต้องไม่ทำให้ยกเลิกการขายไม่ได้ */
type UndonePayments = "none" | "some" | "slips" | "unknown";
const undonePayments = ref<UndonePayments>("none");
const checkUndonePayments = async (item: ProductRecord) => {
  undonePayments.value = "none";
  if (!item.sold_ref) return;
  let found: UndonePayments = "unknown";
  try {
    const { payments = [] } = await getOrder(item.sold_ref);
    found = payments.some((payment) => payment.slip_path) ? "slips" : payments.length ? "some" : "none";
  } catch (error) {
    console.error("โหลดข้อมูลรับเงินของการขายนี้ไม่สำเร็จ", error);
  }
  if (confirmTarget.value?.item.id === item.id) undonePayments.value = found;
};
const askConfirm = (action: RowAction, item: ProductRecord) => {
  confirmTarget.value = { action, item };
  confirmOpen.value = true;
  if (action === "undo") void checkUndonePayments(item);
};

const undoneStatus = computed(() => confirmTarget.value?.item.last_status_before_sold ?? "ACTIVE");
const CONFIRM_COPY = {
  delete: { title: "ลบสินค้า?", confirmLabel: "ลบสินค้า", tone: "danger" },
  undo: { title: "ยกเลิกการขาย?", confirmLabel: "ยืนยันยกเลิกการขาย", tone: "danger" },
  restore: { title: "กู้คืนสินค้า?", confirmLabel: "กู้คืน", tone: "primary" },
} as const;

const runners: Record<RowAction, (item: ProductRecord) => Promise<void>> = {
  delete: async (item) => {
    await deleteProduct(item.id);
    patchProduct(item.id, { is_deleted: true, show: false, updated_at: new Date() });
    toast.success("ลบสินค้าแล้ว");
  },
  undo: async (item) => {
    if (!item.sold_ref) return;
    const status = item.last_status_before_sold ?? "ACTIVE";
    await undoSale(item.sold_ref);
    patchProduct(item.id, {
      status, sold_ref: null, sold_price: null, sold_at: null, sold_channel: null, last_status_before_sold: null, updated_at: new Date(),
    });
    toast.success("ยกเลิกการขายแล้ว");
  },
  restore: async (item) => {
    const result = await restoreProduct(item.id);
    patchProduct(item.id, { is_deleted: false, show: false, slug: result.slug, updated_at: new Date() });
    toast.success(result.slugChanged
      ? `กู้คืนสินค้าแล้ว แต่ลิงก์สินค้าเปลี่ยนเป็น ${result.slug} เพราะลิงก์เดิมมีสินค้าอื่นใช้อยู่`
      : "กู้คืนสินค้าแล้ว เปิดแสดงบนหน้าเว็บได้เมื่อพร้อม");
  },
};
const FAILED_TEXT: Record<RowAction, string> = { delete: "ลบสินค้าไม่สำเร็จ", undo: "ยกเลิกการขายไม่สำเร็จ", restore: "กู้คืนสินค้าไม่สำเร็จ" };

const runConfirmed = async () => {
  const target = confirmTarget.value;
  if (!target || confirmLoading.value) return;
  confirmLoading.value = true;
  try {
    await runners[target.action](target.item);
  } catch (error) {
    console.error(FAILED_TEXT[target.action], error);
    toast.error(error, FAILED_TEXT[target.action]);
  } finally {
    confirmLoading.value = false;
    confirmOpen.value = false;
  }
};

// ----- ข้อมูลผู้จองที่ค้างอยู่หลังขายหรือยกเลิกจอง -----
const leftovers = computed(() => (loading.value || loadError.value ? [] : reservations.findLeftovers(products.value)));
const leftoverConfirmOpen = ref(false);
const leftoverDeleting = ref(false);
const deleteLeftovers = async () => {
  leftoverDeleting.value = true;
  try {
    for (const record of leftovers.value) await releaseReservation(record.id);
    toast.success("ลบข้อมูลผู้จองแล้ว");
  } catch (error) {
    console.error("ลบข้อมูลผู้จองไม่สำเร็จ", error);
    toast.error(error, "ลบข้อมูลผู้จองไม่สำเร็จ");
  } finally {
    await reservations.load();
    leftoverDeleting.value = false;
    leftoverConfirmOpen.value = false;
  }
};
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle"><span v-if="!loading && !loadError">{{ formatMoney(products.length) }} รายการ</span></TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions">
      <UiButton class="rbc-hide-phone" variant="primary" icon="mdi-plus" to="/products/create">เพิ่มสินค้า</UiButton>
    </TopbarTeleport>

    <div class="toolbar">
      <div ref="tabRow" class="rbc-tabs" role="group" aria-label="กรองตามสถานะ">
        <button v-for="tab in tabs" :key="tab.key" type="button" class="rbc-tab" :aria-pressed="filters.status === tab.key" @click="setFilters({ status: tab.key as ProductDisplayStatus | 'ALL' })">
          {{ tab.label }}<span v-if="!loading && !loadError" class="rbc-n">{{ formatMoney(tab.count) }}</span>
        </button>
      </div>
      <div class="rbc-seg view-switch" role="group" aria-label="รูปแบบการแสดงผล">
        <button type="button" :aria-pressed="filters.view === 'table'" @click="setFilters({ view: 'table' })"><v-icon icon="mdi-table" size="16" />ตาราง</button>
        <button type="button" :aria-pressed="filters.view === 'cards'" @click="setFilters({ view: 'cards' })"><v-icon icon="mdi-view-grid-outline" size="16" />การ์ดรูป</button>
      </div>
    </div>

    <div class="filters">
      <div class="rbc-inwrap">
        <v-icon icon="mdi-magnify" size="20" />
        <input v-model="search" class="rbc-input product-search" type="search" placeholder="ค้นหาชื่อ SKU หมวดหมู่ แบรนด์" aria-label="ค้นหาสินค้า">
      </div>
      <select
        v-for="select in inlineSelects"
        :key="select.key"
        :class="['rbc-select', filters[select.key] && 'is-on']"
        :aria-label="select.label"
        :value="filters[select.key]"
        @change="onSelect(select.key, $event)"
      >
        <option value="">{{ select.label }}: {{ select.all }}</option>
        <option v-for="option in select.options" :key="option.value" :value="option.value">{{ select.label }}: {{ option.label }}</option>
      </select>
      <UiButton icon="mdi-tune-variant" aria-haspopup="menu" @click="filterMenu = $event.currentTarget as HTMLElement">{{ filterMenuLabel }}</UiButton>
    </div>

    <div v-if="hasActiveFilter && !loading && !loadError" class="summary" role="status">
      <span>แสดง <b class="rbc-num">{{ formatMoney(sortedProducts.length) }}</b> จาก {{ formatMoney(products.length) }} รายการ</span>
      <span v-for="tag in hiddenTags" :key="tag.key" class="summary__tag">
        {{ tag.label }}<button type="button" :aria-label="`เอาตัวกรอง ${tag.label} ออก`" @click="setFilters({ [tag.key]: '' })"><v-icon icon="mdi-close" size="14" /></button>
      </span>
      <button type="button" class="rbc-link" @click="clearFilters()">ล้างตัวกรอง</button>
    </div>

    <UiNotice v-if="leftovers.length" class="leftovers" tone="warn">
      <b>มีข้อมูลผู้จองที่รอลบ {{ leftovers.length }} รายการ</b><br>เป็นข้อมูลของสินค้าที่ขายหรือยกเลิกการจองไปแล้ว แต่ระบบลบไม่สำเร็จในตอนนั้น
      <template #actions><UiButton size="sm" @click="leftoverConfirmOpen = true">ลบข้อมูลผู้จอง</UiButton></template>
    </UiNotice>

    <div ref="listTop" class="list-top" />

    <div v-if="loadError" class="rbc-card">
      <LoadError title="โหลดรายการสินค้าไม่สำเร็จ" :message="loadError" :loading="loading" @retry="loadProducts()" />
    </div>
    <div v-else-if="loading" class="rbc-card" aria-busy="true" aria-label="กำลังโหลดรายการสินค้า">
      <div v-for="row in 6" :key="row" class="skeleton">
        <div class="rbc-sk skeleton__photo" /><div class="skeleton__text"><div class="rbc-sk" :style="{ width: `${52 - row * 5}%` }" /><div class="rbc-sk skeleton__small" /></div><div class="rbc-sk skeleton__price" />
      </div>
    </div>
    <div v-else-if="!products.length" class="rbc-card">
      <UiEmpty icon="mdi-camera-plus-outline" title="ยังไม่มีสินค้าในระบบ" text="เพิ่มกล้องตัวแรก แล้วสินค้าจะมาอยู่ที่นี่ พร้อมขายและจัดการได้ทันที">
        <UiButton variant="primary" icon="mdi-plus" to="/products/create">เพิ่มสินค้า</UiButton>
      </UiEmpty>
    </div>
    <div v-else-if="!sortedProducts.length" class="rbc-card">
      <UiEmpty title="ไม่พบสินค้าที่ตรงกับตัวกรอง" :text="search.trim() ? 'ลองค้นด้วยคำที่สั้นลง เช่น ชื่อรุ่นหรือเลข SKU หรือดูในแท็บสถานะอื่น' : 'ลองเอาตัวกรองบางอย่างออก หรือดูในแท็บสถานะอื่น'">
        <UiButton @click="clearFilters()">ล้างตัวกรอง</UiButton>
      </UiEmpty>
    </div>

    <template v-else>
      <div v-if="view === 'table'" class="rbc-card">
        <div class="rbc-tablewrap">
          <table class="rbc-t">
            <thead>
              <tr>
                <th v-for="column in columns" :key="column.label" :class="column.class" :aria-sort="ariaSort(column.key)">
                  <button v-if="column.key" type="button" @click="onHeaderSort(column.key)">
                    {{ column.label }}<v-icon v-if="ariaSort(column.key)" :icon="filters.ascending ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="16" />
                  </button>
                  <span v-else :class="{ 'rbc-sr': column.hidden }">{{ column.label }}</span>
                </th>
              </tr>
            </thead>
            <tbody v-for="group in groups" :key="group.key">
              <tr v-if="group.label" class="group-row"><th :colspan="columns.length" scope="rowgroup">{{ group.label }}<span>{{ formatMoney(group.total) }} รายการ</span></th></tr>
              <ProductRow
                v-for="item in group.rows"
                :key="item.id"
                :product="item"
                :reservation="reservations.find(item)"
                :show-busy="showUpdatingIds.has(item.id)"
                :sold-column="isSoldTab"
                @show="onToggleShow(item, $event)"
                @sale="saleDialog?.open(item)"
                @undo="askConfirm('undo', item)"
                @restore="askConfirm('restore', item)"
                @menu="openMenu(item, $event)"
              />
            </tbody>
          </table>
        </div>
      </div>
      <div v-else class="grid">
        <template v-for="group in groups" :key="group.key">
          <div v-if="group.label" class="grid__head"><h2>{{ group.label }}</h2><span class="rbc-muted">{{ formatMoney(group.total) }} รายการ</span></div>
          <ProductCard
            v-for="item in group.rows"
            :key="item.id"
            :product="item"
            :reservation="reservations.find(item)"
            :show-busy="showUpdatingIds.has(item.id)"
            @show="onToggleShow(item, $event)"
            @sale="saleDialog?.open(item)"
            @undo="askConfirm('undo', item)"
            @restore="askConfirm('restore', item)"
            @menu="openMenu(item, $event)"
          />
        </template>
      </div>

      <div v-if="isPhone" class="more">
        <span class="rbc-muted rbc-num">แสดง {{ formatMoney(lastIndex) }} จาก {{ formatMoney(sortedProducts.length) }} รายการ</span>
        <UiButton v-if="lastIndex < sortedProducts.length" @click="page += 1">โหลดเพิ่ม</UiButton>
      </div>
      <div v-else :class="['pager', view === 'cards' && 'pager--plain']">
        <span class="rbc-num">แสดง {{ formatMoney(firstIndex + 1) }}–{{ formatMoney(lastIndex) }} จาก {{ formatMoney(sortedProducts.length) }} รายการ</span>
        <label class="pager__size">แถวต่อหน้า
          <select v-model.number="pageSize" class="rbc-select"><option v-for="size in PAGE_SIZES" :key="size" :value="size">{{ size }}</option></select>
        </label>
        <UiButton variant="ghost" size="sm" icon-only icon="mdi-chevron-left" aria-label="หน้าก่อน" :disabled="page <= 1" @click="goToPage(page - 1)" />
        <span class="rbc-num">{{ page }} / {{ pageCount }}</span>
        <UiButton variant="ghost" size="sm" icon-only icon="mdi-chevron-right" aria-label="หน้าถัดไป" :disabled="page >= pageCount" @click="goToPage(page + 1)" />
      </div>
    </template>

    <!-- ตัวกรองที่เหลือ การเรียง และการจัดกลุ่ม -->
    <UiMenu v-slot="{ close }" :target="filterMenu" label="ตัวกรองและการจัดเรียง" @close="filterMenu = null">
      <div class="rbc-menu__head"><b>{{ menuSelects.length ? "ตัวกรองและการจัดเรียง" : "การจัดเรียง" }}</b></div>
      <div class="filter-panel">
        <UiField v-for="select in menuSelects" :key="select.key" v-slot="{ id }" :label="select.label">
          <select :id="id" class="rbc-select" :value="filters[select.key]" @change="onSelect(select.key, $event)">
            <option value="">{{ select.all }}</option>
            <option v-for="option in select.options" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </UiField>
        <UiField v-slot="{ id }" label="เรียงตาม">
          <select :id="id" class="rbc-select" :value="sortValue" @change="setSort(($event.target as HTMLSelectElement).value)">
            <option v-for="(label, value) in SORT_LABELS" :key="value" :value="value">{{ label }}</option>
          </select>
        </UiField>
        <UiSwitch :model-value="filters.group" @update:model-value="setFilters({ group: $event })">จัดกลุ่มตามหมวดหมู่</UiSwitch>
        <div v-if="isPhone" class="filter-panel__foot">
          <UiButton @click="clearFilters(); close()">ล้างตัวกรอง</UiButton>
          <UiButton variant="primary" @click="close()">ดูผลลัพธ์</UiButton>
        </div>
      </div>
    </UiMenu>

    <UiMenu ref="productMenu" :target="menuTarget" label="ตัวเลือกของสินค้า" @close="menuTarget = null">
      <template v-if="menuProduct">
        <div class="rbc-menu__head"><b>{{ menuProduct.name }}</b><span class="rbc-num">{{ menuProduct.sku }}</span></div>
        <div class="rbc-menu__sep" />
        <UiMenuItem icon="mdi-pencil-outline" label="แก้ไขสินค้า" :to="`/products/edit-${menuProduct.id}`" />
        <UiMenuItem v-if="menuProduct.status !== 'RESERVED' && isInStock(menuProduct)" icon="mdi-bookmark-outline" label="จองสินค้า" @click="fromMenu((item) => reserveDialog?.open(item))" />
        <template v-if="menuProduct.status === 'RESERVED'">
          <UiMenuItem icon="mdi-bookmark-outline" label="ข้อมูลการจอง" :sub="menuReservationText" @click="fromMenu((item) => reserveDialog?.open(item))" />
          <UiMenuItem icon="mdi-undo" label="ยกเลิกการจอง" sub="กลับเป็นพร้อมขาย" @click="fromMenu((item) => reserveDialog?.cancel(item))" />
        </template>
        <UiMenuItem v-if="isInStock(menuProduct)" icon="mdi-text-box-outline" label="คัดลอกข้อความโพสต์" @click="fromMenu((item) => postDialog?.open(item))" />
        <UiMenuItem icon="mdi-content-copy" label="คัดลอกเป็นสินค้าใหม่" :to="{ path: '/products/create', query: { copyFrom: menuProduct.id } }" />
        <div class="rbc-menu__sep" />
        <UiMenuItem
          icon="mdi-trash-can-outline"
          label="ลบสินค้า"
          danger
          :disabled="getDisplayStatus(menuProduct) !== 'ACTIVE'"
          :sub="getDisplayStatus(menuProduct) !== 'ACTIVE' ? 'ลบได้เฉพาะสินค้าที่พร้อมขาย' : undefined"
          @click="fromMenu((item) => askConfirm('delete', item))"
        />
      </template>
    </UiMenu>

    <SaleDialog ref="saleDialog" :reservations="reservations" @changed="patchProduct" />
    <ReserveDialog ref="reserveDialog" :reservations="reservations" @changed="patchProduct" />
    <PostTextDialog ref="postDialog" />

    <ConfirmDialog
      :model-value="confirmOpen"
      v-bind="CONFIRM_COPY[confirmTarget?.action ?? 'delete']"
      :loading="confirmLoading"
      @confirm="runConfirmed()"
      @cancel="confirmOpen = false"
    >
      <template v-if="confirmTarget">
        <b>{{ confirmTarget.item.name || "ไม่มีชื่อ" }}</b> <span class="rbc-muted">({{ confirmTarget.item.sku }})</span><br>
        <template v-if="confirmTarget.action === 'delete'">จะหายจากหน้าเว็บและย้ายไปอยู่ในแท็บ "ลบแล้ว" กู้คืนได้ภายหลัง</template>
        <template v-else-if="confirmTarget.action === 'undo'">
          จะกลับเป็นสถานะ "{{ PRODUCT_STATUS_META[undoneStatus].label }}" และยอดขาย <b>{{ formatMoney(confirmTarget.item.sold_price) }} บาท</b> พร้อมกำไรของรายการนี้จะถูกหักออกจากรายงาน
          <template v-if="undoneStatus === 'RESERVED'"><br>ข้อมูลผู้จองเดิมถูกลบไปแล้วตอนบันทึกการขาย กรอกใหม่ได้ที่ "ข้อมูลการจอง"</template>
          <template v-if="undonePayments !== 'none'"><br>{{ undonePayments === "unknown" ? "ถ้าบันทึกรับเงินไว้ " : "" }}เงินที่รับไว้จะถูกตัดออกจากยอดเงินเข้าบัญชี<template v-if="undonePayments === 'slips'"><br>สลิปยังอยู่ ลบได้ที่ รายงาน › เงินเข้าบัญชี</template><br>ถ้าขายชิ้นนี้อีกครั้ง ต้องบันทึกรับเงินใหม่</template>
        </template>
        <template v-else>จะกลับมาอยู่ในรายการสินค้าแบบซ่อนจากหน้าเว็บ ต้องเปิดแสดงบนหน้าเว็บเองอีกครั้ง</template>
      </template>
    </ConfirmDialog>

    <ConfirmDialog
      :model-value="leftoverConfirmOpen"
      title="ลบข้อมูลผู้จองที่ค้างอยู่?"
      :text="`ชื่อ เบอร์โทร และบันทึกมัดจำ ${leftovers.length} รายการจะถูกลบถาวร สินค้าและยอดขายไม่เปลี่ยน`"
      confirm-label="ลบข้อมูลผู้จอง"
      :loading="leftoverDeleting"
      @confirm="deleteLeftovers()"
      @cancel="leftoverConfirmOpen = false"
    />
  </div>
</template>

<style scoped>
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 14px; }
.toolbar .rbc-tabs { flex: 1; min-width: 0; }
.filters { display: grid; grid-template-columns: minmax(0, 1.6fr) repeat(4, minmax(0, 1fr)) auto; gap: 8px; align-items: center; margin-bottom: 12px; }
.filters .is-on { border-color: var(--rbc-accent); box-shadow: inset 0 0 0 1px var(--rbc-accent); }
.summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-bottom: 10px; font-size: 13px; color: var(--rbc-ink-2); }
.summary__tag { display: inline-flex; align-items: center; gap: 2px; height: 26px; padding: 0 2px 0 8px; font-weight: 500; color: var(--rbc-ink); background: var(--rbc-surface-3); border-radius: var(--rbc-r-sm); }
.summary__tag button { display: grid; place-items: center; width: 24px; height: 24px; }
.leftovers { margin-bottom: 12px; }
.list-top { scroll-margin-top: 80px; }

.group-row th { padding: 8px 20px; font-size: 14px; color: var(--rbc-ink); text-align: left; background: var(--rbc-surface-2); border-bottom: 1px solid var(--rbc-line); }
.group-row span { margin-left: 6px; font-size: 13px; font-weight: 400; color: var(--rbc-ink-3); }

.pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 12px; font-size: 13px; color: var(--rbc-ink-2); }
.pager > :first-child { margin-right: auto; }
.pager__size { display: flex; align-items: center; gap: 8px; margin-right: 8px; }
.pager__size .rbc-select { width: 76px; height: 34px; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(232px, 1fr)); gap: 14px; }
.grid__head { grid-column: 1 / -1; display: flex; align-items: baseline; gap: 8px; margin-top: 10px; padding-bottom: 6px; border-bottom: 1px solid var(--rbc-line); }
.grid__head:first-child { margin-top: 0; }
.grid__head h2 { font-size: 16px; font-weight: 600; }
.more { display: grid; justify-items: center; gap: 10px; margin-top: 14px; font-size: 13px; }
.more .rbc-btn { width: 100%; }

.skeleton { display: flex; align-items: center; gap: 14px; padding: 12px 20px; border-bottom: 1px solid var(--rbc-line); }
.skeleton:last-child { border-bottom: 0; }
.skeleton__photo { flex: none; width: 52px; height: 52px; }
.skeleton__text { display: grid; flex: 1; gap: 8px; }
.skeleton__small { width: 24%; height: 10px; }
.skeleton__price { width: 64px; }

.filter-panel { display: grid; gap: 14px; padding: 6px 10px 10px; }
.filter-panel__foot { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

@media (min-width: 1101px) and (max-width: 1240px) {
  .filters { grid-template-columns: minmax(0, 1.4fr) repeat(4, minmax(0, 1fr)); }
  .filters > .rbc-btn { grid-column: 1 / -1; justify-self: end; }
}
@media (max-width: 1100px) {
  .filters { grid-template-columns: minmax(0, 1.6fr) repeat(2, minmax(0, 1fr)) auto; }
  .c-updated { display: none; }
}
@media (max-width: 720px) {
  .toolbar { position: sticky; top: 56px; z-index: 15; margin: 0 -16px 10px; background: var(--rbc-bg); }
  .toolbar .rbc-tabs { padding: 0 12px; }
  .view-switch { display: none; }
  .filters { grid-template-columns: minmax(0, 1fr) auto; }
  .grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .summary__tag { height: 44px; }
  .summary__tag button { width: 44px; height: 44px; }
}
</style>
