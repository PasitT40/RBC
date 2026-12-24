<script setup lang="ts">
import ConfirmDialog from "~/components/ConfirmDialog.vue";
import LoadError from "~/components/LoadError.vue";
import AccountDialog from "~/components/payments/AccountDialog.vue";
import AccountName from "~/components/payments/AccountName.vue";
import HolderTypeBadge from "~/components/payments/HolderTypeBadge.vue";
import type { BankAccountRecord } from "~/composables/firestore/types";
import { accountLabel } from "~/utils/paymentForm";

const { accounts, status, load } = useBankAccountList();
const { updateBankAccount } = useBankAccountsFirestore();
const pending = usePendingPayments();
const toast = useAppToast();

const dialog = ref<InstanceType<typeof AccountDialog> | null>(null);
const savingId = ref("");
const closing = shallowRef<BankAccountRecord | null>(null);
const isClosingOpen = ref(false);

/** ปิดใช้แล้วยังอยู่ในรายการ แต่ไปต่อท้าย */
const sorted = computed(() => [...accounts.value].sort((a, b) => Number(b.is_active) - Number(a.is_active)));
const activeCount = computed(() => accounts.value.filter((account) => account.is_active).length);
const subtitle = computed(() => {
  if (status.value !== "ready") return "";
  return accounts.value.length ? `เปิดใช้ ${activeCount.value} บัญชี · ปิดใช้ ${accounts.value.length - activeCount.value}` : "ยังไม่มีบัญชี";
});
const waitingCount = computed(() => (pending.status.value === "ready"
  ? pending.items.value.filter((item) => item.payment.account_id === closing.value?.id).length
  : 0));

const setActive = async (account: BankAccountRecord, isActive: boolean) => {
  savingId.value = account.id;
  try {
    await updateBankAccount(account.id, { is_active: isActive });
    toast.success(`${isActive ? "เปิดใช้" : "ปิดใช้"} ${accountLabel(account)} แล้ว`);
    isClosingOpen.value = false;
    await load();
  } catch (error) {
    console.error("เปลี่ยนสถานะบัญชีรับเงินไม่สำเร็จ", error);
    toast.error(error, isActive ? "เปิดใช้บัญชีไม่สำเร็จ" : "ปิดใช้บัญชีไม่สำเร็จ");
  } finally {
    savingId.value = "";
  }
};
const toggle = (account: BankAccountRecord) => {
  if (!account.is_active) return void setActive(account, true);
  closing.value = account;
  isClosingOpen.value = true;
  void pending.load();
};

onMounted(load);
</script>

<template>
  <div>
    <TopbarTeleport to="#rbc-topbar-subtitle"><span class="rbc-num">{{ subtitle }}</span></TopbarTeleport>
    <TopbarTeleport to="#rbc-topbar-actions"><UiButton v-if="accounts.length" variant="primary" icon="mdi-plus" @click="dialog?.open()">เพิ่มบัญชี</UiButton></TopbarTeleport>

    <div v-if="status === 'loading'" class="rbc-card rbc-card__body rbc-stack" aria-busy="true" aria-label="กำลังโหลดบัญชีรับเงิน"><div v-for="size in [80, 90, 70]" :key="size" class="rbc-sk" :style="{ width: `${size}%`, height: '24px' }" /></div>
    <div v-else-if="status === 'error'" class="rbc-card"><LoadError title="โหลดบัญชีรับเงินไม่สำเร็จ" message="ยังบันทึกการขายได้ตามปกติ โดยเลือกบัญชีทีหลัง" @retry="load" /></div>
    <div v-else-if="!accounts.length" class="rbc-card">
      <UiEmpty icon="mdi-bank-outline" title="ยังไม่มีบัญชีรับเงิน" text="เพิ่มบัญชีที่ร้านใช้รับเงิน เพื่อดูว่าเงินเข้าบัญชีไหน กี่ครั้ง เท่าไร ถ้ายังไม่เพิ่ม ก็บันทึกการขายได้ตามปกติ">
        <UiButton variant="primary" icon="mdi-plus" @click="dialog?.open()">เพิ่มบัญชีแรก</UiButton>
      </UiEmpty>
    </div>
    <template v-else>
      <div class="rbc-card">
        <div class="rbc-tablewrap desktop">
          <table class="rbc-t">
            <thead><tr><th scope="col">บัญชี</th><th scope="col">เจ้าของบัญชี</th><th scope="col">ประเภท</th><th scope="col">ใช้งาน</th><th scope="col"><span class="rbc-sr">แก้ไข</span></th></tr></thead>
            <tbody>
              <tr v-for="account in sorted" :key="account.id" :class="!account.is_active && 'off'">
                <td><AccountName :account="account" /></td>
                <td>{{ account.holder_name }}</td>
                <td><HolderTypeBadge :type="account.holder_type" /></td>
                <td><UiSwitch :label="`ใช้งาน ${accountLabel(account)}`" :model-value="account.is_active" on-text="เปิดใช้" off-text="ปิดใช้แล้ว" :disabled="savingId === account.id" @update:model-value="toggle(account)" /></td>
                <td class="rbc-r"><UiButton size="sm" icon="mdi-pencil-outline" :aria-label="`แก้ไข ${accountLabel(account)}`" @click="dialog?.open(account)">แก้ไข</UiButton></td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="phone">
          <li v-for="account in sorted" :key="account.id" :class="!account.is_active && 'off'">
            <AccountName :account="account" /><HolderTypeBadge :type="account.holder_type" />
            <span class="phone__row phone__holder">{{ account.holder_name }}</span>
            <span class="phone__row">
              <UiSwitch :label="`ใช้งาน ${accountLabel(account)}`" :model-value="account.is_active" on-text="เปิดใช้" off-text="ปิดใช้แล้ว" :disabled="savingId === account.id" @update:model-value="toggle(account)" />
              <UiButton size="sm" icon="mdi-pencil-outline" :aria-label="`แก้ไข ${accountLabel(account)}`" @click="dialog?.open(account)">แก้ไข</UiButton>
            </span>
          </li>
        </ul>
      </div>
      <p class="rbc-hint note">ระบบเก็บเฉพาะเลข 4 ตัวท้าย ไม่เก็บเลขบัญชีเต็ม · ไม่มีปุ่มลบ เพื่อให้ประวัติเงินเข้าอยู่ครบ บัญชีที่ปิดใช้จะไม่ขึ้นให้เลือกตอนบันทึกการขาย</p>
    </template>

    <AccountDialog ref="dialog" :accounts="accounts" @saved="load" />
    <ConfirmDialog :model-value="isClosingOpen" title="ปิดใช้บัญชีนี้?" cancel-label="ยกเลิก" confirm-label="ปิดใช้บัญชี" tone="primary" :loading="Boolean(savingId)" @cancel="isClosingOpen = false" @confirm="closing && setActive(closing, false)">
      <div class="rbc-stack">
        <div v-if="closing" class="rbc-pcard"><AccountName :account="closing" with-holder /></div>
        <p>บัญชีนี้จะไม่ขึ้นให้เลือกตอนบันทึกการขาย ประวัติเงินเข้ายังอยู่ครบ และเปิดใช้อีกครั้งได้ทุกเมื่อ</p>
        <UiNotice v-if="waitingCount" tone="warn">ยังมีเงินรอเข้าบัญชีนี้ <b v-if="!pending.isTruncated.value">{{ waitingCount }} รายการ</b> ยืนยันเงินเข้าได้ตามปกติ</UiNotice>
      </div>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.off { color: var(--rbc-ink-3); }
.note { margin-top: 12px; }
.phone { display: none; margin: 0; padding: 0; list-style: none; }
@media (max-width: 720px) {
  .desktop { display: none; }
  .phone { display: block; }
  .phone li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 10px; align-items: center; padding: 12px 14px; border-bottom: 1px solid var(--rbc-line); }
  .phone li:last-child { border-bottom: 0; }
  .phone__row { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .phone__holder { font-size: 13px; color: var(--rbc-ink-3); }
}
</style>
