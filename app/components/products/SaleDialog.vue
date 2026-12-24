<script setup lang="ts">
import PaymentRows from "~/components/payments/PaymentRows.vue";
import SlipUploadActions from "~/components/payments/SlipUploadActions.vue";
import SlipUploadStatus from "~/components/payments/SlipUploadStatus.vue";
import ProductStrip from "./ProductStrip.vue";
import type { OrderPaymentInput, ProductRecord, SavePaymentSlipsInput } from "~/composables/firestore/types";
import type { ReservationRecords } from "~/composables/useReservationRecords";
import { parsePriceInput } from "~/utils/productForm";
import { formatDateShort, formatMoney, formatSigned } from "~/utils/format";
import { buildDepositRows, matchSavedSale, newPaymentRow, summarizeSavedPayments } from "~/utils/paymentForm";
import { buildSaleSummary } from "~/utils/saleSummary";
import { PAYMENT_METHOD_LABELS, toSatang } from "~/utils/payments";
import { toDateKey, toLocalDate } from "~/utils/salesPeriod";

const props = defineProps<{ reservations: ReservationRecords }>();
const emit = defineEmits<{ (e: "changed", id: string, patch: Partial<ProductRecord>): void }>();

// ร้านปิดดีลในแชต รายการเก่าที่เป็นช่องทางอื่นยังแสดงและอยู่ใน CSV ตามเดิม
const SALE_CHANNELS = ["LINE", "Facebook", "หน้าร้าน", "อื่นๆ"];

const { confirmSale, getOrder } = useOrdersFirestore();
const { releaseReservation } = useReservationsFirestore();
const toast = useAppToast();
const { warnFailed } = useReservationCleanupRetry();
const { copy: copySummary } = useSaleSummaryCopy();

const product = ref<ProductRecord | null>(null);
const isOpen = ref(false);
const isSaving = ref(false);
const form = reactive({ price: "" as string | number, date: "", channel: "" });
const errors = reactive({ price: "", date: "", channel: "" });

/** มือถือย่อวันที่ขายเหลือบรรทัดเดียว ช่องทางขายจะได้อยู่ในจอแรก */
const isDateOpen = ref(false);
const openDate = async () => {
  isDateOpen.value = true;
  await nextTick();
  panel.value?.querySelector<HTMLElement>(".sale-date input")?.focus();
};
const dateText = computed(() => `${form.date === toDateKey(new Date()) ? "ขายวันนี้" : "ขาย"} ${formatDateShort(form.date)}`);

const bankAccounts = useBankAccountList();
const soldPrice = computed(() => {
  const price = parsePriceInput(form.price);
  return price !== undefined && price >= 0 ? price : undefined;
});
// โหลดตั้งแต่เปิดหน้าสินค้า กดขายสองครั้งติดกันแล้วบัญชีต้องพร้อม
onMounted(() => { void bankAccounts.load(); });
const payments = usePaymentForm(bankAccounts, { price: () => soldPrice.value, baseDate: () => form.date });
const upload = useSlipUpload();
const isUploadStep = ref(false);
const savedText = ref("");

/** กดซ้ำหลังเน็ตหลุดต้องใช้เลขเดิม จะได้รู้ว่าเป็นการขายเดิม */
let saleKey = "";
/** สินค้าที่กดบันทึกแล้วยังไม่รู้ผล ปิดกล่องแล้วเปิดใหม่ก็ยังต้องใช้เลขเดิม */
const unsettledKeys = new Map<string, string>();
/** ข้อความของการกดครั้งก่อนต้องไม่ค้างอยู่คู่กับผลของครั้งใหม่ */
let hideLastError = () => {};

const isReserved = computed(() => product.value?.status === "RESERVED");
const reservation = computed(() => props.reservations.find(product.value));

/** จากการจองใช้แค่ยอดมัดจำกับวันที่ ชื่อ เบอร์ และหมายเหตุต้องไม่ไปอยู่ในรายการขาย */
const fillPayments = () => {
  const reservedAt = toLocalDate(reservation.value?.created_at);
  const depositRows = buildDepositRows(reservation.value?.deposit_amount, product.value?.sell_price, reservedAt ? toDateKey(reservedAt) : "");
  payments.reset(depositRows ?? [newPaymentRow()], Boolean(depositRows));
};
// ข้อมูลผู้จองอาจโหลดเสร็จหลังเปิดกล่อง เติมให้เฉพาะเมื่อยังไม่ได้แก้อะไร
watch(reservation, () => {
  if (isOpen.value && !isSaving.value && !isUploadStep.value && payments.isUntouched()) fillPayments();
});

const open = (target: ProductRecord) => {
  product.value = target;
  saleKey = unsettledKeys.get(target.id) ?? crypto.randomUUID();
  form.price = typeof target.sell_price === "number" ? String(target.sell_price) : "";
  form.date = toDateKey(new Date());
  form.channel = "";
  Object.assign(errors, { price: "", date: "", channel: "" });
  isUploadStep.value = false;
  isDateOpen.value = false;
  fillPayments();
  void bankAccounts.load();
  isOpen.value = true;
};
const onClosed = () => {
  // เปิดกล่องใหม่ระหว่างที่กล่องเดิมกำลังปิด ห้ามล้างของที่เพิ่งกรอก
  if (!isOpen.value) payments.reset();
};
const close = () => {
  if (isUploadStep.value) upload.later();
  else isOpen.value = false;
};
defineExpose({ open });

const priceNote = computed<{ text: string; isWarning: boolean } | null>(() => {
  const price = soldPrice.value;
  const item = product.value;
  if (!item || price === undefined) return null;
  if (price === 0) return { text: "ราคา 0 บาท ตรวจสอบอีกครั้งก่อนบันทึก", isWarning: true };
  // ไม่แสดงตัวเลขต้นทุน เพราะลูกค้าอาจเห็นหน้าจออยู่
  if (typeof item.cost_price === "number" && price < item.cost_price) {
    return { text: "ต่ำกว่าราคาทุน ตรวจสอบราคาอีกครั้งก่อนบันทึก", isWarning: true };
  }
  if (typeof item.sell_price !== "number") return null;
  if (item.sell_price > 0 && price >= item.sell_price * 5) return { text: "สูงกว่าราคาตั้งเกิน 5 เท่า ตรวจว่าใส่ 0 เกินหรือไม่", isWarning: true };
  const difference = price - item.sell_price;
  return { text: difference ? `ต่างจากราคาตั้ง ${formatSigned(difference)} บาท` : "เท่ากับราคาตั้ง", isWarning: false };
});

const parseSoldDate = (key: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  // เที่ยงวัน กันวันที่เลื่อนเมื่อแปลง time zone
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
};

const validate = () => {
  errors.price = soldPrice.value === undefined ? "กรุณากรอกราคาที่ขายได้จริง"
    : Number.isSafeInteger(toSatang(soldPrice.value)) ? "" : "ราคาสูงเกินกว่าที่ระบบรับได้ ตรวจว่าใส่ 0 เกินหรือไม่";
  // วันที่ในอนาคตทำให้ยอดไปโผล่ในเดือนที่ยังมาไม่ถึง
  errors.date = !parseSoldDate(form.date) ? "กรุณาเลือกวันที่ขาย" : form.date > toDateKey(new Date()) ? "วันที่ขายต้องไม่เกินวันนี้" : "";
  if (errors.date) isDateOpen.value = true;
  errors.channel = form.channel ? "" : "กรุณาเลือกช่องทางขาย";
  const arePaymentsValid = payments.validate();
  return !errors.price && !errors.date && !errors.channel && arePaymentsValid;
};

// แก้ช่องไหนแล้ว ข้อผิดพลาดเดิมของช่องนั้นต้องหาย ไม่อย่างนั้นจะบังคำเตือนราคาต่ำกว่าทุน
watch(() => form.price, () => { errors.price = ""; });
watch(() => form.date, () => { errors.date = ""; });

const panel = ref<HTMLElement | null>(null);
// พิมพ์ราคาใหม่ทับราคาตั้งได้เลย ไม่ต้องลบก่อน
const selectPrice = (event: FocusEvent) => (event.target as HTMLInputElement).select();

const focusError = async () => {
  await nextTick();
  const field = panel.value?.querySelector<HTMLElement>(".rbc-err input, .rbc-err select, .rbc-err button, [data-pay-error]");
  field?.focus();
  field?.scrollIntoView({ block: "center" });
};

type Sale = {
  price: number; soldAt: unknown; channel: string; previousStatus: ProductRecord["status"];
  payments: OrderPaymentInput[]; rev: number; slips: SavePaymentSlipsInput["slips"];
  /** บันทึกไว้แล้วตั้งแต่ครั้งแรก และไม่ตรงกับที่กดครั้งนี้ทั้งหมด */
  first?: { isSame: boolean; skippedSlips: number };
};
const CANCELLED_SALE = "Order id already exists with non-confirmed state";

/** กดครั้งก่อนบันทึกไปแล้วแต่คำตอบหาย ฟอร์มอาจถูกแก้หลังจากนั้น จึงใช้ค่าที่บันทึกไว้จริงทั้งหมด */
const readSavedSale = async (orderId: string, sent: Parameters<typeof matchSavedSale>[0]): Promise<Sale> => {
  const saved = await getOrder(orderId);
  if (saved.status !== "CONFIRMED") throw new Error(CANCELLED_SALE);
  const { isSame, slips, skippedSlips } = matchSavedSale(sent, saved);
  return {
    price: saved.sold_price ?? 0,
    soldAt: saved.sold_at,
    channel: saved.sold_channel ?? "",
    previousStatus: saved.previous_product_status ?? "ACTIVE",
    payments: saved.payments ?? [],
    rev: saved.payments_rev ?? 0,
    slips,
    first: isSame && !skippedSlips ? undefined : { isSame, skippedSlips },
  };
};

const firstSaveText = (name: string, { price, first }: Sale, missingSlips: number) => [
  `การขาย ${name} บันทึกสำเร็จตั้งแต่กดครั้งแรก (ราคา ${formatMoney(price)} บาท)`,
  first?.isSame ? "" : "ที่แก้หลังจากนั้นไม่ได้บันทึก ตรวจที่หน้ารายงาน",
  missingSlips ? `สลิป ${missingSlips} รูปยังไม่ได้แนบ แนบได้ที่หน้ารายงาน` : "",
].filter(Boolean).join("<br>");

const save = async () => {
  const item = product.value;
  // หลังบันทึกแล้วกล่องเหลือแค่อัปโหลดสลิปหรือกำลังปิด กด Enter ต้องไม่บันทึกการขายซ้ำ
  if (!isOpen.value || isSaving.value || isUploadStep.value || !item) return;
  if (!validate()) {
    await focusError();
    return;
  }

  const reservationId = item.reservation_id;
  hideLastError();
  isSaving.value = true;
  try {
    await payments.waitForAccounts();
    // ระหว่างรอยังพิมพ์แก้ได้
    if (!validate()) {
      await focusError();
      return;
    }
    const sent = { price: soldPrice.value!, soldAt: parseSoldDate(form.date)!, channel: form.channel, payments: payments.toInputs(), slips: payments.slipChanges() };
    unsettledKeys.set(item.id, saleKey);
    const result = await confirmSale({
      productId: item.id, sold_price: sent.price, sold_at: sent.soldAt, sold_channel: sent.channel, payments: sent.payments, idempotencyKey: saleKey,
    });
    let sale: Sale = { ...sent, previousStatus: item.status ?? "ACTIVE", rev: 1 };
    let isCleanupFailed = result.cleanup === "failed" && Boolean(reservationId);
    if (!result.applied) {
      try {
        sale = await readSavedSale(result.orderId, sent);
      } catch (error) {
        if ((error as Error)?.message === CANCELLED_SALE) throw error;
        console.error("โหลดการขายที่บันทึกไว้แล้วไม่สำเร็จ", error);
        hideLastError = toast.warning("การขายนี้บันทึกแล้ว แต่ยังเปิดดูข้อมูลไม่ได้<br>ตรวจอินเทอร์เน็ต แล้วกด “บันทึกการขาย” อีกครั้ง ระบบจะไม่บันทึกซ้ำ");
        return;
      }
      // ครั้งที่บันทึกสำเร็จหยุดก่อนถึงขั้นลบข้อมูลผู้จอง
      if (reservationId) {
        await releaseReservation(reservationId).catch((error) => {
          console.error("ลบข้อมูลผู้จองไม่สำเร็จ", error);
          isCleanupFailed = true;
        });
      }
    }
    unsettledKeys.delete(item.id);
    const { payments: received, slips } = sale;
    const summary = summarizeSavedPayments(received, bankAccounts.accounts.value);
    payments.remember(received);
    emit("changed", item.id, {
      last_status_before_sold: sale.previousStatus,
      status: "SOLD",
      sold_ref: result.orderId,
      sold_price: sale.price,
      sold_at: sale.soldAt,
      sold_channel: sale.channel,
      reservation_id: null,
      updated_at: new Date(),
    });
    savedText.value = summary ? `บันทึกการขายแล้ว · ${summary}` : "บันทึกการขายแล้ว";
    if (!isCleanupFailed) props.reservations.remove(reservationId);

    const summaryText = buildSaleSummary({ name: item.name, sku: item.sku, price: sale.price, soldAt: sale.soldAt, payments: received });
    const copyAction = summaryText ? { label: "คัดลอกสรุป", run: () => { void copySummary(summaryText, "คัดลอกสรุป"); } } : undefined;

    /** isSlipSaved: undefined = ไม่ได้แนบสลิป */
    const finish = (isSlipSaved?: boolean) => {
      isOpen.value = false;
      if (isCleanupFailed) warnFailed("บันทึกการขายแล้ว", reservationId!);
      if (sale.first) toast.warning(firstSaveText(item.name, sale, sale.first.skippedSlips + (isSlipSaved === false ? slips.length : 0)));
      else if (isSlipSaved === false) toast.success("บันทึกการขายแล้ว ยังไม่มีสลิป แนบทีหลังได้ที่หน้ารายงาน", copyAction);
      else if (!isCleanupFailed) toast.success(`${savedText.value}${isSlipSaved ? " · แนบสลิปแล้ว" : ""}`, copyAction);
    };
    if (!slips.length) {
      finish();
      return;
    }
    isUploadStep.value = true;
    upload.start({
      orderId: result.orderId,
      expectedRev: sale.rev,
      slips,
      items: slips.map(({ paymentId }) => {
        const payment = received.find(({ id }) => id === paymentId)!;
        return { paymentId, url: payments.rows.value.find(({ id }) => id === paymentId)?.slipUrl ?? "", text: `${PAYMENT_METHOD_LABELS[payment.method]} ${formatMoney(payment.amount)} บาท` };
      }),
      onSaved: () => undefined,
      onDone: finish,
    });
  } catch (error) {
    console.error("บันทึกการขายไม่สำเร็จ", error);
    // เลขเดิมใช้ไม่ได้อีก กดบันทึกครั้งต่อไปต้องเป็นการขายใหม่
    if ((error as Error)?.message === CANCELLED_SALE) {
      saleKey = crypto.randomUUID();
      unsettledKeys.delete(item.id);
    }
    hideLastError = toast.error(error, "บันทึกการขายไม่สำเร็จ");
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <UiDialog :model-value="isOpen" :title="isUploadStep ? 'บันทึกการขายแล้ว' : 'บันทึกการขาย'" form :busy="isSaving || upload.status.value === 'uploading'" initial-focus="input" @close="close" @closed="onClosed" @submit="save">
    <SlipUploadStatus v-if="isUploadStep" :upload="upload" :text="savedText" safe-text="การขายและยอดขายไม่ได้รับผลกระทบ" />
    <div v-else-if="product" ref="panel" class="rbc-stack sale">
      <ProductStrip :product="product"> · ราคาตั้ง <b>{{ formatMoney(product.sell_price) }} บาท</b></ProductStrip>

      <UiNotice v-if="isReserved" tone="info" icon="mdi-bookmark-outline">
        <template v-if="reservation?.customer_name || reservation?.deposit_amount">
          สินค้านี้จองไว้<template v-if="reservation.customer_name">โดย <b>{{ reservation.customer_name }}</b></template>
          <template v-if="reservation.deposit_amount"> มัดจำแล้ว <b>{{ formatMoney(reservation.deposit_amount) }} บาท</b> ใส่ราคาที่ขายได้จริงเป็นยอดเต็มรวมมัดจำ</template>
        </template>
        <template v-else>สินค้านี้อยู่ในสถานะจอง</template>
        เมื่อบันทึกการขาย ข้อมูลผู้จองจะถูกลบ
      </UiNotice>

      <UiField v-slot="{ id, describedBy, invalid }" label="ราคาที่ขายได้จริง (บาท) *" :error="errors.price">
        <div class="rbc-inwrap">
          <input :id="id" v-model="form.price" class="rbc-input rbc-num sale-price" type="number" inputmode="decimal" min="0" step="any" @focus="selectPrice" :aria-invalid="invalid" :aria-describedby="describedBy">
          <span class="rbc-suffix">บาท</span>
        </div>
        <div v-if="priceNote && !invalid" role="status" :class="['rbc-hint', priceNote.isWarning && 'sale-warning']">{{ priceNote.text }}</div>
      </UiField>

      <div v-if="!isDateOpen" class="sale-date-line"><span class="rbc-num">{{ dateText }}</span><button type="button" class="rbc-link" aria-label="แก้วันที่ขาย" @click="openDate">แก้วันที่</button></div>
      <UiField v-slot="{ id, describedBy, invalid }" :class="['sale-date', !isDateOpen && 'sale-date--closed']" label="วันที่ขาย *" :error="errors.date" hint="เลือกย้อนหลังได้ แต่ไม่เกินวันนี้">
        <input :id="id" v-model="form.date" class="rbc-input" type="date" :max="toDateKey(new Date())" :aria-invalid="invalid" :aria-describedby="describedBy">
      </UiField>

      <PaymentRows :form="payments" />

      <div :class="['rbc-field', errors.channel && 'rbc-err']">
        <span id="sale-channel-label" class="rbc-label">ช่องทางขาย<span class="rbc-req">*</span></span>
        <div class="rbc-chips" role="group" aria-labelledby="sale-channel-label">
          <button v-for="channel in SALE_CHANNELS" :key="channel" type="button" class="rbc-chip" :aria-pressed="form.channel === channel" @click="form.channel = channel; errors.channel = ''">{{ channel }}</button>
        </div>
        <div v-if="errors.channel" class="rbc-errmsg" role="alert"><v-icon icon="mdi-alert-circle-outline" size="16" /><span>{{ errors.channel }}</span></div>
      </div>
    </div>
    <template #footer>
      <SlipUploadActions v-if="isUploadStep" :upload="upload" />
      <template v-else>
        <UiButton :disabled="isSaving" @click="isOpen = false">ยกเลิก</UiButton>
        <UiButton type="submit" variant="primary" icon="mdi-check" :loading="isSaving" loading-text="กำลังบันทึก">บันทึกการขาย</UiButton>
      </template>
    </template>
  </UiDialog>
</template>

<style scoped>
.sale-price { height: 48px; font-size: 18px; font-weight: 600; padding-left: 12px; padding-right: 48px; }
.sale-warning { font-weight: 600; color: var(--rbc-warn-text); }
.sale-date-line { display: none; }
@media (max-width: 720px) {
  .sale { gap: 12px; }
  .sale :deep(.rbc-pcard) { padding: 6px 8px; }
  .sale :deep(.rbc-pcard .rbc-vf) { width: 44px; height: 44px; }
  .sale-date--closed { display: none; }
  .sale-date-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-weight: 500; }
  .sale-date-line .rbc-link { min-width: 44px; justify-content: center; }
}
</style>
