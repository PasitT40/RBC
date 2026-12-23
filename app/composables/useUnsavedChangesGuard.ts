import { onBeforeRouteLeave } from "vue-router";
import { useConfirmPrompt } from "./useConfirmPrompt";

/** เตือนก่อนออกจากหน้าเมื่อยังมีข้อมูลที่ไม่ได้บันทึก */
export function useUnsavedChangesGuard(hasUnsavedChanges: () => boolean) {
  const prompt = useConfirmPrompt();

  onBeforeRouteLeave((to) => {
    // ออกจากระบบหรือหมดสิทธิ์แล้ว ค้างอยู่หน้าเดิมก็บันทึกไม่ได้
    if (to.path === "/login" || !hasUnsavedChanges()) return true;
    return prompt.ask();
  });

  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = "";
  };

  onMounted(() => window.addEventListener("beforeunload", onBeforeUnload));
  onBeforeUnmount(() => window.removeEventListener("beforeunload", onBeforeUnload));

  return { leaveDialogOpen: prompt.isOpen, settleLeave: prompt.settle };
}
