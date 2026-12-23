<script setup lang="ts">
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import ImagePickButton from "~/components/settings/ImagePickButton.vue";
import { formatDateShort } from "~/utils/format";
import { parsePriceInput, snapshotForm } from "~/utils/productForm";

/** ลำดับในรายการคือลำดับบนหน้าเว็บ ไม่ต้องเก็บเลขแยก */
type SiteImage = { id: string; image_url: string; active: boolean; file: File | null; preview_url: string };
type ListName = "banners" | "credits";

const BANNER_CONSTRAINT = { width: 1440, height: 800, maxSizeKB: 500, label: "1440 x 800 px" };
const CREDIT_CONSTRAINT = { width: 1200, height: 1200, maxSizeKB: 300, keepPng: true, label: "1200 x 1200 px" };
const TABS: { value: ListName; label: string }[] = [{ value: "banners", label: "แบนเนอร์" }, { value: "credits", label: "เครดิต" }];
const NOUN: Record<ListName, string> = { banners: "แบนเนอร์", credits: "เครดิต" };
const ID_PREFIX: Record<ListName, string> = { banners: "banner", credits: "credit" };

const { getSiteSettings, updateSiteSettings } = useSiteSettingsFirestore();
const appToast = useAppToast();

const loading = ref(true);
// บันทึกได้เฉพาะหลังโหลดสำเร็จเท่านั้น ฟอร์มว่างจากการโหลดพลาดจะไปลบแบนเนอร์และเครดิตทั้งหมด
const isLoaded = ref(false);
const loadError = ref("");
const saving = ref(false);
const activeTab = ref<ListName>("banners");
const autoSlideSec = ref<number | string>(5);
const autoSlideError = ref("");
const updatedAt = shallowRef<unknown>(null);
const lists = reactive<Record<ListName, SiteImage[]>>({ banners: [], credits: [] });

const savedSnapshot = ref("");
const savedItems = ref(new Map<string, string>());

const snapshotItem = ({ id, image_url, active, file }: SiteImage) => snapshotForm({ id, image_url, active, file });
const takeSnapshot = () => snapshotForm({ autoSlide: autoSlideSec.value, banners: lists.banners.map(snapshotItem), credits: lists.credits.map(snapshotItem) });
const isDirty = computed(() => isLoaded.value && takeSnapshot() !== savedSnapshot.value);
const isItemChanged = (list: ListName, item: SiteImage) => savedItems.value.get(`${list}:${item.id}`) !== snapshotItem(item);
const { leaveDialogOpen, settleLeave } = useUnsavedChangesGuard(() => isDirty.value);

const revokePreview = (item?: SiteImage) => {
  if (item?.preview_url.startsWith("blob:")) URL.revokeObjectURL(item.preview_url);
};
const releaseAll = () => [...lists.banners, ...lists.credits].forEach(revokePreview);

const unusedId = (list: ListName, used: Set<string>, start: number) => {
  let number = start;
  while (used.has(`${ID_PREFIX[list]}-${number}`)) number += 1;
  return `${ID_PREFIX[list]}-${number}`;
};

// หน้าเดิมเคยสร้าง id ซ้ำได้ ตัวที่ซ้ำได้ id ใหม่ ส่วนรูปยังชี้ไฟล์เดิม
const toItems = (list: ListName, records: { id: string; image_url: string; active?: boolean }[]): SiteImage[] => {
  const known = new Set(records.map((record) => record.id));
  const seen = new Set<string>();
  return records.map((record, index) => {
    const id = record.id && !seen.has(record.id) ? record.id : unusedId(list, known, index + 1);
    known.add(id);
    seen.add(id);
    return toItem(id, record);
  });
};
const toItem = (id: string, record: { image_url: string; active?: boolean }): SiteImage => ({
  id,
  image_url: record.image_url ?? "",
  active: record.active !== false,
  file: null,
  preview_url: record.image_url ?? "",
});

const loadSettings = async () => {
  loading.value = true;
  isLoaded.value = false;
  loadError.value = "";
  autoSlideError.value = "";
  try {
    const settings = await getSiteSettings();
    releaseAll();
    autoSlideSec.value = Number(settings.banner_auto_slide_sec ?? 5);
    updatedAt.value = settings.updated_at ?? null;
    lists.banners = toItems("banners", settings.banners);
    lists.credits = toItems("credits", settings.credits);
    savedSnapshot.value = takeSnapshot();
    savedItems.value = new Map(TABS.flatMap(({ value }) => lists[value].map((item) => [`${value}:${item.id}`, snapshotItem(item)] as const)));
    isLoaded.value = true;
  } catch (error) {
    console.error("โหลดการตั้งค่าหน้าเว็บไม่สำเร็จ", error);
    loadError.value = appToast.resolveErrorMessage(error, "โหลดการตั้งค่าหน้าเว็บไม่สำเร็จ");
  } finally {
    loading.value = false;
  }
};

const setFile = (item: SiteImage, file: File) => {
  revokePreview(item);
  item.file = file;
  item.preview_url = URL.createObjectURL(file);
};

const listArea = ref<HTMLElement | null>(null);

/** รูปถูกเก็บแยกโฟลเดอร์ตาม id จึงต้องไม่ใช้เลขซ้ำกับรายการที่เหลืออยู่ */
const addItem = async (list: ListName) => {
  const used = new Set(lists[list].map((item) => item.id));
  lists[list].push({ id: unusedId(list, used, lists[list].length + 1), image_url: "", active: true, file: null, preview_url: "" });
  await nextTick();
  listArea.value?.querySelector<HTMLElement>("li:last-child input[type=file]")?.focus();
};

const removeItem = (list: ListName, index: number) => {
  const [removed] = lists[list].splice(index, 1);
  revokePreview(removed);
};

const moveItem = (list: ListName, from: number, to: number) => {
  const target = Math.min(Math.max(to, 0), lists[list].length - 1);
  if (target === from) return;
  lists[list].splice(target, 0, ...lists[list].splice(from, 1));
};
const onOrderInput = (list: ListName, index: number, event: Event) => {
  const input = event.target as HTMLInputElement;
  const position = Math.trunc(Number(input.value));
  if (input.value.trim() && Number.isFinite(position)) moveItem(list, index, position - 1);
  // เลขที่ใช้ไม่ได้หรือเกินจำนวน ให้ช่องกลับมาตรงกับลำดับจริง
  void nextTick(() => { input.value = String(lists[list].findIndex((item) => item.id === input.dataset.id) + 1); });
};

const onSave = async () => {
  if (!isLoaded.value || saving.value) return;

  const seconds = parsePriceInput(autoSlideSec.value);
  if (seconds === undefined || seconds < 1) {
    autoSlideError.value = "กรุณาใส่จำนวนวินาที ตั้งแต่ 1 ขึ้นไป";
    activeTab.value = "banners";
    await nextTick();
    document.getElementById("auto-slide")?.focus();
    return;
  }

  saving.value = true;
  try {
    const toPayload = (item: SiteImage, index: number) => ({ id: item.id, image_url: item.file ? undefined : item.image_url, file: item.file, order: index + 1 });
    await updateSiteSettings({
      banner_auto_slide_sec: seconds,
      banners: lists.banners.map((item, index) => ({ ...toPayload(item, index), active: item.active })),
      credits: lists.credits.map(toPayload),
    });
    appToast.success("บันทึกการเปลี่ยนแปลงแล้ว");
    await loadSettings();
  } catch (error) {
    console.error("บันทึกการตั้งค่าหน้าเว็บไม่สำเร็จ", error);
    appToast.error(error, "บันทึกการตั้งค่าหน้าเว็บไม่สำเร็จ");
  } finally {
    saving.value = false;
  }
};

onMounted(loadSettings);
onBeforeUnmount(releaseAll);
</script>

<template>
  <div class="settings">
    <TopbarTeleport to="#rbc-topbar-subtitle"><span v-if="isLoaded" class="rbc-num">{{ lists.banners.length }} แบนเนอร์ · {{ lists.credits.length }} เครดิต</span></TopbarTeleport>

    <div v-if="loadError && !loading" class="rbc-card">
      <LoadError title="โหลดการตั้งค่าหน้าเว็บไม่สำเร็จ" :message="`${loadError} ปุ่มบันทึกถูกปิดไว้จนกว่าจะโหลดสำเร็จ เพื่อไม่ให้แบนเนอร์เดิมหาย`" @retry="loadSettings" />
    </div>
    <div v-else-if="!isLoaded" class="rbc-card skeleton" aria-busy="true" aria-label="กำลังโหลดการตั้งค่าหน้าเว็บ">
      <div v-for="index in 3" :key="index"><div class="rbc-sk skeleton__image" /><div class="skeleton__text"><div class="rbc-sk" style="width: 40%" /><div class="rbc-sk" style="width: 70%" /></div></div>
    </div>

    <template v-else>
      <div class="rbc-tabs" role="group" aria-label="ส่วนของหน้าเว็บ">
        <button v-for="tab in TABS" :key="tab.value" type="button" class="rbc-tab" :aria-pressed="activeTab === tab.value" @click="activeTab = tab.value">{{ tab.label }}<span class="rbc-n">{{ lists[tab.value].length }}</span></button>
      </div>

      <section ref="listArea" class="rbc-card">
        <template v-if="activeTab === 'banners'">
          <div class="slide">
            <label for="auto-slide">เลื่อนแบนเนอร์อัตโนมัติทุก</label>
            <div :class="['rbc-field slide__field', autoSlideError && 'rbc-err']"><div class="rbc-inwrap">
              <input id="auto-slide" v-model="autoSlideSec" class="rbc-input rbc-num" type="number" inputmode="numeric" min="1" aria-describedby="auto-slide-note" :aria-invalid="Boolean(autoSlideError)" @input="autoSlideError = ''">
              <span class="rbc-suffix">วินาที</span>
            </div></div>
            <span id="auto-slide-note" :class="autoSlideError ? 'rbc-errmsg' : 'rbc-hint'" :role="autoSlideError ? 'alert' : undefined">{{ autoSlideError || "แนะนำ 3 ถึง 8 วินาที" }}</span>
          </div>
          <div class="section-head">
            <div><h2>แบนเนอร์หน้าแรก</h2><p class="rbc-hint">1440 x 800 px · JPG, PNG หรือ WebP · ระบบย่อให้ไม่เกิน 500 KB</p></div>
            <UiButton v-if="lists.banners.length" icon="mdi-plus" :disabled="saving" @click="addItem('banners')">เพิ่มแบนเนอร์</UiButton>
          </div>
          <UiEmpty v-if="!lists.banners.length" icon="mdi-image-area" title="ยังไม่มีแบนเนอร์" text="หน้าแรกของเว็บจะไม่มีภาพหลักจนกว่าจะเพิ่มแบนเนอร์อย่างน้อย 1 รูป">
            <UiButton icon="mdi-plus" @click="addItem('banners')">เพิ่มแบนเนอร์</UiButton>
          </UiEmpty>
        </template>
        <template v-else>
          <div class="section-head">
            <div><h2>เครดิต</h2><p class="rbc-hint">แสดงใต้หมวดหมู่บนหน้าแรก · 1200 x 1200 px · JPG, PNG หรือ WebP</p></div>
            <UiButton v-if="lists.credits.length" icon="mdi-plus" :disabled="saving" @click="addItem('credits')">เพิ่มเครดิต</UiButton>
          </div>
          <UiEmpty v-if="!lists.credits.length" icon="mdi-image-multiple-outline" title="ยังไม่มีเครดิต" text="เพิ่มภาพรีวิวหรือเครดิตจากลูกค้า เพื่อแสดงใต้หมวดหมู่บนหน้าแรก">
            <UiButton icon="mdi-plus" @click="addItem('credits')">เพิ่มเครดิต</UiButton>
          </UiEmpty>
        </template>

        <ul v-if="lists[activeTab].length" :class="activeTab">
          <li v-for="(item, index) in lists[activeTab]" :key="`${activeTab}-${item.id}`" :class="!item.active && 'is-hidden'">
            <div class="image">
              <img v-if="item.preview_url" :src="item.preview_url" :alt="`${NOUN[activeTab]} ${index + 1}`">
              <span v-else><v-icon icon="mdi-image-outline" size="26" />ยังไม่มีรูป</span>
            </div>
            <div class="info">
              <h3>{{ NOUN[activeTab] }} {{ index + 1 }}
                <span v-if="activeTab === 'banners'" :class="['rbc-badge rbc-badge--plain', item.active ? 'rbc-badge--ok' : 'rbc-badge--sold']">{{ item.active ? "แสดงบนหน้าเว็บ" : "ซ่อนอยู่" }}</span>
                <span v-if="!item.preview_url" class="rbc-badge rbc-badge--plain rbc-badge--warn">เลือกรูปก่อน ไม่งั้นจะไม่ถูกบันทึก</span>
                <span v-else-if="isItemChanged(activeTab, item)" class="rbc-badge rbc-badge--plain rbc-badge--warn">ยังไม่บันทึก</span>
              </h3>
              <div class="controls">
                <label class="order">ลำดับ<input class="rbc-input rbc-num" type="number" inputmode="numeric" min="1" :max="lists[activeTab].length" :value="index + 1" :data-id="item.id" :disabled="saving" @change="onOrderInput(activeTab, index, $event)"></label>
                <UiSwitch v-if="activeTab === 'banners'" v-model="item.active" on-text="เปิดแสดง" off-text="ซ่อน" :label="`แสดงแบนเนอร์ ${index + 1} บนหน้าเว็บ`" :disabled="saving" />
                <ImagePickButton :label="`${item.preview_url ? 'เปลี่ยน' : 'เลือก'}รูป${NOUN[activeTab]} ${index + 1}`" :text="item.preview_url ? 'เปลี่ยนรูป' : 'เลือกรูป'" :constraint="activeTab === 'banners' ? BANNER_CONSTRAINT : CREDIT_CONSTRAINT" :disabled="saving" @picked="setFile(item, $event)" />
              </div>
            </div>
            <div class="tools">
              <UiButton size="sm" variant="ghost" icon-only icon="mdi-arrow-up" :aria-label="`เลื่อน${NOUN[activeTab]} ${index + 1} ขึ้น`" :disabled="index === 0 || saving" @click="moveItem(activeTab, index, index - 1)" />
              <UiButton size="sm" variant="ghost" icon-only icon="mdi-arrow-down" :aria-label="`เลื่อน${NOUN[activeTab]} ${index + 1} ลง`" :disabled="index === lists[activeTab].length - 1 || saving" @click="moveItem(activeTab, index, index + 1)" />
              <UiButton class="delete" size="sm" variant="ghost" icon-only icon="mdi-trash-can-outline" :aria-label="`ลบ${NOUN[activeTab]} ${index + 1}`" :disabled="saving" @click="removeItem(activeTab, index)" />
            </div>
          </li>
        </ul>
      </section>
    </template>

    <UiSaveBar>
      <template #status>
        <span v-if="isDirty" class="is-dirty"><v-icon icon="mdi-alert-outline" size="17" />มีการแก้ไขที่ยังไม่ได้บันทึก</span>
        <span v-else-if="isLoaded && updatedAt">บันทึกล่าสุด {{ formatDateShort(updatedAt) }}</span>
      </template>
      <UiButton :disabled="!isDirty || saving" @click="loadSettings">ยกเลิกการแก้ไข</UiButton>
      <UiButton variant="primary" :disabled="!isDirty" :loading="saving" loading-text="กำลังบันทึก" @click="onSave">บันทึกการเปลี่ยนแปลง</UiButton>
    </UiSaveBar>

    <ConfirmDialog
      :model-value="leaveDialogOpen"
      title="ออกโดยไม่บันทึก?"
      text="การตั้งค่าที่แก้ไว้ยังไม่ได้บันทึก ถ้าออกตอนนี้ข้อมูลจะหายไป"
      confirm-label="ออกโดยไม่บันทึก"
      cancel-label="อยู่หน้านี้ต่อ"
      @confirm="settleLeave(true)"
      @cancel="settleLeave(false)"
    />
  </div>
</template>

<style scoped>
.settings { flex: 1; display: flex; flex-direction: column; }
.settings > :not(.rbc-savebar) { width: 100%; max-width: 1124px; }
.settings > .rbc-savebar { margin-top: auto; }
.settings > .rbc-card { margin-bottom: 20px; }
.settings > .rbc-tabs { margin-bottom: 14px; }
.skeleton { display: grid; gap: 16px; padding: 20px; }
.skeleton > div { display: flex; gap: 16px; }
.skeleton__image { flex: none; width: 270px; height: 150px; }
.skeleton__text { flex: 1; display: grid; gap: 10px; align-content: start; }

.slide { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 14px 20px; border-bottom: 1px solid var(--rbc-line); }
.slide label { font-weight: 500; }
.slide__field { width: 130px; }
.slide .rbc-input { padding-left: 12px; padding-right: 56px; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--rbc-line); }
.section-head h2 { font-size: 16px; font-weight: 600; }

.banners, .credits { margin: 0; padding: 0; list-style: none; }
.image { display: grid; place-items: center; overflow: hidden; border-radius: var(--rbc-r-sm); background: var(--rbc-photo-bg); color: var(--rbc-ink-2); font-size: 12.5px; }
.image img { width: 100%; height: 100%; object-fit: cover; }
.image span { display: grid; justify-items: center; gap: 4px; }
.is-hidden .image { opacity: .55; }
.info h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-top: 12px; }
.order { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 500; color: var(--rbc-ink-2); }
.order input { width: 64px; }
.tools { display: flex; align-items: center; }
.delete { color: var(--rbc-danger-text); }

.banners li { display: grid; grid-template-columns: 270px minmax(0, 1fr) auto; gap: 18px; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--rbc-line); }
.banners li:last-child { border-bottom: 0; }
.banners .image { aspect-ratio: 1440 / 800; }

.credits { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; padding: 20px; }
.credits li { display: flex; flex-direction: column; gap: 10px; padding: 10px; border: 1px solid var(--rbc-line); border-radius: var(--rbc-r-md); }
.credits .image { aspect-ratio: 1; }
.credits .image img { object-fit: contain; }
.credits .controls { justify-content: space-between; gap: 8px; }
.credits .tools { margin-top: auto; border-top: 1px solid var(--rbc-line); padding-top: 6px; }
.tools .delete { margin-left: auto; }

@media (max-width: 1100px) { .banners li { grid-template-columns: 200px minmax(0, 1fr) auto; gap: 14px; } }
@media (max-width: 720px) {
  .skeleton__image { width: 120px; height: 70px; }
  .slide, .section-head { padding: 12px 14px; }
  .section-head .rbc-btn { flex: 1 0 100%; }
  .banners li { grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px; }
  .credits { grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px; }
}
</style>
