<script setup lang="ts">
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import ProductStrip from "./ProductStrip.vue";
import { normalizeReservation, RESERVATION_LIMITS } from "~/composables/firestore/reservations";
import type { ProductRecord, ReservationRecord } from "~/composables/firestore/types";
import type { ReservationRecords } from "~/composables/useReservationRecords";
import { formatMoney } from "~/utils/format";
import { parsePriceInput } from "~/utils/productForm";
import { toDateKey } from "~/utils/salesPeriod";

const props = defineProps<{ reservations: ReservationRecords }>();
const emit = defineEmits<{ (e: "changed", id: string, patch: Partial<ProductRecord>): void }>();

const { setReserved, setActive } = useProductsFirestore();
const { saveReservationDetails } = useReservationsFirestore();
const toast = useAppToast();
const { warnFailed } = useReservationCleanupRetry();

const product = ref<ProductRecord | null>(null);
const isOpen = ref(false);
const isSaving = ref(false);
const isEditing = ref(false);
const depositError = ref("");
const failure = ref("");
const form = reactive({ customer_name: "", customer_phone: "", deposit_amount: "" as string | number, due_date: "", note: "" });

const record = computed(() => (isEditing.value ? props.reservations.find(product.value) : null));
/** มีข้อมูลผู้จองอยู่แต่ยังไม่เห็น ต้องไม่ให้บันทึกทับ */
const isRecordUnknown = computed(() =>
  isEditing.value && Boolean(product.value?.reservation_id) && !record.value && props.reservations.status.value !== "ready");

const fill = (source: ReservationRecord | null) => {
  form.customer_name = source?.customer_name ?? "";
  form.customer_phone = source?.customer_phone ?? "";
  form.deposit_amount = source?.deposit_amount ?? "";
  form.due_date = source?.due_date ?? "";
  form.note = source?.note ?? "";
};

const open = (target: ProductRecord) => {
  product.value = target;
  isEditing.value = target.status === "RESERVED";
  depositError.value = "";
  failure.value = "";
  fill(record.value);
  isOpen.value = true;
};

const retryLoad = async () => {
  await props.reservations.load();
  fill(record.value);
};

const phoneHint = computed(() => {
  const digits = form.customer_phone.replace(/\D/g, "").length;
  return form.customer_phone.trim() && (digits < 9 || digits > 10) ? "เบอร์โทรควรมี 9 ถึง 10 หลัก" : "";
});

const QUICK_DAYS = [3, 7, 14];
const setDueIn = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  form.due_date = toDateKey(date);
};

const isPermissionError = (error: unknown) =>
  (error as { code?: string })?.code === "permission-denied" || /insufficient permissions/i.test((error as Error)?.message ?? "");

const save = async (withDetails = true) => {
  const item = product.value;
  if (!item || isSaving.value || isRecordUnknown.value) return;

  const deposit = parsePriceInput(form.deposit_amount);
  const hasDeposit = String(form.deposit_amount ?? "").trim() !== "";
  depositError.value = withDetails && hasDeposit && (deposit === undefined || deposit < 0) ? "มัดจำต้องเป็นตัวเลข 0 หรือมากกว่า" : "";
  if (depositError.value) return;

  failure.value = "";
  isSaving.value = true;
  try {
    const details = withDetails ? normalizeReservation(form) : null;
    const previousId = item.reservation_id ?? null;
    const reservationId = isEditing.value
      ? await saveReservationDetails(item.id, form, previousId)
      : (await setReserved(item.id, details ?? undefined)).reservationId;

    if (previousId !== reservationId) props.reservations.remove(previousId);
    if (reservationId && details) {
      // วันที่มัดจำตอนขายมาจาก created_at จึงต้องตรงกับที่บันทึกจริง: เลขเดิมคือแก้ของเดิม เลขใหม่คือเพิ่งสร้าง
      const createdAt = reservationId === previousId ? props.reservations.records.value.get(reservationId)?.created_at : new Date();
      props.reservations.put({ id: reservationId, product_id: item.id, ...details, created_at: createdAt });
    }
    emit("changed", item.id, isEditing.value
      ? { reservation_id: reservationId }
      : { status: "RESERVED", reservation_id: reservationId, updated_at: new Date() });
    isOpen.value = false;
    toast.success(isEditing.value ? "บันทึกข้อมูลการจองแล้ว" : "จองสินค้าแล้ว");
  } catch (error) {
    console.error("บันทึกการจองไม่สำเร็จ", error);
    failure.value = isPermissionError(error) ? "details-refused" : toast.resolveErrorMessage(error, "บันทึกการจองไม่สำเร็จ");
  } finally {
    isSaving.value = false;
  }
};

// ----- ยกเลิกการจอง -----
const cancelTarget = ref<ProductRecord | null>(null);
const isConfirmOpen = ref(false);
const isCancelling = ref(false);
const cancelRecord = computed(() => props.reservations.find(cancelTarget.value));

const runCancel = async () => {
  const item = cancelTarget.value;
  if (!item || isCancelling.value) return;
  const reservationId = item.reservation_id;
  isCancelling.value = true;
  try {
    const { cleanup } = await setActive(item.id);
    emit("changed", item.id, { status: "ACTIVE", reservation_id: null, updated_at: new Date() });
    if (cleanup === "failed" && reservationId) warnFailed("ยกเลิกการจองแล้ว", reservationId);
    else {
      props.reservations.remove(reservationId);
      toast.success("ยกเลิกการจองแล้ว สินค้ากลับเป็นพร้อมขาย");
    }
    isOpen.value = false;
  } catch (error) {
    console.error("ยกเลิกการจองไม่สำเร็จ", error);
    toast.error(error, "ยกเลิกการจองไม่สำเร็จ");
  } finally {
    isCancelling.value = false;
    isConfirmOpen.value = false;
  }
};

/** ไม่มีข้อมูลผู้จองก็ไม่มีอะไรหาย จึงยกเลิกได้ทันที */
const cancel = (target: ProductRecord) => {
  cancelTarget.value = target;
  if (target.reservation_id) isConfirmOpen.value = true;
  else void runCancel();
};

defineExpose({ open, cancel });
</script>

<template>
  <UiDialog :model-value="isOpen" :title="isEditing ? 'ข้อมูลการจอง' : 'จองสินค้า'" form :busy="isSaving || isCancelling" initial-focus="input" @close="isOpen = false" @submit="save()">
    <template v-if="product">
      <ProductStrip :product="product"> · {{ formatMoney(product.sell_price) }} บาท</ProductStrip>

      <UiNotice v-if="failure === 'details-refused'" tone="danger">
        <b>ฐานข้อมูลยังไม่เปิดให้เก็บข้อมูลผู้จอง</b><br>
        {{ isEditing ? "ข้อความที่กรอกยังอยู่ในกล่องนี้ แจ้งผู้ดูแลระบบให้เปิดสิทธิ์ก่อน แล้วกดบันทึกอีกครั้ง" : "จองโดยไม่ใส่ข้อมูลไปก่อนได้ แล้วค่อยกรอกเพิ่มภายหลัง" }}
        <template v-if="!isEditing" #actions><UiButton size="sm" @click="save(false)">จองโดยไม่ใส่ข้อมูล</UiButton></template>
      </UiNotice>
      <UiNotice v-else-if="failure" tone="danger"><b>บันทึกการจองไม่สำเร็จ</b><br>{{ failure }}</UiNotice>

      <UiNotice v-if="isRecordUnknown" tone="danger">
        <b>{{ reservations.status.value === "loading" ? "กำลังโหลดข้อมูลผู้จอง" : "โหลดข้อมูลผู้จองไม่สำเร็จ" }}</b><br>แก้ไขได้เมื่อโหลดข้อมูลเดิมเสร็จ เพื่อไม่ให้บันทึกทับ
        <template #actions><UiButton size="sm" icon="mdi-refresh" :loading="reservations.status.value === 'loading'" @click="retryLoad">ลองใหม่</UiButton></template>
      </UiNotice>
      <template v-else>
        <UiNotice v-if="isEditing && !record" tone="warn"><b>ยังไม่มีข้อมูลผู้จอง</b><br>สินค้านี้ถูกตั้งเป็นจองไว้ก่อนหน้านี้ กรอกเพิ่มได้ที่นี่</UiNotice>
        <p v-else class="reserve-intro">กรอกเท่าที่มี เว้นว่างได้ทุกช่อง ข้อมูลนี้เห็นเฉพาะในระบบหลังบ้าน ไม่แสดงบนหน้าเว็บ</p>

        <div class="rbc-grid2">
          <UiField v-slot="{ id }" label="ชื่อผู้จอง">
            <input :id="id" v-model="form.customer_name" class="rbc-input" placeholder="เช่น คุณต้น" autocomplete="off" :maxlength="RESERVATION_LIMITS.customer_name">
          </UiField>
          <UiField label="เบอร์โทร" :hint="phoneHint">
            <template #default="{ id, describedBy }"><input :id="id" v-model="form.customer_phone" class="rbc-input rbc-num" type="tel" inputmode="tel" placeholder="08x-xxx-xxxx" autocomplete="off" :maxlength="RESERVATION_LIMITS.customer_phone" :aria-describedby="describedBy"></template>
            <template v-if="phoneHint" #hint><span class="rbc-text-warn">{{ phoneHint }}</span></template>
          </UiField>
          <UiField v-slot="{ id, describedBy, invalid }" label="มัดจำ (บาท)" hint="บันทึกไว้ดูเท่านั้น ไม่นับเป็นยอดขาย" :error="depositError">
            <div class="rbc-inwrap">
              <input :id="id" v-model="form.deposit_amount" class="rbc-input rbc-num reserve-deposit" type="number" inputmode="decimal" min="0" step="any" placeholder="0" :aria-invalid="invalid" :aria-describedby="describedBy">
              <span class="rbc-suffix">บาท</span>
            </div>
          </UiField>
          <UiField v-slot="{ id }" label="วันครบกำหนด">
            <input :id="id" v-model="form.due_date" class="rbc-input" type="date" :min="isEditing ? undefined : toDateKey(new Date())">
            <div class="rbc-quick">
              <UiButton v-for="days in QUICK_DAYS" :key="days" size="sm" @click="setDueIn(days)">อีก {{ days }} วัน</UiButton>
            </div>
          </UiField>
        </div>
        <UiField v-slot="{ id }" label="หมายเหตุ">
          <textarea :id="id" v-model="form.note" class="rbc-textarea" rows="2" placeholder="เช่น นัดรับหน้าร้านวันเสาร์" :maxlength="RESERVATION_LIMITS.note" />
        </UiField>
      </template>
    </template>
    <template #footer>
      <UiButton v-if="isEditing" class="rbc-grow rbc-text-danger" variant="ghost" :disabled="isSaving" @click="cancel(product!)">ยกเลิกการจอง</UiButton>
      <UiButton :disabled="isSaving" @click="isOpen = false">{{ isEditing ? "ปิด" : "ยกเลิก" }}</UiButton>
      <UiButton type="submit" variant="primary" :loading="isSaving" :disabled="isRecordUnknown" loading-text="กำลังบันทึก">{{ isEditing ? "บันทึกข้อมูลการจอง" : "บันทึกการจอง" }}</UiButton>
    </template>
  </UiDialog>

  <ConfirmDialog
    :model-value="isConfirmOpen"
    title="ยกเลิกการจอง?"
    confirm-label="ยกเลิกการจอง"
    :loading="isCancelling"
    @confirm="runCancel"
    @cancel="isConfirmOpen = false"
  >
    <b>{{ cancelTarget?.name }}</b> <span class="rbc-muted">({{ cancelTarget?.sku }})</span>
    <br>จะกลับเป็นสถานะ "พร้อมขาย" และข้อมูลผู้จอง<template v-if="cancelRecord?.deposit_amount">รวมถึงบันทึกมัดจำ <b>{{ formatMoney(cancelRecord.deposit_amount) }} บาท</b></template>{{ " " }}จะถูกลบ
  </ConfirmDialog>
</template>

<style scoped>
.reserve-intro { font-size: 13.5px; color: var(--rbc-ink-2); }
.reserve-deposit { padding-left: 12px; padding-right: 48px; }
</style>
