import { signOut } from "firebase/auth";

export default defineNuxtRouteMiddleware(async (to, from) => {
  if (import.meta.server) return;

  if (import.meta.client && import.meta.dev) {
    if (localStorage.getItem("__test_auth_bypass__") === "true") return;
  }

  // โฮสต์เติม / ท้ายลิงก์เมื่อรีโหลด /login/ จึงต้องนับเป็นหน้า login เหมือนกัน
  const path = trimPath(to.path);
  if (to.path === "/public" || to.path.startsWith("/public/")) return;

  const { user, waitUntilReady } = useAuthSession();
  const { $auth } = useNuxtApp() as { $auth: any };
  const { ensureOwnerAccess, clearOwnerAccess } = useOwnerAccess();
  const homePath = "/";

  await waitUntilReady();

  if (!user.value && path !== "/login") {
    return navigateTo("/login");
  }

  if (user.value) {
    try {
      const isOwner = await ensureOwnerAccess();
      if (!isOwner) {
        await signOut($auth);
        clearOwnerAccess();
        if (path !== "/login") return navigateTo("/login?denied=1");
        return;
      }
    } catch (error) {
      // ensureOwnerAccess returns false for "permission denied", so an error here means
      // the check could not be completed, usually because the network is down. That says
      // nothing about the account: keep the session, but let nobody in until it passes.
      console.error("Owner access check failed", error);
      if (path === "/login") return;
      return abortNavigation(createError({
        statusCode: 503,
        statusMessage: "Owner access check failed",
        message: OWNER_CHECK_FAILED_MESSAGE,
        fatal: true,
      }));
    }
  }

  if (user.value && path === "/login") {
    return navigateTo(homePath);
  }
});
