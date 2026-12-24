import { collection, doc, getDocs, runTransaction, serverTimestamp } from "firebase/firestore";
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

  /**
   * A transaction, because setDoc waits forever while offline. The caller makes the id once per dialog:
   * when only the answer was lost, the retry finds the account and saves what was edited since.
   */
  const createBankAccount = async (id: string, input: BankAccountInput) => {
    const next = normalizeBankAccount(input);
    await runTransaction($db, async (tx) => {
      const ref = doc($db, "bank_accounts", id);
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, { ...next, created_at: serverTimestamp(), updated_at: serverTimestamp() });
        return;
      }
      const saved = snap.data() as BankAccountInput;
      if (saved.bank !== next.bank || saved.holder_type !== next.holder_type) throw new Error("Bank account already saved");
      const { name, last4, holder_name } = next;
      if (saved.name === name && saved.last4 === last4 && saved.holder_name === holder_name) return;
      tx.update(ref, { name, last4, holder_name, updated_at: serverTimestamp() });
    });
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
    createBankAccount: (id: string, input: BankAccountInput) => track(() => createBankAccount(id, input), "กำลังบันทึกบัญชีรับเงิน..."),
    updateBankAccount: (id: string, patch: BankAccountPatch) => track(() => updateBankAccount(id, patch), "กำลังบันทึกบัญชีรับเงิน..."),
  };
}
