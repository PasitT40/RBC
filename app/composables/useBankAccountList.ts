import type { BankAccountRecord } from "./firestore/types";

/** บัญชีรับเงินโหลดแยก ถ้าโหลดไม่ได้ (เช่น ยังไม่ได้ขึ้น rules) การขายต้องยังใช้ได้ */
export function useBankAccountList() {
  const { getBankAccounts } = useBankAccountsFirestore();
  const accounts = shallowRef<BankAccountRecord[]>([]);
  const status = ref<"loading" | "ready" | "error">("loading");
  let latest = 0;

  /** โหลดซ้ำเงียบ ๆ ถ้ามีรายการอยู่แล้ว โหลดซ้ำไม่สำเร็จก็ยังใช้รายการเดิม */
  const load = async () => {
    const request = ++latest;
    if (status.value !== "ready") status.value = "loading";
    try {
      const items = await getBankAccounts();
      if (request !== latest) return;
      accounts.value = items;
      status.value = "ready";
    } catch (error) {
      if (request !== latest) return;
      console.error("โหลดบัญชีรับเงินไม่สำเร็จ", error);
      if (status.value !== "ready") status.value = "error";
    }
  };

  return { accounts, status, load };
}
export type BankAccountList = ReturnType<typeof useBankAccountList>;
