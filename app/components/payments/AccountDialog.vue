<script setup lang="ts">
import type { AccountHolderType, BankAccountRecord, BankCode } from "~/composables/firestore/types";
import { BANK_LABELS } from "~/utils/payments";
import { accountLabel } from "~/utils/paymentForm";

const props = defineProps<{ accounts: BankAccountRecord[] }>();
const emit = defineEmits<{ (e: "saved"): void }>();

const NAME_LENGTH = 20;
const HOLDER_TYPES: { value: AccountHolderType; label: string }[] = [
  { value: "PERSONAL", label: "ส่วนตัว" },
  { value: "COMPANY", label: "บริษัท" },
];

const { createBankAccount, updateBankAccount } = useBankAccountsFirestore();
const toast = useAppToast();

/** สร้างครั้งเดียวต่อการเปิดกล่อง กดซ้ำหลังเน็ตหลุดจะได้ไม่เพิ่มบัญชีซ้ำ */
let accountId = "";
const editing = shallowRef<BankAccountRecord | null>(null);
const isOpen = ref(false);
const isSaving = ref(false);
const form = reactive({ bank: "" as BankCode | "", name: "", last4: "", holder_name: "", holder_type: "PERSONAL" as AccountHolderType });
const errors = reactive({ bank: "", name: "", last4: "", holder_name: "" });
const holders = computed(() => [...new Set(props.accounts.map((account) => account.holder_name))]);

const open = (account?: BankAccountRecord) => {
  editing.value = account ?? null;
  accountId = account?.id ?? crypto.randomUUID();
  Object.assign(form, account
    ? { bank: account.bank, name: account.name, last4: account.last4 ?? "", holder_name: account.holder_name, holder_type: account.holder_type }
    : { bank: "", name: "", last4: "", holder_name: "", holder_type: "PERSONAL" });
  Object.assign(errors, { bank: "", name: "", last4: "", holder_name: "" });
  isOpen.value = true;
};
defineExpose({ open });

const setLast4 = (event: Event) => {
  const input = event.target as HTMLInputElement;
  // ช่องต้องแสดงค่าที่ตัดแล้ว แม้ค่าในฟอร์มไม่เปลี่ยน
  input.value = input.value.replace(/\D/g, "").slice(0, 4);
  form.last4 = input.value;
  errors.last4 = "";
};

const last4Error = () => {
  if (!/^\d{4}$/.test(form.last4)) return "กรุณาใส่ตัวเลข 4 ตัว";
  // "อื่น ๆ" เป็นคนละธนาคารกันได้ เลขท้ายซ้ำจึงไม่ผิด
  const same = form.bank === "OTHER" ? undefined
    : props.accounts.find((account) => account.id !== accountId && account.bank === form.bank && account.last4 === form.last4);
  return same && form.bank ? `มีบัญชี ${BANK_LABELS[form.bank]} ••${form.last4} อยู่แล้ว (${same.name}${same.is_active ? "" : " ปิดใช้แล้ว"})` : "";
};

const panel = ref<HTMLElement | null>(null);
const save = async () => {
  if (isSaving.value) return;
  form.name = form.name.trim();
  form.holder_name = form.holder_name.trim();
  errors.bank = form.bank ? "" : "กรุณาเลือกธนาคาร";
  errors.name = form.name ? "" : "กรุณาตั้งชื่อเรียก";
  errors.last4 = last4Error();
  errors.holder_name = form.holder_name ? "" : "กรุณาใส่ชื่อเจ้าของบัญชี";
  if (!form.bank || errors.name || errors.last4 || errors.holder_name) {
    await nextTick();
    panel.value?.querySelector<HTMLElement>(".rbc-err input, .rbc-err select")?.focus();
    return;
  }

  const { bank, name, last4, holder_name, holder_type } = form;
  isSaving.value = true;
  try {
    if (editing.value) await updateBankAccount(accountId, { name, last4, holder_name });
    else await createBankAccount(accountId, { bank, name, last4, holder_name, holder_type, is_active: true, order: Math.max(0, ...props.accounts.map((account) => account.order)) + 1 });
    toast.success(editing.value ? "บันทึกบัญชีแล้ว" : `เพิ่มบัญชี ${accountLabel({ name, last4 })} แล้ว`);
    isOpen.value = false;
    emit("saved");
  } catch (error) {
    console.error("บันทึกบัญชีรับเงินไม่สำเร็จ", error);
    toast.error(error, "บันทึกบัญชีรับเงินไม่สำเร็จ");
    // ครั้งก่อนบันทึกไปแล้วแต่คำตอบหาย รายการบัญชีข้างหลังยังไม่มีบัญชีนี้
    if ((error as Error)?.message === "Bank account already saved") emit("saved");
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <UiDialog :model-value="isOpen" :title="editing ? 'แก้ไขบัญชีรับเงิน' : 'เพิ่มบัญชีรับเงิน'" form :busy="isSaving" initial-focus="select:not([disabled]), input" @close="isOpen = false" @submit="save">
    <div ref="panel" class="rbc-stack">
      <UiField v-slot="{ id, describedBy, invalid }" :label="editing ? 'ธนาคาร' : 'ธนาคาร *'" :error="errors.bank">
        <select :id="id" v-model="form.bank" class="rbc-select" :disabled="Boolean(editing)" :aria-invalid="invalid" :aria-describedby="describedBy" @change="errors.bank = ''; errors.last4 = ''">
          <option value="" disabled>เลือกธนาคาร</option>
          <option v-for="(label, code) in BANK_LABELS" :key="code" :value="code">{{ label }}</option>
        </select>
      </UiField>
      <div class="rbc-grid2">
        <UiField v-slot="{ id, describedBy, invalid }" label="ชื่อเรียก *" :error="errors.name" hint="ชื่อสั้น ๆ ที่จะเห็นตอนบันทึกการขาย">
          <input :id="id" v-model="form.name" class="rbc-input" :maxlength="NAME_LENGTH" autocomplete="off" placeholder="เช่น บัญชีร้าน" :aria-invalid="invalid" :aria-describedby="describedBy" @input="errors.name = ''">
        </UiField>
        <UiField v-slot="{ id, describedBy, invalid }" label="เลขบัญชี 4 ตัวท้าย *" :error="errors.last4" hint="ไม่ต้องใส่เลขบัญชีเต็ม">
          <input :id="id" :value="form.last4" class="rbc-input rbc-num" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="1234" :aria-invalid="invalid" :aria-describedby="describedBy" @input="setLast4">
        </UiField>
      </div>
      <UiField v-slot="{ id, describedBy, invalid }" label="ชื่อเจ้าของบัญชี *" :error="errors.holder_name" hint="บัญชีของเจ้าของคนเดียวกัน ให้ใช้ชื่อเดียวกันทุกตัวอักษร ระบบใช้ชื่อนี้รวมยอดรายปี">
        <input :id="id" v-model="form.holder_name" class="rbc-input" list="account-holders" maxlength="120" autocomplete="off" placeholder="ตามหน้าสมุดบัญชี" :aria-invalid="invalid" :aria-describedby="describedBy" @input="errors.holder_name = ''">
        <datalist id="account-holders"><option v-for="holder in holders" :key="holder" :value="holder" /></datalist>
      </UiField>
      <div class="rbc-field">
        <span id="holder-type-label" class="rbc-label">ประเภทบัญชี<span v-if="!editing" class="rbc-req">*</span></span>
        <div class="rbc-chips" role="group" aria-labelledby="holder-type-label">
          <button v-for="item in HOLDER_TYPES" :key="item.value" type="button" class="rbc-chip" :aria-pressed="form.holder_type === item.value" :disabled="Boolean(editing)" @click="form.holder_type = item.value">{{ item.label }}</button>
        </div>
        <div class="rbc-hint">{{ editing ? "ธนาคารและประเภทบัญชีแก้ไม่ได้หลังสร้าง ถ้าใส่ผิด ให้ปิดใช้บัญชีนี้แล้วเพิ่มใหม่" : "บัญชีส่วนตัวกับบัญชีบริษัทจะไม่ถูกรวมยอดกัน แม้อยู่ธนาคารเดียวกัน เลือกแล้วแก้ทีหลังไม่ได้" }}</div>
      </div>
      <UiNotice v-if="editing">แก้แล้วรายงานจะใช้ข้อมูลใหม่กับเงินเข้าทุกรายการของบัญชีนี้ รวมถึงรายการเก่าและสรุปรายปี</UiNotice>
    </div>
    <template #footer>
      <UiButton :disabled="isSaving" @click="isOpen = false">ยกเลิก</UiButton>
      <UiButton type="submit" variant="primary" icon="mdi-check" :loading="isSaving" loading-text="กำลังบันทึก">บันทึก</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.rbc-chip:disabled { cursor: not-allowed; }
.rbc-chip:disabled[aria-pressed="false"] { opacity: .5; }
</style>
