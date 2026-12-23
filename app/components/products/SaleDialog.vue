<script setup lang="ts">
import ProductStrip from "./ProductStrip.vue";
import type { ProductRecord } from "~/composables/firestore/types";
import type { ReservationRecords } from "~/composables/useReservationRecords";
import { parsePriceInput } from "~/utils/productForm";
import { formatMoney, formatSigned } from "~/utils/format";
import { toDateKey } from "~/utils/salesPeriod";

const props = defineProps<{ reservations: ReservationRecords }>();
const emit = defineEmits<{ (e: "changed", id: string, patch: Partial<ProductRecord>): void }>();

const SALE_CHANNELS = ["หน้าร้าน", "Facebook", "LINE", "Shopee", "Lazada", "TikTok Shop", "อื่นๆ"];

const { confirmSale } = useOrdersFirestore();
const toast = useAppToast();
const { warnFailed } = useReservationCleanupRetry();

const product = ref<ProductRecord | null>(null);
const isOpen = ref(false);
const isSaving = ref(false);
const form = reactive({ price: "" as string | number, date: "", channel: "" });
const errors = reactive({ price: "", date: "", channel: "" });

const isReserved = computed(() => product.value?.status === "RESERVED");
const reservation = computed(() => props.reservations.find(product.value));

const open = (target: ProductRecord) => {
  product.value = target;
  form.price = typeof target.sell_price === "number" ? String(target.sell_price) : "";
  form.date = toDateKey(new Date());
  form.channel = "";
  Object.assign(errors, { price: "", date: "", channel: "" });
  isOpen.value = true;
};
defineExpose({ open });

const priceNote = computed<{ text: string; isWarning: boolean } | null>(() => {
  const soldPrice = parsePriceInput(form.price);
  const item = product.value;
  if (!item || soldPrice === undefined || soldPrice < 0) return null;
  if (soldPrice === 0) return { text: "ราคา 0 บาท ตรวจสอบอีกครั้งก่อนบันทึก", isWarning: true };
  // ไม่แสดงตัวเลขต้นทุน เพราะลูกค้าอาจเห็นหน้าจออยู่
  if (typeof item.cost_price === "number" && soldPrice < item.cost_price) {
    return { text: "ต่ำกว่าราคาทุน ตรวจสอบราคาอีกครั้งก่อนบันทึก", isWarning: true };
  }
  if (typeof item.sell_price !== "number") return null;
  if (item.sell_price > 0 && soldPrice >= item.sell_price * 5) return { text: "สูงกว่าราคาตั้งเกิน 5 เท่า ตรวจว่าใส่ 0 เกินหรือไม่", isWarning: true };
  const difference = soldPrice - item.sell_price;
  return { text: difference ? `ต่างจากราคาตั้ง ${formatSigned(difference)} บาท` : "เท่ากับราคาตั้ง", isWarning: false };
});

const parseSoldDate = (key: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  // เที่ยงวัน กันวันที่เลื่อนเมื่อแปลง time zone
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
};

const validate = () => {
  const price = parsePriceInput(form.price);
  errors.price = price === undefined || price < 0 ? "กรุณากรอกราคาที่ขายได้จริง" : "";
  // วันที่ในอนาคตทำให้ยอดไปโผล่ในเดือนที่ยังมาไม่ถึง
  errors.date = !parseSoldDate(form.date) ? "กรุณาเลือกวันที่ขาย" : form.date > toDateKey(new Date()) ? "วันที่ขายต้องไม่เกินวันนี้" : "";
  errors.channel = form.channel ? "" : "กรุณาเลือกช่องทางขาย";
  return !errors.price && !errors.date && !errors.channel;
};

// แก้ช่องไหนแล้ว ข้อผิดพลาดเดิมของช่องนั้นต้องหาย ไม่อย่างนั้นจะบังคำเตือนราคาต่ำกว่าทุน
watch(() => form.price, () => { errors.price = ""; });
watch(() => form.date, () => { errors.date = ""; });

const panel = ref<HTMLElement | null>(null);
// พิมพ์ราคาใหม่ทับราคาตั้งได้เลย ไม่ต้องลบก่อน
const selectPrice = (event: FocusEvent) => (event.target as HTMLInputElement).select();

const save = async () => {
  const item = product.value;
  if (isSaving.value || !item) return;
  if (!validate()) {
    await nextTick();
    panel.value?.querySelector<HTMLElement>(".rbc-err input, .rbc-err button")?.focus();
    return;
  }

  const soldAt = parseSoldDate(form.date)!;
  const soldPrice = parsePriceInput(form.price)!;
  const reservationId = item.reservation_id;
  isSaving.value = true;
  try {
    const result = await confirmSale({ productId: item.id, sold_price: soldPrice, sold_at: soldAt, sold_channel: form.channel });
    emit("changed", item.id, {
      last_status_before_sold: item.status ?? "ACTIVE",
      status: "SOLD",
      sold_ref: result.orderId,
      sold_price: soldPrice,
      sold_at: soldAt,
      sold_channel: form.channel,
      reservation_id: null,
      updated_at: new Date(),
    });
    isOpen.value = false;
    if (result.cleanup === "failed" && reservationId) warnFailed("บันทึกการขายแล้ว", reservationId);
    else {
      props.reservations.remove(reservationId);
      toast.success("บันทึกการขายแล้ว");
    }
  } catch (error) {
    console.error("บันทึกการขายไม่สำเร็จ", error);
    toast.error(error, "บันทึกการขายไม่สำเร็จ");
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <UiDialog :model-value="isOpen" title="บันทึกการขาย" form :busy="isSaving" initial-focus="input" @close="isOpen = false" @submit="save">
    <div v-if="product" ref="panel" class="rbc-stack">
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

      <UiField v-slot="{ id, describedBy, invalid }" label="วันที่ขาย *" :error="errors.date" hint="เลือกย้อนหลังได้ แต่ไม่เกินวันนี้">
        <input :id="id" v-model="form.date" class="rbc-input" type="date" :max="toDateKey(new Date())" :aria-invalid="invalid" :aria-describedby="describedBy">
      </UiField>

      <div :class="['rbc-field', errors.channel && 'rbc-err']">
        <span id="sale-channel-label" class="rbc-label">ช่องทางขาย<span class="rbc-req">*</span></span>
        <div class="rbc-chips" role="group" aria-labelledby="sale-channel-label">
          <button v-for="channel in SALE_CHANNELS" :key="channel" type="button" class="rbc-chip" :aria-pressed="form.channel === channel" @click="form.channel = channel; errors.channel = ''">{{ channel }}</button>
        </div>
        <div v-if="errors.channel" class="rbc-errmsg" role="alert"><v-icon icon="mdi-alert-circle-outline" size="16" /><span>{{ errors.channel }}</span></div>
      </div>
    </div>
    <template #footer>
      <UiButton :disabled="isSaving" @click="isOpen = false">ยกเลิก</UiButton>
      <UiButton type="submit" variant="primary" icon="mdi-check" :loading="isSaving" loading-text="กำลังบันทึก">บันทึกการขาย</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.sale-price { height: 48px; font-size: 18px; font-weight: 600; padding-left: 12px; padding-right: 48px; }
.sale-warning { font-weight: 600; color: var(--rbc-warn-text); }
</style>
