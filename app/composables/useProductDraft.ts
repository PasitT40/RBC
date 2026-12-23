import { draftKey, parseDraft, pickDraftValues, type ProductDraft } from "~/utils/productDraft";

const SAVE_DELAY_MS = 800;

/** บันทึกข้อความของหน้าเพิ่มสินค้าไว้ในเครื่องนี้ แยกตามผู้ใช้และฐานข้อมูล (ไม่เก็บรูป) */
export function useProductDraft() {
  const { $auth } = useNuxtApp() as { $auth: any };
  const databaseId = String(useRuntimeConfig().public.firestoreDatabaseId || "");

  /** ร่างเก่าที่รอให้เลือก "กรอกต่อ" หรือ "เริ่มใหม่" ระหว่างนี้จะไม่บันทึกทับ */
  const found = ref<ProductDraft | null>(null);
  const savedAt = ref<number | null>(null);
  const unavailable = ref(false);

  let pending: Record<string, unknown> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // ถามจาก Firebase ตรง ๆ เพราะ session ในแอปอัปเดตช้ากว่าเล็กน้อยตอนออกจากระบบ
  // เมื่อไม่มีผู้ใช้แล้วจะไม่มี key จึงไม่เขียนร่างกลับลงเครื่องหลังถูกลบ
  const currentKey = () => {
    const uid = $auth?.currentUser?.uid;
    return uid ? draftKey(databaseId, uid) : "";
  };

  const cancelPending = () => {
    clearTimeout(timer);
    pending = null;
  };

  const load = () => {
    const key = currentKey();
    if (!key) return;
    try {
      const raw = localStorage.getItem(key);
      found.value = parseDraft(raw);
      if (raw && !found.value) localStorage.removeItem(key);
    } catch (error) {
      console.error("อ่านร่างสินค้าไม่สำเร็จ", error);
      unavailable.value = true;
    }
  };

  const clear = () => {
    cancelPending();
    found.value = null;
    savedAt.value = null;
    const key = currentKey();
    if (!key) return;
    try {
      localStorage.removeItem(key);
    } catch (error) {
      console.error("ลบร่างสินค้าไม่สำเร็จ", error);
    }
  };

  /** เขียนทันที คืน true เมื่อข้อความล่าสุดอยู่ในเครื่องครบแล้ว */
  const flush = (): boolean => {
    if (!pending) return savedAt.value !== null && !unavailable.value;
    const values = pickDraftValues(pending);
    cancelPending();
    const key = currentKey();
    if (!key || found.value) return false;
    try {
      const now = Date.now();
      localStorage.setItem(key, JSON.stringify({ saved_at: now, values } satisfies ProductDraft));
      savedAt.value = now;
      unavailable.value = false;
      return true;
    } catch (error) {
      console.error("บันทึกร่างสินค้าไม่สำเร็จ", error);
      savedAt.value = null;
      unavailable.value = true;
      return false;
    }
  };

  const schedule = (values: Record<string, unknown>) => {
    if (found.value) return;
    clearTimeout(timer);
    pending = { ...values };
    timer = setTimeout(flush, SAVE_DELAY_MS);
  };

  /** ใช้ร่างที่พบ: ถือว่าเก็บไว้แล้วจนกว่าจะแก้ต่อ */
  const resume = (): ProductDraft | null => {
    const draft = found.value;
    found.value = null;
    savedAt.value = draft?.saved_at ?? null;
    return draft;
  };

  return { found, savedAt, unavailable, load, schedule, flush, clear, resume };
}
