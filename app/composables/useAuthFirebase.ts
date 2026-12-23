import { DRAFT_PREFIX, removeAllDrafts } from "~/utils/productDraft";
import {
  GoogleAuthProvider,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from "firebase/auth";

export function useAuthFirebase() {
  const { $auth } = useNuxtApp() as { $auth: any };
  const { user, ready, waitUntilReady } = useAuthSession();
  const { ensureOwnerAccess, clearOwnerAccess } = useOwnerAccess();
  const { track } = useGlobalLoading();

  const loading = ref(false);
  const error = ref("");

  const deniedMessage = "บัญชีนี้ไม่มีสิทธิ์เข้าใช้งานระบบหลังบ้าน";
  const homePath = "/";

  // A failed check is not a refusal: the caller stays signed in and can try again.
  const checkOwnerAccess = async (uid: string) => {
    try {
      return await ensureOwnerAccess(uid);
    } catch (err) {
      console.error("Owner access check failed", err);
      throw new Error(OWNER_CHECK_FAILED_MESSAGE);
    }
  };

  const signInWithGoogle = async () => {
    loading.value = true;
    error.value = "";
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });

      try {
        const credential = await signInWithPopup($auth, provider);
        const isOwner = await checkOwnerAccess(credential.user.uid);
        if (!isOwner) {
          await signOut($auth);
          clearOwnerAccess();
          error.value = deniedMessage;
          return;
        }
        await navigateTo(homePath);
        return;
      } catch (err: any) {
        const code = String(err?.code ?? "");
        // ถ้า Popup โดนบล็อก ให้เปลี่ยนไปใช้ Redirect แทน
        if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request") {
          await signInWithRedirect($auth, provider);
          return;
        }
        if (code === "auth/popup-closed-by-user") return;
        throw err;
      }
    } catch (err: any) {
      error.value = err?.message || "เข้าสู่ระบบด้วย Google ไม่สำเร็จ";
    } finally {
      loading.value = false;
    }
  };

  const signInWithEmail = async (email: string, pass: string) => {
    if (!email || !pass) {
      error.value = "กรุณากรอกอีเมลและรหัสผ่าน";
      return;
    }
    loading.value = true;
    error.value = "";
    try {
      const credential = await signInWithEmailAndPassword($auth, email, pass);
      const isOwner = await checkOwnerAccess(credential.user.uid);
      if (!isOwner) {
        await signOut($auth);
        clearOwnerAccess();
        error.value = deniedMessage;
        return;
      }
      await navigateTo(homePath);
    } catch (err: any) {
      error.value = err?.message || "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    } finally {
      loading.value = false;
    }
  };

  /** เครื่องอาจใช้ร่วมกันหลายคน ออกจากระบบแล้วต้องไม่เหลือข้อมูลร้านไว้ */
  const clearDrafts = () => {
    try {
      const hadDraft = Object.keys(localStorage).some((key) => key.startsWith(DRAFT_PREFIX));
      removeAllDrafts(localStorage);
      return hadDraft;
    } catch {
      return false;
    }
  };

  const logout = async () => {
    try {
      await signOut($auth);
      clearOwnerAccess();
      const hadDraft = clearDrafts();
      await navigateTo({ path: "/login", query: { signedout: hadDraft ? "draft" : "1" } });
    } catch (err: any) {
      console.error("ออกจากระบบไม่สำเร็จ:", err);
    }
  };

  const checkRedirectResult = async () => {
    if (!ready.value) await waitUntilReady();

    try {
      if (user.value) {
        const isOwner = await checkOwnerAccess(user.value.uid);
        if (!isOwner) {
          await signOut($auth);
          clearOwnerAccess();
          error.value = deniedMessage;
          return;
        }
        await navigateTo(homePath);
        return;
      }

      await getRedirectResult($auth);
      if ($auth.currentUser) {
        const isOwner = await checkOwnerAccess($auth.currentUser.uid);
        if (!isOwner) {
          await signOut($auth);
          clearOwnerAccess();
          error.value = deniedMessage;
          return;
        }
        await navigateTo(homePath);
      }
    } catch (err: any) {
      const code = String(err?.code ?? "");
      error.value = code === "permission-denied"
        ? deniedMessage
        : err?.message || "เข้าสู่ระบบไม่สำเร็จ";
    }
  };

  return {
    loading,
    error,
    signInWithGoogle: () => track(signInWithGoogle, "กำลังเข้าสู่ระบบ..."),
    signInWithEmail: (email: string, pass: string) => track(() => signInWithEmail(email, pass), "กำลังเข้าสู่ระบบ..."),
    logout: () => track(logout, "กำลังออกจากระบบ..."),
    checkRedirectResult: () => track(checkRedirectResult, "กำลังตรวจสอบสถานะการเข้าสู่ระบบ..."),
  };
}
