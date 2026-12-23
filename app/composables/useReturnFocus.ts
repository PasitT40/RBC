/** จำปุ่มที่เปิดกล่องไว้ แล้วคืนโฟกัสให้ตอนปิด ถ้าปุ่มหายไปเพราะสถานะเปลี่ยน ให้ใช้ปุ่มในแถวเดิม หรือช่องค้นหาถ้าแถวหายไปด้วย */
export function useReturnFocus(isOpen: () => boolean) {
  let opener: HTMLElement | null = null;
  let row: HTMLElement | null = null;
  watch(isOpen, (open) => {
    if (!open) return;
    opener = document.activeElement as HTMLElement | null;
    row = opener?.closest<HTMLElement>("tr, li, article") ?? null;
  }, { flush: "sync" });

  return () => {
    const inRow = row?.isConnected ? row.querySelector<HTMLElement>("[aria-haspopup=menu], .rbc-btn:not([disabled])") : null;
    // จอสัมผัสไม่ส่งไปช่องค้นหา เพราะแป้นพิมพ์จะเด้งขึ้นมาเอง
    const search = window.matchMedia("(pointer: coarse)").matches ? null : document.querySelector<HTMLElement>("main input[type=search]");
    const target = opener?.isConnected ? opener : inRow ?? search;
    target?.focus();
    opener = null;
    row = null;
  };
}
