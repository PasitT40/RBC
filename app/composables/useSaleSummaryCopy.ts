/** คัดลอกสรุปการขายให้ลูกค้า ข้อความสร้างจาก buildSaleSummary เท่านั้น */
export function useSaleSummaryCopy() {
  const toast = useAppToast();

  /** retryLabel = ปุ่มที่กดหายไปแล้ว (อยู่ใน toast) ต้องมีปุ่มให้กดอีกครั้ง */
  const copy = async (text: string, retryLabel = ""): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("คัดลอกสรุปแล้ว วางในแชตลูกค้าได้เลย");
    } catch (error) {
      console.error("คัดลอกสรุปไม่สำเร็จ", error);
      const message = "คัดลอกไม่สำเร็จ ลองกดอีกครั้ง";
      if (retryLabel) toast.warning(message, { label: retryLabel, run: () => { void copy(text, retryLabel); } });
      else toast.error(message);
    }
  };
  return { copy };
}
