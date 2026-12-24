import { collection, doc, getDocs, runTransaction, serverTimestamp, setDoc } from "firebase/firestore";
import type { BankAccountInput, BankAccountPatch, BankAccountRecord } from "./firestore/types";
import { normalizeBankAccount } from "../utils/payments";

export function useBankAccountsFirestore() {
  const { $db } = useNuxtApp() as { $db: any };
  const { track } = useGlobalLoading();

  const getBankAccounts = async (): Promise<BankAccountRecord[]> => {
    const snap = await getDocs(collection($db, "bank_accounts"));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as BankAccountRecord))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "th"));
  };

  const createBankAccount = async (input: BankAccountInput) => {
    const ref = doc(collection($db, "bank_accounts"));
    await setDoc(ref, { ...normalizeBankAccount(input), created_at: serverTimestamp(), updated_at: serverTimestamp() });
    return ref.id;
  };

  // Bank and holder type never change: past payments are grouped by the current account.
  const updateBankAccount = (id: string, patch: BankAccountPatch) => runTransaction($db, async (tx) => {
    const ref = doc($db, "bank_accounts", id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Bank account not found");
    const { bank, holder_type, ...current } = snap.data() as BankAccountInput;
    const { name, last4, holder_name, is_active, order } = normalizeBankAccount({ ...current, ...patch, bank, holder_type });
    tx.update(ref, { name, last4, holder_name, is_active, order, updated_at: serverTimestamp() });
  });

  return {
    getBankAccounts: () => track(getBankAccounts, "กำลังโหลดบัญชีรับเงิน...", { blocking: false }),
    createBankAccount: (input: BankAccountInput) => track(() => createBankAccount(input), "กำลังบันทึกบัญชีรับเงิน..."),
    updateBankAccount: (id: string, patch: BankAccountPatch) => track(() => updateBankAccount(id, patch), "กำลังบันทึกบัญชีรับเงิน..."),
  };
}
