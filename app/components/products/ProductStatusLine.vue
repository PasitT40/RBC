<script setup lang="ts">
import type { ProductRecord, ReservationRecord } from "~/composables/firestore/types";
import { formatDateShort, getDueInfo } from "~/utils/format";
import { getDisplayStatus } from "~/utils/productState";

/** บรรทัดเล็กใต้ป้ายสถานะ ห้ามแสดงชื่อผู้จอง เพราะลูกค้าคนอื่นอาจเห็นหน้าจอ */
const props = defineProps<{ product: ProductRecord; reservation: ReservationRecord | null }>();

const line = computed(() => {
  const status = getDisplayStatus(props.product);
  if (status === "SOLD") {
    return { text: [formatDateShort(props.product.sold_at, ""), props.product.sold_channel].filter(Boolean).join(" · "), tone: "none" };
  }
  if (status !== "RESERVED") return null;
  // มีการจองผูกอยู่แต่ยังโหลดไม่ได้ อย่าบอกว่าไม่มี
  if (!props.reservation && props.product.reservation_id) return null;
  if (!props.reservation) return { text: "ยังไม่มีข้อมูลผู้จอง", tone: "none" };
  const due = getDueInfo(props.reservation.due_date);
  return due && { text: due.label, tone: due.tone };
});
</script>

<template>
  <div v-if="line?.text" :class="['status-line', line.tone]">{{ line.text }}</div>
</template>

<style scoped>
.status-line { margin-top: 3px; font-size: 12.5px; line-height: 1.4; color: var(--rbc-ink-3); white-space: nowrap; }
.status-line.late { font-weight: 600; color: var(--rbc-danger-text); }
.status-line.soon { font-weight: 600; color: var(--rbc-warn-text); }
</style>
