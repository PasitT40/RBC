<script lang="ts" setup>
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import EntityFormDialog from "~/components/categories/EntityFormDialog.vue";
import EntityThumb from "~/components/categories/EntityThumb.vue";
import type { BrandRecord, CategoryBrandRecord, CategoryRecord } from "~/composables/firestore/types";
import { formatDateShort, formatMoney } from "~/utils/format";

type BrandRow = { brand: BrandRecord; link: CategoryBrandRecord | null; otherCategories: string[] };
type UsageKind = "category" | "brand";
type UsagePrompt = { kind: UsageKind; action: "delete" | "deactivate"; item: CategoryRecord | BrandRecord };

const ALL = "all";
const KIND_LABEL: Record<UsageKind, string> = { category: "หมวดหมู่", brand: "แบรนด์" };

const { updateCategory, deleteCategory, updateSubcategory, deleteSubcategory, getCategories, getSubcategories, getCategoryBrandMappings } = useCategoriesFirestore();
const { countProductsInCategory, countProductsInBrand } = useProductsFirestore();
const toast = useAppToast();

const categories = shallowRef<CategoryRecord[]>([]);
const brands = shallowRef<BrandRecord[]>([]);
const mappings = shallowRef<CategoryBrandRecord[]>([]);
const status = ref<"loading" | "ready" | "error">("loading");
const loadError = ref("");
const selectedId = ref("");
const categorySearch = ref("");
const brandSearch = ref("");
const savingId = ref("");
const formDialog = ref<InstanceType<typeof EntityFormDialog> | null>(null);

/** โหลดซ้ำหลังบันทึกให้หน้าเดิมค้างไว้ ไม่กระพริบเป็นโครงโหลด */
const loadPageData = async (isRefresh = false) => {
  if (!isRefresh) status.value = "loading";
  try {
    const [nextCategories, nextBrands, nextMappings] = await Promise.all([getCategories(), getSubcategories(), getCategoryBrandMappings()]);
    categories.value = nextCategories;
    brands.value = nextBrands;
    mappings.value = nextMappings;
    if (selectedId.value !== ALL && !nextCategories.some((item) => item.id === selectedId.value)) selectedId.value = nextCategories[0]?.id ?? ALL;
    status.value = "ready";
  } catch (error) {
    console.error("โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ", error);
    const message = toast.resolveErrorMessage(error, "โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ");
    if (isRefresh) toast.error(`บันทึกแล้ว แต่โหลดรายการล่าสุดไม่สำเร็จ: ${message}`);
    else {
      loadError.value = message;
      status.value = "error";
    }
  }
};

const isAll = computed(() => selectedId.value === ALL);
const selected = computed(() => categories.value.find((item) => item.id === selectedId.value) ?? null);
const categoryNames = computed(() => new Map(categories.value.map((item) => [item.id, item.name])));
const brandById = computed(() => new Map(brands.value.map((item) => [item.id, item])));

/** การจับคู่ของแต่ละแบรนด์ เรียงแบบเดียวกับที่ระบบใช้หา "หมวดแรก" */
const linksByBrand = computed(() => {
  const result = new Map<string, CategoryBrandRecord[]>();
  for (const link of mappings.value) result.set(link.brand_id, [...(result.get(link.brand_id) ?? []), link]);
  return result;
});
const brandCounts = computed(() => {
  const result = new Map<string, number>();
  for (const link of mappings.value) if (brandById.value.has(link.brand_id)) result.set(link.category_id, (result.get(link.category_id) ?? 0) + 1);
  return result;
});
const namesOf = (brandId: string, exceptId = "") => [...new Set((linksByBrand.value.get(brandId) ?? [])
  .filter((link) => link.category_id !== exceptId)
  .map((link) => categoryNames.value.get(link.category_id) ?? link.category_name ?? "ไม่ทราบหมวดหมู่"))];

const includesText = (value: string | undefined, search: string) => (value ?? "").toLowerCase().includes(search.trim().toLowerCase());
const visibleCategories = computed(() => categories.value.filter((item) => includesText(item.name, categorySearch.value)));
const rows = computed<BrandRow[]>(() => {
  if (isAll.value) return brands.value.map((brand) => ({ brand, link: linksByBrand.value.get(brand.id)?.[0] ?? null, otherCategories: namesOf(brand.id) }));
  return mappings.value.flatMap((link) => {
    const brand = brandById.value.get(link.brand_id);
    return link.category_id === selectedId.value && brand ? [{ brand, link, otherCategories: namesOf(brand.id, link.category_id) }] : [];
  });
});
const visibleRows = computed(() => rows.value.filter((row) => includesText(row.brand.name, brandSearch.value)));

const select = (id: string) => {
  selectedId.value = id;
  brandSearch.value = "";
};

/* จำนวนสินค้าของหมวดที่เปิดอยู่ เป็นข้อมูลเสริม นับไม่ได้ก็ไม่ต้องแสดง */
const productCounts = ref<Record<string, number>>({});
watch(selected, async (category) => {
  if (!category || productCounts.value[category.id] !== undefined) return;
  try {
    productCounts.value[category.id] = await countProductsInCategory(category.id);
  } catch (error) {
    console.error("นับสินค้าในหมวดหมู่ไม่สำเร็จ", error);
  }
});

/* ---------- เพิ่ม / แก้ไข ---------- */
const addBrand = () => formDialog.value?.open("brand", null, { categoryId: selected.value?.id ?? "", order: null });
const editBrand = ({ brand, link }: BrandRow) => formDialog.value?.open("brand", brand, { categoryId: link?.category_id ?? "", order: typeof link?.order === "number" ? link.order : null });

const onSaved = async ({ kind, categoryId }: { kind: UsageKind; id: string; categoryId: string }) => {
  await loadPageData(true);
  if (kind === "category" || !isAll.value) select(categoryId);
};

/* ---------- เปิด ปิด ลบ ---------- */
const usagePrompt = shallowRef<UsagePrompt | null>(null);
const usageOpen = ref(false);
const usageSubmitting = ref(false);
const usageText = ref("");
const usageTone = ref<"neutral" | "warn">("neutral");
let usageRequestId = 0;

const usageCopy = computed(() => {
  const prompt = usagePrompt.value;
  if (!prompt) return { title: "", effect: "", confirmLabel: "" };
  const label = KIND_LABEL[prompt.kind];
  const name = `${label} "${prompt.item.name || "-"}"`;
  const inMany = prompt.kind === "brand" ? namesOf(prompt.item.id) : [];
  const everywhere = inMany.length > 1 ? ` มีผลกับทุกหมวดที่แบรนด์นี้อยู่ (${inMany.join(", ")})` : "";
  return prompt.action === "delete"
    ? { title: `ลบ${name}?`, effect: `การลบ${label}จะลบรูปภาพทั้งหมดที่เกี่ยวข้องด้วย และไม่สามารถกู้คืนได้${everywhere}`, confirmLabel: "ยืนยันลบ" }
    : { title: `ปิดใช้งาน${name}?`, effect: `จะเลือก${label}นี้ในหน้าสินค้าไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง${everywhere}`, confirmLabel: "ปิดใช้งาน" };
});

// จำนวนสินค้าเป็นแค่คำเตือน นับไม่ได้ก็ยังทำรายการต่อได้
const openUsagePrompt = async (prompt: UsagePrompt) => {
  const requestId = ++usageRequestId;
  const label = KIND_LABEL[prompt.kind];
  usagePrompt.value = prompt;
  usageText.value = "กำลังตรวจสอบจำนวนสินค้าที่ใช้อยู่...";
  usageTone.value = "neutral";
  usageOpen.value = true;

  let text: string;
  let tone: "neutral" | "warn" = "neutral";
  try {
    const count = await (prompt.kind === "category" ? countProductsInCategory(prompt.item.id) : countProductsInBrand(prompt.item.id));
    // ปิดหมวดหมู่ไม่ได้ปิดการจับคู่กับแบรนด์ สินค้าเดิมจึงยังเปิดแสดงได้ แต่บันทึกหน้าแก้ไขไม่ได้
    const consequence = prompt.kind === "category" && prompt.action === "deactivate"
      ? `สินค้าเหล่านี้ยังแสดงบนหน้าเว็บตามเดิม แต่ต้องเลือก${label}ใหม่ถ้าจะแก้ไข`
      : `สินค้าจะไม่ถูกลบ แต่ต้องเลือก${label}ใหม่ก่อนแก้ไขหรือเปิดแสดงบนหน้าเว็บอีกครั้ง`;
    text = count > 0 ? `มีสินค้า ${formatMoney(count)} รายการใช้${label}นี้อยู่ ${consequence}` : `ไม่มีสินค้าที่ใช้${label}นี้`;
    if (count > 0) tone = "warn";
  } catch (error) {
    console.error("นับสินค้าที่ใช้อยู่ไม่สำเร็จ", error);
    text = `ตรวจสอบไม่ได้ว่ามีสินค้าใช้${label}นี้อยู่กี่รายการ`;
    tone = "warn";
  }
  if (requestId !== usageRequestId) return;
  usageText.value = text;
  usageTone.value = tone;
};

const closeUsagePrompt = () => {
  usageRequestId += 1;
  usageOpen.value = false;
};

const saveActive = async (kind: UsageKind, item: CategoryRecord | BrandRecord, isActive: boolean) => {
  const label = KIND_LABEL[kind];
  savingId.value = item.id;
  try {
    await (kind === "category" ? updateCategory(item.id, { is_active: isActive }) : updateSubcategory(item.id, { is_active: isActive }));
    toast.success(`${isActive ? "เปิด" : "ปิด"}ใช้งาน${label}แล้ว`);
    await loadPageData(true);
  } catch (error) {
    console.error(`อัปเดตสถานะ${label}ไม่สำเร็จ`, error);
    toast.error(error, `อัปเดตสถานะ${label}ไม่สำเร็จ`);
  } finally {
    savingId.value = "";
  }
};

const removeItem = async (kind: UsageKind, id: string) => {
  const label = KIND_LABEL[kind];
  try {
    await (kind === "category" ? deleteCategory(id) : deleteSubcategory(id));
    toast.success(`ลบ${label}แล้ว`);
    await loadPageData(true);
  } catch (error) {
    console.error(`ลบ${label}ไม่สำเร็จ`, error);
    toast.error(error, `ลบ${label}ไม่สำเร็จ`);
  }
};

const runUsageAction = async () => {
  const prompt = usagePrompt.value;
  if (!prompt || usageSubmitting.value) return;
  usageSubmitting.value = true;
  try {
    if (prompt.action === "delete") await removeItem(prompt.kind, prompt.item.id);
    else await saveActive(prompt.kind, prompt.item, false);
  } finally {
    usageSubmitting.value = false;
    closeUsagePrompt();
  }
};

const toggleActive = (kind: UsageKind, item: CategoryRecord | BrandRecord, isActive: boolean) => {
  if (isActive) void saveActive(kind, item, true);
  else void openUsagePrompt({ kind, action: "deactivate", item });
};

onMounted(() => loadPageData());
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle"><span v-if="status === 'ready'" class="rbc-num">{{ categories.length }} หมวดหมู่ · {{ brands.length }} แบรนด์</span></TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions">
      <UiButton variant="primary" icon="mdi-plus" :disabled="status !== 'ready'" @click="formDialog?.open('category', null)">เพิ่มหมวดหมู่</UiButton>
    </TopbarTeleport>

    <div v-if="status === 'error'" class="rbc-card">
      <LoadError title="โหลดหมวดหมู่และแบรนด์ไม่สำเร็จ" :message="loadError" @retry="loadPageData()" />
    </div>
    <div v-else-if="status === 'ready' && !categories.length && !brands.length" class="rbc-card">
      <UiEmpty icon="mdi-tag-multiple-outline" title="ยังไม่มีหมวดหมู่" text="เพิ่มหมวดหมู่ก่อน แล้วจึงเพิ่มแบรนด์ในหมวดนั้น สินค้าทุกชิ้นต้องมีหมวดหมู่และแบรนด์">
        <UiButton variant="primary" icon="mdi-plus" @click="formDialog?.open('category', null)">เพิ่มหมวดหมู่</UiButton>
      </UiEmpty>
    </div>

    <template v-else>
      <UiField v-if="status === 'ready'" v-slot="{ id }" class="phone-select" label="หมวดหมู่">
        <select :id="id" class="rbc-select" :value="selectedId" @change="select(($event.target as HTMLSelectElement).value)">
          <option :value="ALL">แบรนด์ทั้งหมด ({{ brands.length }})</option>
          <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }} ({{ brandCounts.get(category.id) ?? 0 }} แบรนด์){{ category.is_active ? "" : " · ปิดอยู่" }}</option>
        </select>
      </UiField>

      <div class="layout">
        <nav class="rbc-card list" aria-label="หมวดหมู่">
          <div class="rbc-card__head list__head"><h2 class="rbc-card__title">หมวดหมู่</h2><span v-if="status === 'ready'" class="rbc-hint rbc-num push">{{ categories.length }} รายการ</span></div>
          <div v-if="status === 'loading'" class="skeleton" aria-busy="true"><div v-for="index in 5" :key="index" class="rbc-sk" style="height: 40px" /></div>
          <template v-else>
            <div class="list__search rbc-inwrap"><v-icon icon="mdi-magnify" size="18" /><input v-model="categorySearch" class="rbc-input" type="search" placeholder="ค้นหาหมวดหมู่" aria-label="ค้นหาหมวดหมู่"></div>
            <ul>
              <li v-if="!categorySearch.trim()">
                <button type="button" class="item" :aria-current="isAll || undefined" @click="select(ALL)">
                  <EntityThumb icon="mdi-layers-outline" />
                  <span class="item__text"><b>แบรนด์ทั้งหมด</b><small>ดูทุกแบรนด์และหมวดที่อยู่</small></span>
                  <small class="rbc-num">{{ brands.length }}</small>
                </button>
              </li>
              <li v-for="category in visibleCategories" :key="category.id">
                <button type="button" :class="['item', !category.is_active && 'item--off']" :aria-current="category.id === selectedId || undefined" @click="select(category.id)">
                  <EntityThumb :src="category.image_url" :name="category.name" />
                  <span class="item__text"><b :title="category.name">{{ category.name }}</b><small class="rbc-num">ลำดับ {{ category.order ?? "–" }} · {{ brandCounts.get(category.id) ?? 0 }} แบรนด์</small></span>
                  <span v-if="!category.is_active" class="rbc-badge rbc-badge--sold rbc-badge--plain">ปิดอยู่</span>
                </button>
              </li>
              <li v-if="!visibleCategories.length && categorySearch.trim()" class="list__none">ไม่พบหมวดหมู่ "{{ categorySearch.trim() }}"</li>
            </ul>
          </template>
        </nav>

        <section class="rbc-card">
          <div v-if="status === 'loading'" class="skeleton" aria-busy="true"><div v-for="size in [60, 95, 90, 95, 88]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '28px' }" /></div>
          <template v-else>
            <div class="head">
              <template v-if="selected">
                <EntityThumb :src="selected.image_url" :name="selected.name" :size="48" />
                <div class="head__text">
                  <h2>{{ selected.name }}</h2>
                  <p class="rbc-num">/{{ selected.slug }} · ลำดับ {{ selected.order ?? "–" }} · อัปเดตล่าสุด {{ formatDateShort(selected.updated_at) }}<template v-if="productCounts[selected.id] !== undefined"> · สินค้า {{ formatMoney(productCounts[selected.id]) }} รายการ</template></p>
                </div>
                <div class="head__actions">
                  <UiSwitch :model-value="Boolean(selected.is_active)" on-text="เปิดใช้งาน" off-text="ปิดอยู่" :label="`เปิดใช้งานหมวดหมู่ ${selected.name}`" :disabled="savingId === selected.id" @update:model-value="toggleActive('category', selected, $event)" />
                  <UiButton size="sm" icon="mdi-pencil-outline" @click="formDialog?.open('category', selected)">แก้ไขหมวดหมู่</UiButton>
                  <UiButton class="delete" size="sm" variant="ghost" icon-only icon="mdi-trash-can-outline" :aria-label="`ลบหมวดหมู่ ${selected.name}`" @click="openUsagePrompt({ kind: 'category', action: 'delete', item: selected })" />
                </div>
              </template>
              <template v-else>
                <EntityThumb icon="mdi-layers-outline" :size="48" />
                <div class="head__text"><h2>แบรนด์ทั้งหมด</h2><p>แบรนด์หนึ่งอยู่ได้หลายหมวดหมู่ ชื่อเดียวกันอาจเป็นคนละรายการ ดูที่หมวดหมู่ของแต่ละแถว</p></div>
              </template>
            </div>

            <div class="tools">
              <h3>{{ isAll ? "แบรนด์" : "แบรนด์ในหมวดนี้" }} <span class="rbc-num">{{ rows.length }}</span></h3>
              <div v-if="rows.length" class="tools__search rbc-inwrap"><v-icon icon="mdi-magnify" size="18" /><input v-model="brandSearch" class="rbc-input" type="search" placeholder="ค้นหาแบรนด์" aria-label="ค้นหาแบรนด์"></div>
              <UiButton v-if="rows.length && categories.length" icon="mdi-plus" @click="addBrand">{{ isAll ? "เพิ่มแบรนด์" : "เพิ่มแบรนด์ในหมวดนี้" }}</UiButton>
            </div>

            <UiEmpty v-if="!rows.length" :title="isAll ? 'ยังไม่มีแบรนด์' : 'หมวดนี้ยังไม่มีแบรนด์'" text="สินค้าในหมวดจะเลือกแบรนด์ไม่ได้จนกว่าจะเพิ่มแบรนด์อย่างน้อย 1 รายการ">
              <UiButton v-if="categories.length" variant="primary" icon="mdi-plus" @click="addBrand">{{ isAll ? "เพิ่มแบรนด์" : "เพิ่มแบรนด์ในหมวดนี้" }}</UiButton>
            </UiEmpty>
            <UiEmpty v-else-if="!visibleRows.length" :title="`ไม่พบแบรนด์ &quot;${brandSearch.trim()}&quot;`" :text="isAll ? 'ลองค้นด้วยคำอื่น' : 'ลองค้นด้วยคำอื่น หรือดูในแบรนด์ทั้งหมด'">
              <UiButton @click="brandSearch = ''">ล้างคำค้นหา</UiButton>
            </UiEmpty>
            <table v-else class="rbc-t brands">
              <thead>
                <tr><th v-if="!isAll" scope="col">ลำดับ</th><th scope="col">แบรนด์</th><th scope="col" class="col-wide">ลิงก์หน้าเว็บ</th><th scope="col">{{ isAll ? "อยู่ในหมวดหมู่" : "อยู่ในหมวดอื่นด้วย" }}</th><th scope="col" class="col-wide">อัปเดตล่าสุด</th><th scope="col">สถานะ</th><th scope="col"><span class="rbc-sr">จัดการ</span></th></tr>
              </thead>
              <tbody>
                <tr v-for="row in visibleRows" :key="row.link && !isAll ? row.link.id : row.brand.id">
                  <td v-if="!isAll" class="cell-order rbc-num"><span class="cell-label">ลำดับ </span>{{ row.link?.order ?? "–" }}</td>
                  <td class="cell-name"><div><EntityThumb round :src="row.brand.image_url" :name="row.brand.name" :size="34" /><b :title="row.brand.name">{{ row.brand.name }}</b></div></td>
                  <td class="col-wide rbc-muted">{{ row.brand.slug }}</td>
                  <td class="cell-categories"><span v-if="row.otherCategories.length" class="tags"><span v-for="name in row.otherCategories" :key="name">{{ name }}</span></span><span v-else class="rbc-muted cell-none">{{ isAll ? "ไม่มีหมวดหมู่" : "–" }}</span></td>
                  <td class="col-wide rbc-muted rbc-num">{{ formatDateShort(row.brand.updated_at) }}</td>
                  <td class="cell-status">
                    <UiSwitch :model-value="Boolean(row.brand.is_active)" on-text="เปิด" off-text="ปิด" :label="`เปิดใช้งานแบรนด์ ${row.brand.name}`" :disabled="savingId === row.brand.id" @update:model-value="toggleActive('brand', row.brand, $event)" />
                    <small v-if="!isAll && row.brand.is_active && row.link?.is_active === false" class="rbc-hint">ปิดเฉพาะหมวดนี้ ปิดสวิตช์แล้วเปิดใหม่ จะเปิดให้ทุกหมวด</small>
                  </td>
                  <td class="cell-actions"><div>
                    <UiButton size="sm" variant="ghost" icon-only icon="mdi-pencil-outline" :aria-label="`แก้ไขแบรนด์ ${row.brand.name}`" @click="editBrand(row)" />
                    <UiButton class="delete" size="sm" variant="ghost" icon-only icon="mdi-trash-can-outline" :aria-label="`ลบแบรนด์ ${row.brand.name}`" @click="openUsagePrompt({ kind: 'brand', action: 'delete', item: row.brand })" />
                  </div></td>
                </tr>
              </tbody>
            </table>
          </template>
        </section>
      </div>
    </template>

    <EntityFormDialog ref="formDialog" :categories="categories" @saved="onSaved" />
    <ConfirmDialog :model-value="usageOpen" :title="usageCopy.title" :confirm-label="usageCopy.confirmLabel" :loading="usageSubmitting" @confirm="runUsageAction" @cancel="closeUsagePrompt">
      <UiNotice :tone="usageTone">{{ usageText }}</UiNotice>
      <p class="usage-effect">{{ usageCopy.effect }}</p>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: 16px; align-items: start; }
.push { margin-left: auto; }
.skeleton { display: grid; gap: 14px; padding: 20px; }
.phone-select { display: none; }

.list__head { padding: 12px 16px; }
.list__search { margin: 10px 12px 0; }
.list ul { display: grid; gap: 2px; margin: 0; padding: 6px; list-style: none; }
.list__none { padding: 20px 12px; color: var(--rbc-ink-3); text-align: center; overflow-wrap: anywhere; }
.item { position: relative; display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 10px; align-items: center; width: 100%; min-height: 56px; padding: 8px 10px; border: 0; border-radius: var(--rbc-r-md); background: none; text-align: left; cursor: pointer; }
.item:hover { background: var(--rbc-surface-2); }
.item[aria-current="true"] { background: var(--rbc-accent-tint); }
.item[aria-current="true"]::before { content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 3px; border-radius: 2px; background: var(--rbc-accent); }
.item b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; line-height: 1.4; }
.item small { font-size: 12.5px; color: var(--rbc-ink-3); }
.item--off b { color: var(--rbc-ink-2); }
.item__text { min-width: 0; }

.head { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 16px 20px; border-bottom: 1px solid var(--rbc-line); }
.head__text { flex: 1 1 240px; min-width: 0; }
.head h2 { font-size: 18px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.head p { font-size: 13px; color: var(--rbc-ink-3); overflow-wrap: anywhere; }
.head__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.delete { color: var(--rbc-danger-text); }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 20px; }
.tools h3 { margin-right: auto; font-size: 14px; font-weight: 600; }
.tools h3 span { font-weight: 400; color: var(--rbc-ink-3); }
.tools__search { flex: 1; min-width: 180px; max-width: 280px; }

.cell-order { width: 56px; color: var(--rbc-ink-2); }
.cell-label { display: none; }
.cell-name > div { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cell-name b { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.cell-status small { display: block; white-space: nowrap; }
.cell-actions > div { display: flex; justify-content: flex-end; }
.tags { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.tags span { padding: 1px 7px; border-radius: var(--rbc-r-sm); background: var(--rbc-surface-3); color: var(--rbc-ink-2); font-size: 12px; }
.usage-effect { margin-top: 14px; }

@media (max-width: 1340px) { .col-wide { display: none; } }
@media (max-width: 1240px) {
  .layout { grid-template-columns: 260px minmax(0, 1fr); }
  .cell-name b { max-width: 150px; }
}
/* แท็บเล็ก: รายการหมวดเป็นช่องเลือก ตารางแบรนด์จึงกว้างพอให้เห็นปุ่มแก้และลบ */
@media (max-width: 900px) {
  .phone-select { display: grid; margin-bottom: 12px; }
  .layout { grid-template-columns: minmax(0, 1fr); }
  .list { display: none; }
  .cell-actions :deep(.rbc-btn) { width: 44px; height: 44px; }
}
@media (max-width: 720px) {
  .head, .tools { padding: 12px 14px; }
  .head__actions { width: 100%; }
  .head__actions > :first-child { margin-right: auto; }
  .tools__search { order: 3; flex: 1 0 100%; max-width: none; }
  /* แถวตารางกลายเป็นการ์ด: ชื่อกับลำดับอยู่บน หมวดอื่นอยู่กลาง สวิตช์กับปุ่มอยู่ล่าง */
  .brands, .brands tbody { display: block; }
  .brands thead { display: none; }
  .brands tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; align-items: center; padding: 12px 8px 6px 14px; border-top: 1px solid var(--rbc-line); }
  .brands .col-wide { display: none; }
  .brands td { padding: 0; border: 0; background: none; }
  .cell-name { order: 1; min-width: 0; }
  .cell-name b { max-width: none; }
  .brands .cell-order { order: 2; width: auto; padding-right: 6px; font-size: 12.5px; }
  .cell-label { display: inline; }
  .cell-categories { order: 3; grid-column: 1 / -1; }
  .cell-categories:has(.cell-none) { display: none; }
  .cell-status { order: 4; }
  .cell-actions { order: 5; }
}
</style>
