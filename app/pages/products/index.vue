<script setup lang="ts">
import { format } from "date-fns";
import { useDisplay, type DataTableHeader, type DataTableSortItem } from "vuetify";
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import { normalizeProductSearchText } from "~/composables/firestore/products";
import { parsePriceInput } from "~/utils/productForm";
import { PRODUCT_STATUS_META, type ProductDisplayStatus as ProductStatus } from "~/utils/productStatus";

type ProductRow = {
  id: string;
  sku?: string;
  slug?: string;
  name?: string;
  category_name?: string;
  brand_name?: string;
  sell_price?: number;
  cost_price?: number;
  sold_price?: number | null;
  sold_at?: unknown;
  sold_channel?: string | null;
  sold_ref?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
  status?: Exclude<ProductStatus, "DELETED">;
  show?: boolean;
  cover_image?: string;
  is_deleted?: boolean;
  last_status_before_sold?: Exclude<ProductStatus, "DELETED"> | null;
};

const isProductRow = (value: Record<string, any>): value is ProductRow =>
  typeof value.id === "string";

const { getAllProducts, toggleShow, deleteProduct, restoreProduct, setReserved, setActive } = useProductsFirestore();
const { confirmSale, undoSale } = useOrdersFirestore();
const appToast = useAppToast();

const { smAndDown } = useDisplay();

const loading = ref(false);
const loadError = ref("");
const page = ref(1);
const products = ref<ProductRow[]>([]);
const showUpdatingId = ref<string | null>(null);
const statusUpdatingId = ref<string | null>(null);
const saleDialog = ref(false);
const saleSubmitting = ref(false);
const saleTarget = ref<ProductRow | null>(null);
const undoingSaleId = ref<string | null>(null);
const search = ref<string | null>("");
const sortBy = ref<DataTableSortItem[]>([
  { key: "status", order: "asc" },
  { key: "updated_at", order: "desc" },
]);
const saleForm = reactive({
  sold_price: "",
  sold_at: "",
  sold_channel: "",
});
const saleErrors = reactive({
  sold_price: "",
  sold_at: "",
  sold_channel: "",
});
const saleChannelOptions = [
  { title: "หน้าร้าน", value: "หน้าร้าน" },
  { title: "Facebook", value: "Facebook" },
  { title: "LINE", value: "LINE" },
  { title: "Shopee", value: "Shopee" },
  { title: "Lazada", value: "Lazada" },
  { title: "TikTok Shop", value: "TikTok Shop" },
  { title: "อื่นๆ", value: "อื่นๆ" },
];

const loadProducts = async () => {
  loading.value = true;
  loadError.value = "";
  try {
    const result = await getAllProducts({ includeDeleted: true });
    products.value = result.filter(isProductRow);
  } catch (error) {
    console.error("โหลดสินค้าไม่สำเร็จ", error);
    loadError.value = appToast.resolveErrorMessage(error, "โหลดสินค้าไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
};

const toDate = (value: unknown) => {
  if (!value) return null;

  const date =
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
      ? (value as { toDate: () => Date }).toDate()
      : new Date(value as string | number | Date);

  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDateTime = (value: unknown) => {
  const date = toDate(value);
  return date ? format(date, "dd/MM/yyyy HH:mm") : "-";
};

const formatPrice = (value?: number) => {
  if (typeof value !== "number") return "-";
  return new Intl.NumberFormat("th-TH").format(value);
};

const hasSalePriceOverride = (item: ProductRow) =>
  getDisplayStatus(item) === "SOLD"
  && typeof item.sold_price === "number"
  && typeof item.sell_price === "number"
  && item.sold_price !== item.sell_price;

const getSortableTime = (value: unknown) => toDate(value)?.getTime() ?? 0;

const getDisplayStatus = (item: ProductRow): ProductStatus => {
  if (item.is_deleted) return "DELETED";
  return item.status ?? "ACTIVE";
};

const canDeleteProduct = (item: ProductRow) =>
  !item.is_deleted && getDisplayStatus(item) === "ACTIVE";

const canToggleProductStatus = (item: ProductRow) => {
  const status = getDisplayStatus(item);
  return status === "ACTIVE" || status === "RESERVED";
};

const canMarkSold = (item: ProductRow) => {
  const status = getDisplayStatus(item);
  return !item.is_deleted && (status === "ACTIVE" || status === "RESERVED");
};

const canUndoSold = (item: ProductRow) => !item.is_deleted && getDisplayStatus(item) === "SOLD" && Boolean(item.sold_ref);

const statusActionLabel = (item: ProductRow) =>
  getDisplayStatus(item) === "RESERVED" ? "ตั้งเป็นพร้อมขาย" : "ตั้งเป็นจอง";

const statusMeta = (item: ProductRow) => PRODUCT_STATUS_META[getDisplayStatus(item)];

const statusSortRank = (item: ProductRow) => statusMeta(item).rank;

const DAY_MS = 24 * 60 * 60 * 1000;

/** จำนวนวันที่ค้างสต็อก นับจากวันที่สร้าง เฉพาะสินค้าที่ยังไม่ขายและไม่ถูกลบ */
const getStockAgeDays = (item: ProductRow): number | null => {
  const status = getDisplayStatus(item);
  if (status === "SOLD" || status === "DELETED") return null;
  const createdAt = toDate(item.created_at);
  if (!createdAt) return null;
  return Math.max(0, Math.floor((Date.now() - createdAt.getTime()) / DAY_MS));
};

const formatStockAge = (item: ProductRow) => {
  const days = getStockAgeDays(item);
  return days === null ? "-" : `${days.toLocaleString("th-TH")} วัน`;
};

type StatusFilter = "ALL" | ProductStatus;

const summaryItems = computed(() => {
  const counts: Record<StatusFilter, number> = { ALL: products.value.length, ACTIVE: 0, RESERVED: 0, SOLD: 0, DELETED: 0 };
  products.value.forEach((item) => { counts[getDisplayStatus(item)] += 1; });
  return [
    { key: "ALL" as StatusFilter, label: "ทั้งหมด", value: counts.ALL },
    ...(["ACTIVE", "RESERVED", "SOLD", "DELETED"] as const).map((key) => ({
      key: key as StatusFilter,
      label: PRODUCT_STATUS_META[key].label,
      value: counts[key],
    })),
  ];
});

const STOCK_AGE_FILTERS = [60, 90] as const;

const stockAgeItems = computed(() => {
  const ages = products.value.map(getStockAgeDays);
  return STOCK_AGE_FILTERS.map((days) => ({
    days,
    label: `ค้างเกิน ${days} วัน`,
    value: ages.filter((age) => age !== null && age > days).length,
  }));
});

const formatDateInputValue = (value: Date) => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const date = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${date}`;
};

const parseDateInputValue = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const parsed = new Date(year, month - 1, date, 12, 0, 0, 0);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const resetSaleForm = () => {
  saleForm.sold_price = "";
  saleForm.sold_at = formatDateInputValue(new Date());
  saleForm.sold_channel = "";
  saleErrors.sold_price = "";
  saleErrors.sold_at = "";
  saleErrors.sold_channel = "";
};

const openSaleDialog = (item: ProductRow) => {
  saleTarget.value = item;
  saleForm.sold_price = typeof item.sell_price === "number" ? String(item.sell_price) : "";
  saleForm.sold_at = formatDateInputValue(new Date());
  saleForm.sold_channel = "";
  saleErrors.sold_price = "";
  saleErrors.sold_at = "";
  saleErrors.sold_channel = "";
  saleDialog.value = true;
};

const closeSaleDialog = () => {
  saleDialog.value = false;
  saleTarget.value = null;
  resetSaleForm();
};

const salePriceNote = computed<{ text: string; isWarning: boolean } | null>(() => {
  const soldPrice = parsePriceInput(saleForm.sold_price);
  const item = saleTarget.value;
  if (!item || soldPrice === undefined || soldPrice < 0) return null;
  if (soldPrice === 0) return { text: "ราคา 0 บาท ตรวจสอบอีกครั้งก่อนบันทึก", isWarning: true };
  // ไม่แสดงตัวเลขต้นทุน เพราะลูกค้าอาจเห็นหน้าจออยู่
  if (typeof item.cost_price === "number" && soldPrice < item.cost_price) {
    return { text: "ต่ำกว่าราคาทุน ตรวจสอบราคาอีกครั้งก่อนบันทึก", isWarning: true };
  }
  if (typeof item.sell_price === "number" && soldPrice !== item.sell_price) {
    const diff = soldPrice - item.sell_price;
    return { text: `ต่างจากราคาตั้ง ${diff > 0 ? "+" : ""}${formatPrice(diff)} ฿`, isWarning: false };
  }
  return null;
});

const validateSaleForm = () => {
  saleErrors.sold_price = "";
  saleErrors.sold_at = "";
  saleErrors.sold_channel = "";

  const soldPrice = Number(saleForm.sold_price);
  const soldAt = parseDateInputValue(saleForm.sold_at);
  if (!String(saleForm.sold_price ?? "").trim() || Number.isNaN(soldPrice) || soldPrice < 0) {
    saleErrors.sold_price = "กรุณากรอกราคาที่ขายได้จริง";
  }

  if (!soldAt) {
    saleErrors.sold_at = "กรุณาเลือกวันที่ขาย";
  } else if (saleForm.sold_at > formatDateInputValue(new Date())) {
    // วันที่ในอนาคตทำให้ยอดไปโผล่ในเดือนที่ยังมาไม่ถึง
    saleErrors.sold_at = "วันที่ขายต้องไม่เกินวันนี้";
  }

  if (!saleForm.sold_channel.trim()) {
    saleErrors.sold_channel = "กรุณาเลือกช่องทางขาย";
  }

  return !saleErrors.sold_price && !saleErrors.sold_at && !saleErrors.sold_channel;
};

const headers = computed<DataTableHeader[]>(() => [
  { title: "รูป", key: "cover_image", sortable: false, width: 72 },
  { title: "สินค้า", key: "name", sortable: true, width: 250 },
  { title: "ราคา", key: "sell_price", sortable: true, width: 100, align: "end" as const },
  {
    title: "อัปเดตล่าสุด",
    key: "updated_at",
    width: 130,
    sortable: true,
    sortRaw: (a, b) => getSortableTime(a.updated_at ?? a.created_at) - getSortableTime(b.updated_at ?? b.created_at),
  },
  {
    title: "อายุสต็อก",
    key: "stock_age",
    width: 100,
    sortable: true,
    sortRaw: (a, b) => (getStockAgeDays(a as ProductRow) ?? -1) - (getStockAgeDays(b as ProductRow) ?? -1),
  },
  {
    title: "วันที่ขาย",
    key: "sold_at",
    width: 130,
    sortable: true,
    sortRaw: (a, b) => getSortableTime((a as ProductRow).sold_at) - getSortableTime((b as ProductRow).sold_at),
  },
  {
    title: "สถานะ",
    key: "status",
    width: 100,
    sortable: true,
    sortRaw: (a, b) => statusSortRank(a as ProductRow) - statusSortRank(b as ProductRow),
  },
  { title: "แสดงหน้าเว็บ", key: "show", sortable: false, width: 120 },
  // จอเล็กเหลือแค่ปุ่มเมนู ไม่อย่างนั้นคอลัมน์ที่ปักไว้จะบังข้อมูลเกือบทั้งแถว
  { title: smAndDown.value ? "" : "จัดการ", key: "actions", sortable: false, width: smAndDown.value ? 60 : 220, fixed: "end" as const, align: "center" as const },
]);

const onToggleShow = async (item: ProductRow, nextValue: boolean | null) => {
  const normalizedValue = Boolean(nextValue);
  const previousValue = Boolean(item.show);
  if (previousValue === normalizedValue) return;
  showUpdatingId.value = item.id;
  item.show = normalizedValue;

  try {
    await toggleShow(item.id, normalizedValue);
    products.value = [...products.value];
    appToast.success("อัปเดตการแสดงผลสำเร็จ");
  } catch (error) {
    // คืนค่าเดิม ไม่อย่างนั้นสวิตช์จะค้างในตำแหน่งที่ยังไม่ได้บันทึก
    item.show = previousValue;
    products.value = [...products.value];
    console.error("อัปเดตการแสดงผลไม่สำเร็จ", error);
    appToast.error(error, "อัปเดตการแสดงผลไม่สำเร็จ");
  } finally {
    showUpdatingId.value = null;
  }
};

type RowAction = "delete" | "undo-sale" | "restore";

const confirmTarget = ref<{ action: RowAction; item: ProductRow } | null>(null);
const confirmOpen = ref(false);
const confirmLoading = ref(false);

const askConfirm = (action: RowAction, item: ProductRow) => {
  confirmTarget.value = { action, item };
  confirmOpen.value = true;
};

const productLabel = (item: ProductRow) => `"${item.name || "-"}"${item.sku ? ` (${item.sku})` : ""}`;

const confirmCopy = computed(() => {
  const target = confirmTarget.value;
  if (!target) return { title: "", text: "", confirmLabel: "", icon: "", tone: "danger" as const };
  const label = productLabel(target.item);

  if (target.action === "delete") {
    return {
      title: "ลบสินค้า?",
      text: `${label}\nจะหายจากหน้าเว็บและย้ายไปอยู่ในรายการ "ลบแล้ว" กู้คืนได้ภายหลัง`,
      confirmLabel: "ลบสินค้า",
      icon: "mdi-trash-can-outline",
      tone: "danger" as const,
    };
  }
  if (target.action === "undo-sale") {
    const restored = PRODUCT_STATUS_META[target.item.last_status_before_sold ?? "ACTIVE"].label;
    return {
      title: "ยกเลิกการขาย?",
      text: `${label}\nจะกลับเป็นสถานะ "${restored}" และยอดขาย ${formatPrice(target.item.sold_price ?? undefined)} บาท พร้อมกำไรของรายการนี้จะถูกหักออกจากรายงาน`,
      confirmLabel: "ยืนยันยกเลิกการขาย",
      icon: "mdi-cash-refund",
      tone: "danger" as const,
    };
  }
  return {
    title: "กู้คืนสินค้า?",
    text: `${label}\nจะกลับมาอยู่ในรายการสินค้าแบบซ่อนจากหน้าเว็บ ต้องเปิดแสดงหน้าเว็บเองอีกครั้ง`,
    confirmLabel: "กู้คืน",
    icon: "mdi-restore",
    tone: "primary" as const,
  };
});

const runConfirmedAction = async () => {
  const target = confirmTarget.value;
  if (!target || confirmLoading.value) return;

  confirmLoading.value = true;
  try {
    if (target.action === "delete") await onDeleteProduct(target.item);
    else if (target.action === "undo-sale") await onUndoSale(target.item);
    else await onRestoreProduct(target.item);
  } finally {
    confirmLoading.value = false;
    confirmOpen.value = false;
  }
};

const onRestoreProduct = async (item: ProductRow) => {
  try {
    const result = await restoreProduct(item.id);
    item.is_deleted = false;
    item.show = false;
    item.slug = result.slug;
    item.updated_at = new Date();
    products.value = [...products.value];
    appToast.success(
      result.slugChanged
        ? `กู้คืนสินค้าสำเร็จ แต่ลิงก์สินค้าเปลี่ยนเป็น ${result.slug} เพราะลิงก์เดิมมีสินค้าอื่นใช้อยู่`
        : "กู้คืนสินค้าสำเร็จ เปิดแสดงหน้าเว็บได้เมื่อพร้อม"
    );
  } catch (error) {
    console.error("กู้คืนสินค้าไม่สำเร็จ", error);
    appToast.error(error, "กู้คืนสินค้าไม่สำเร็จ");
  }
};

const onDeleteProduct = async (item: ProductRow) => {
  try {
    await deleteProduct(item.id);
    item.is_deleted = true;
    item.show = false;
    item.updated_at = new Date();
    products.value = [...products.value];
    appToast.success("ลบสินค้าสำเร็จ");
  } catch (error) {
    console.error("ลบสินค้าไม่สำเร็จ", error);
    appToast.error(error, "ลบสินค้าไม่สำเร็จ");
  }
};

const onToggleStatus = async (item: ProductRow) => {
  const currentStatus = getDisplayStatus(item);
  if (!canToggleProductStatus(item)) return;

  const nextStatus = currentStatus === "ACTIVE" ? "RESERVED" : "ACTIVE";
  const previousStatus = item.status ?? "ACTIVE";
  statusUpdatingId.value = item.id;
  item.status = nextStatus;

  try {
    if (nextStatus === "RESERVED") {
      await setReserved(item.id);
      appToast.success("อัปเดตเป็นจองแล้ว");
    } else {
      await setActive(item.id);
      appToast.success("อัปเดตเป็นพร้อมขายแล้ว");
    }

    item.updated_at = new Date();
    products.value = [...products.value];
  } catch (error) {
    item.status = previousStatus;
    console.error("อัปเดตสถานะสินค้าไม่สำเร็จ", error);
    appToast.error(error, "อัปเดตสถานะสินค้าไม่สำเร็จ");
  } finally {
    statusUpdatingId.value = null;
  }
};

const onConfirmSale = async () => {
  if (saleSubmitting.value) return;
  if (!saleTarget.value || !validateSaleForm()) return;

  const item = saleTarget.value;
  const previousStatus = item.status ?? "ACTIVE";
  const soldAt = parseDateInputValue(saleForm.sold_at);
  if (!soldAt) return;
  saleSubmitting.value = true;

  try {
    const result = await confirmSale({
      productId: item.id,
      sold_price: Number(saleForm.sold_price),
      sold_at: soldAt,
      sold_channel: saleForm.sold_channel.trim(),
    });

    item.last_status_before_sold = previousStatus;
    item.status = "SOLD";
    item.sold_ref = result.orderId;
    item.sold_price = Number(saleForm.sold_price);
    item.sold_at = soldAt;
    item.sold_channel = saleForm.sold_channel.trim();
    item.updated_at = new Date();
    products.value = [...products.value];
    appToast.success("บันทึกการขายสำเร็จ");
    closeSaleDialog();
  } catch (error) {
    console.error("บันทึกการขายไม่สำเร็จ", error);
    appToast.error(error, "บันทึกการขายไม่สำเร็จ");
  } finally {
    saleSubmitting.value = false;
  }
};

const onUndoSale = async (item: ProductRow) => {
  if (!item.sold_ref || !canUndoSold(item)) return;

  const restoreStatus = item.last_status_before_sold ?? "ACTIVE";
  undoingSaleId.value = item.id;

  try {
    await undoSale(item.sold_ref);
    item.status = restoreStatus;
    item.sold_ref = null;
    item.sold_price = null;
    item.sold_at = null;
    item.sold_channel = null;
    item.last_status_before_sold = null;
    item.updated_at = new Date();
    products.value = [...products.value];
    appToast.success("ยกเลิกการขายสำเร็จ");
  } catch (error) {
    console.error("ยกเลิกการขายไม่สำเร็จ", error);
    appToast.error(error, "ยกเลิกการขายไม่สำเร็จ");
  } finally {
    undoingSaleId.value = null;
  }
};

const statusFilter = ref<StatusFilter>("ALL");
const stockAgeFilter = ref<number | null>(null);

const searchWords = computed(() => normalizeProductSearchText(search.value).split(" ").filter(Boolean));

const searchableProducts = computed(() =>
  products.value.map((item) => ({
    item,
    text: normalizeProductSearchText(
      [item.sku, item.name, item.slug, item.category_name, item.brand_name].filter(Boolean).join(" ")
    ),
  }))
);

const filteredProducts = computed(() =>
  searchableProducts.value
    .filter(({ item, text }) => {
      if (statusFilter.value !== "ALL" && getDisplayStatus(item) !== statusFilter.value) return false;
      if (stockAgeFilter.value !== null) {
        const days = getStockAgeDays(item);
        if (days === null || days <= stockAgeFilter.value) return false;
      }
      return searchWords.value.every((word) => text.includes(word));
    })
    .map(({ item }) => item)
);

const hasActiveFilter = computed(
  () => statusFilter.value !== "ALL" || stockAgeFilter.value !== null || searchWords.value.length > 0
);

const clearFilters = () => {
  statusFilter.value = "ALL";
  stockAgeFilter.value = null;
  search.value = "";
};

const toggleStockAge = (days: number) => {
  stockAgeFilter.value = stockAgeFilter.value === days ? null : days;
};

watch([statusFilter, stockAgeFilter, searchWords], () => { page.value = 1; });

onMounted(loadProducts);
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle">
      <span>{{ products.length }} รายการ</span>
    </TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions">
      <v-btn class="rbc-btn-primary" to="/products/create" prepend-icon="mdi-plus">
        เพิ่มสินค้า
      </v-btn>
    </TopbarTeleport>

    <div class="tw:px-5 tw:pt-5 tw:pb-6 tw:flex tw:flex-col tw:gap-4">

      <div class="rbc-table-section">
        <!-- Filter + search header -->
        <div class="rbc-table-section__header tw:mb-4">
          <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
            <button
              v-for="item in summaryItems"
              :key="item.key"
              type="button"
              :class="['rbc-filter-chip', { 'rbc-filter-chip--active': statusFilter === item.key }]"
              :aria-pressed="statusFilter === item.key"
              @click="statusFilter = item.key"
            >
              {{ item.label }}
              <span class="ml-1 tw:text-xs">({{ item.value }})</span>
            </button>
            <span class="product-filter-divider" aria-hidden="true" />
            <button
              v-for="item in stockAgeItems"
              :key="item.days"
              type="button"
              :class="['rbc-filter-chip', { 'rbc-filter-chip--active': stockAgeFilter === item.days }]"
              :aria-pressed="stockAgeFilter === item.days"
              @click="toggleStockAge(item.days)"
            >
              {{ item.label }}
              <span class="ml-1 tw:text-xs">({{ item.value }})</span>
            </button>
          </div>
          <v-text-field
            v-model="search"
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-magnify"
            placeholder="ค้นหาชื่อ SKU หมวดหมู่ แบรนด์"
            aria-label="ค้นหาสินค้า"
            hide-details
            clearable
            class="rbc-search"
            style="max-width: 280px;"
          />
        </div>

        <div v-if="hasActiveFilter && products.length" class="product-filter-summary" role="status">
          <span>แสดง {{ filteredProducts.length }} จาก {{ products.length }} รายการ</span>
          <v-btn variant="text" size="small" color="primary" prepend-icon="mdi-filter-remove-outline" @click="clearFilters()">
            ล้างตัวกรอง
          </v-btn>
        </div>

        <LoadError
          v-if="loadError"
          class="rbc-card"
          title="โหลดรายการสินค้าไม่สำเร็จ"
          :message="loadError"
          :loading="loading"
          @retry="loadProducts()"
        />

        <!-- Table -->
        <div v-else class="rbc-table-wrap">
        <v-data-table
          class="product-list-table"
          :headers="headers"
          :items="filteredProducts"
          :loading="loading"
          v-model:sort-by="sortBy"
          v-model:page="page"
          item-value="id"
          items-per-page="10"
          density="comfortable"
          hover
        >
          <template #item.cover_image="{ item }">
            <div class="tw:py-1">
              <v-img
                v-if="item.cover_image"
                :src="item.cover_image"
                width="52" height="52"
                contain
                class="rbc-table-thumb"
              />
              <div v-else class="rbc-table-thumb--empty">
                <v-icon size="20" color="grey-lighten-1">mdi-image-off</v-icon>
              </div>
            </div>
          </template>
        <template #item.name="{ item }">
          <div class="tw:py-1">
            <div class="tw:text-[15px] tw:font-semibold tw:text-slate-900 tw:leading-tight">{{ item.name || "-" }}</div>
            <div class="tw:mt-0.5 tw:flex tw:items-center tw:gap-2">
              <span class="tw:text-xs tw:font-mono tw:text-slate-500 tw:whitespace-nowrap">{{ item.sku || "-" }}</span>
              <span class="tw:text-slate-300" aria-hidden="true">·</span>
              <span class="tw:text-xs tw:text-slate-500 tw:truncate tw:max-w-[140px]">{{ item.slug || "-" }}</span>
            </div>
            <div class="tw:mt-0.5 tw:text-xs tw:text-slate-500">{{ item.category_name || "-" }} / {{ item.brand_name || "-" }}</div>
          </div>
        </template>

        <template #item.updated_at="{ item }">
          <span class="tw:whitespace-nowrap tw:text-sm tw:text-slate-600">{{ formatDateTime(item.updated_at) }}</span>
        </template>

        <template #item.sell_price="{ item }">
          <div class="tw:text-right">
            <div v-if="hasSalePriceOverride(item)" class="tw:text-xs tw:text-slate-500 tw:line-through">
              {{ formatPrice(item.sell_price) }}
            </div>
            <div class="tw:text-[15px] tw:font-bold tw:text-slate-800">
              {{ formatPrice(hasSalePriceOverride(item) ? Number(item.sold_price) : item.sell_price) }}
            </div>
            <div v-if="hasSalePriceOverride(item)" class="tw:text-[11px] tw:font-semibold tw:text-emerald-600">ขายจริง</div>
          </div>
        </template>

        <template #item.stock_age="{ item }">
          <span class="tw:whitespace-nowrap tw:text-sm tw:text-slate-600">{{ formatStockAge(item) }}</span>
        </template>

        <template #item.sold_at="{ item }">
          <span class="tw:whitespace-nowrap tw:text-sm tw:text-slate-600">
            {{ getDisplayStatus(item) === "SOLD" ? formatDateTime(item.sold_at) : "-" }}
          </span>
        </template>

        <template #item.status="{ item }">
          <span class="rbc-badge" :class="statusMeta(item).badgeClass">{{ statusMeta(item).label }}</span>
        </template>

        <template #item.actions="{ item }">
          <div class="tw:flex tw:items-center tw:justify-end tw:gap-1">
            <div v-if="!smAndDown" class="product-actions">
              <v-btn
                v-if="canMarkSold(item)"
                size="small"
                rounded="pill"
                class="rbc-btn-primary tw:text-[12px] tw:normal-case"
                @click="openSaleDialog(item)"
              >
                บันทึกการขาย
              </v-btn>
              <v-btn
                v-if="canToggleProductStatus(item)"
                variant="outlined"
                size="small"
                rounded="pill"
                color="neutral"
                class="tw:text-[12px] tw:normal-case tw:font-semibold"
                :loading="statusUpdatingId === item.id"
                @click="onToggleStatus(item)"
              >
                {{ statusActionLabel(item) }}
              </v-btn>
              <v-btn
                v-if="canUndoSold(item)"
                variant="outlined"
                size="small"
                rounded="pill"
                color="primary"
                class="tw:text-[12px] tw:normal-case"
                :loading="undoingSaleId === item.id"
                @click="askConfirm('undo-sale', item)"
              >
                ยกเลิกการขาย
              </v-btn>
              <v-btn
                v-if="item.is_deleted"
                variant="outlined"
                size="small"
                rounded="pill"
                color="primary"
                class="tw:text-[12px] tw:normal-case"
                @click="askConfirm('restore', item)"
              >
                กู้คืน
              </v-btn>
            </div>
            <v-btn
              v-if="!smAndDown && !item.is_deleted"
              icon variant="text" size="small" color="primary"
              :to="`/products/edit-${item.id}`"
              :aria-label="`แก้ไข ${item.name || item.sku || 'สินค้า'}`"
              title="แก้ไข"
            >
              <v-icon size="18">mdi-pencil</v-icon>
            </v-btn>
            <v-menu v-if="smAndDown || !item.is_deleted" location="bottom end">
              <template #activator="{ props: menuProps }">
                <v-btn
                  v-bind="menuProps"
                  icon variant="text" :size="smAndDown ? 'default' : 'small'" color="neutral"
                  :aria-label="`ตัวเลือกเพิ่มเติมของ ${item.name || item.sku || 'สินค้า'}`"
                  title="เพิ่มเติม"
                >
                  <v-icon size="20">mdi-dots-vertical</v-icon>
                </v-btn>
              </template>
              <v-list density="comfortable" min-width="220">
                <template v-if="smAndDown">
                  <v-list-item v-if="canMarkSold(item)" prepend-icon="mdi-receipt" title="บันทึกการขาย" @click="openSaleDialog(item)" />
                  <v-list-item
                    v-if="canToggleProductStatus(item)"
                    prepend-icon="mdi-bookmark-outline"
                    :title="statusActionLabel(item)"
                    :disabled="statusUpdatingId === item.id"
                    @click="onToggleStatus(item)"
                  />
                  <v-list-item v-if="canUndoSold(item)" prepend-icon="mdi-cash-refund" title="ยกเลิกการขาย" @click="askConfirm('undo-sale', item)" />
                  <v-list-item v-if="item.is_deleted" prepend-icon="mdi-restore" title="กู้คืน" @click="askConfirm('restore', item)" />
                  <v-list-item v-if="!item.is_deleted" prepend-icon="mdi-pencil" title="แก้ไข" :to="`/products/edit-${item.id}`" />
                </template>
                <template v-if="!item.is_deleted">
                  <v-list-item
                    prepend-icon="mdi-content-copy"
                    title="คัดลอกเป็นสินค้าใหม่"
                    :to="{ path: '/products/create', query: { copyFrom: item.id } }"
                  />
                  <v-list-item
                    prepend-icon="mdi-delete"
                    title="ลบสินค้า"
                    :subtitle="canDeleteProduct(item) ? undefined : 'ลบได้เฉพาะสินค้าที่พร้อมขาย'"
                    base-color="error"
                    :disabled="!canDeleteProduct(item)"
                    @click="askConfirm('delete', item)"
                  />
                </template>
              </v-list>
            </v-menu>
          </div>
        </template>

        <template #item.show="{ item }">
          <div class="tw:flex tw:items-center tw:gap-2">
            <form-vee-switch
              :model-value="Boolean(item.show)"
              color="primary"
              density="compact"
              :loading="showUpdatingId === item.id"
              hide-details
              inset
              :disabled="item.is_deleted || showUpdatingId === item.id"
              :aria-label="`แสดง ${item.name || item.sku || 'สินค้า'} บนหน้าเว็บ`"
              @update:model-value="onToggleShow(item, $event)"
            />
            <span :class="['tw:text-xs tw:font-semibold', item.show ? 'tw:text-emerald-600' : 'tw:text-slate-500']">
              {{ item.show ? "แสดง" : "ซ่อน" }}
            </span>
          </div>
        </template>

        <template #no-data>
          <div class="py-8 tw:text-center tw:text-sm tw:text-slate-500">
            <template v-if="products.length">
              <div class="mb-2">ไม่พบสินค้าที่ตรงกับตัวกรอง</div>
              <v-btn variant="outlined" size="small" color="primary" @click="clearFilters()">ล้างตัวกรอง</v-btn>
            </template>
            <template v-else>
              <div class="mb-2">ยังไม่มีสินค้าในระบบ</div>
              <v-btn variant="outlined" size="small" color="primary" to="/products/create">เพิ่มสินค้า</v-btn>
            </template>
          </div>
        </template>
        </v-data-table>
        </div>
      </div>
    </div>

  <v-dialog v-model="saleDialog" max-width="480" persistent aria-label="บันทึกการขาย">
    <div class="rbc-modal">
      <!-- Header -->
      <div class="rbc-modal__header">
        <div class="rbc-modal__header-left">
          <div class="rbc-modal__icon">
            <v-icon icon="mdi-receipt" size="18" color="white" />
          </div>
          <span class="rbc-modal__title">บันทึกการขาย</span>
        </div>
        <button type="button" class="rbc-modal__close" aria-label="ปิด" :disabled="saleSubmitting" @click="closeSaleDialog()">
          <v-icon size="20">mdi-close</v-icon>
        </button>
      </div>

      <!-- Body -->
      <div class="rbc-modal__body tw:flex tw:flex-col tw:gap-4">
        <!-- Product preview card -->
        <div class="tw:flex tw:items-center tw:gap-3 tw:rounded-xl tw:bg-slate-50 tw:p-3">
          <v-img
            v-if="saleTarget?.cover_image"
            :src="saleTarget.cover_image"
            width="64" height="64"
            cover
            rounded="lg"
            class="tw:shrink-0 flex-grow-0"
          />
          <div v-else class="tw:flex tw:h-16 tw:w-16 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-xl tw:bg-slate-200">
            <v-icon size="28" color="grey-lighten-1">mdi-image-off</v-icon>
          </div>
          <div class="tw:min-w-0">
            <div class="tw:truncate tw:font-semibold tw:text-slate-900">{{ saleTarget?.name || '-' }}</div>
            <div class="tw:text-xs tw:text-slate-500">SKU: {{ saleTarget?.sku || '-' }}</div>
            <div class="tw:mt-1 tw:text-xs tw:font-bold tw:text-orange-500">ราคาตั้ง {{ formatPrice(saleTarget?.sell_price) }} ฿</div>
          </div>
        </div>

        <v-text-field
          v-model="saleForm.sold_price"
          label="ราคาที่ขายได้จริง (บาท) *"
          type="number"
          inputmode="decimal"
          min="0"
          variant="outlined"
          density="comfortable"
          hide-details="auto"
          :error-messages="saleErrors.sold_price"
          prepend-inner-icon="mdi-cash"
        />
        <div v-if="salePriceNote" class="sale-price-note" :class="{ 'sale-price-note--warning': salePriceNote.isWarning }" role="status">
          {{ salePriceNote.text }}
        </div>

        <v-text-field
          v-model="saleForm.sold_at"
          label="วันที่ขาย *"
          type="date"
          :max="formatDateInputValue(new Date())"
          variant="outlined"
          density="comfortable"
          hide-details="auto"
          :error-messages="saleErrors.sold_at"
          prepend-inner-icon="mdi-calendar-outline"
        />

        <div>
          <div class="rbc-section-label mb-2">ช่องทางขาย *</div>
          <div class="tw:flex tw:flex-wrap tw:gap-2">
            <button
              v-for="ch in saleChannelOptions"
              :key="ch.value"
              type="button"
              :class="['rbc-filter-chip', saleForm.sold_channel === ch.value ? 'rbc-filter-chip--active' : '']"
              :aria-pressed="saleForm.sold_channel === ch.value"
              @click="saleForm.sold_channel = ch.value; saleErrors.sold_channel = ''"
            >
              {{ ch.title }}
            </button>
          </div>
          <div v-if="saleErrors.sold_channel" class="tw:mt-1 tw:text-xs tw:text-red-500">{{ saleErrors.sold_channel }}</div>
        </div>
      </div>

      <!-- Footer -->
      <div class="rbc-modal__footer">
        <v-btn variant="outlined" color="neutral" rounded="lg" :disabled="saleSubmitting" @click="closeSaleDialog()">
          ยกเลิก
        </v-btn>
        <v-btn
          class="rbc-btn-primary"
          :loading="saleSubmitting"
          @click="onConfirmSale()"
        >
          <v-icon start size="16">mdi-check</v-icon>
          บันทึกการขาย
        </v-btn>
      </div>
    </div>
  </v-dialog>

  <ConfirmDialog
    :model-value="confirmOpen"
    :title="confirmCopy.title"
    :text="confirmCopy.text"
    :confirm-label="confirmCopy.confirmLabel"
    cancel-label="ไม่ใช่ตอนนี้"
    :icon="confirmCopy.icon"
    :tone="confirmCopy.tone"
    :loading="confirmLoading"
    @confirm="runConfirmedAction()"
    @cancel="confirmOpen = false"
  />
  </div>
</template>

<style scoped>
.product-list-table :deep(.v-data-table__td),
.product-list-table :deep(.v-data-table__th) {
  padding: 8px 10px !important;
}

.product-actions {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.product-filter-divider {
  width: 1px;
  height: 20px;
  background: var(--rbc-border);
}

.product-filter-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: 13px;
  color: var(--rbc-text-secondary);
}

.sale-price-note {
  margin-top: -8px;
  font-size: 13px;
  color: var(--rbc-text-secondary);
}

.sale-price-note--warning {
  font-weight: 600;
  color: var(--rbc-warning-text);
}

.product-list-table :deep(.v-data-table__tr) {
  height: 64px;
}
</style>
