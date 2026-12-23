/** ข้อมูลที่แถบเมนูทุกขนาดจอใช้ร่วมกัน: ผู้ใช้ และฐานข้อมูลที่ต่ออยู่ */
export function useDatabaseTag() {
  const databaseId = String(useRuntimeConfig().public.firestoreDatabaseId || "");
  const isProduction = databaseId.endsWith("-prod");
  return { databaseId, isProduction, databaseLabel: isProduction ? "ใช้งานจริง" : "ทดสอบ" };
}

export function useShellUser() {
  const { user } = useAuthSession();
  const email = computed(() => user.value?.email ?? "");

  // HTML ที่ generate ไว้ไม่รู้ว่าใครล็อกอิน จึงจองที่ไว้ก่อนแล้วค่อยเติมข้อมูลหลัง mount
  // (ไม่ให้ hydration ไม่ตรงกัน และหน้าจอไม่กระโดด)
  const isMounted = ref(false);
  onMounted(() => { isMounted.value = true; });

  const shownEmail = computed(() => (isMounted.value ? email.value : ""));
  return { shownEmail, initial: computed(() => shownEmail.value.charAt(0).toUpperCase()) };
}
