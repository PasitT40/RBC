/** เปิดกล่องยืนยันแล้วรอคำตอบแบบ promise ใช้คู่กับ <ConfirmDialog> */
export function useConfirmPrompt() {
  const isOpen = ref(false);
  let pending: ((confirmed: boolean) => void) | null = null;

  const settle = (confirmed: boolean) => {
    isOpen.value = false;
    const resolve = pending;
    pending = null;
    resolve?.(confirmed);
  };

  const ask = () => {
    settle(false);
    isOpen.value = true;
    return new Promise<boolean>((resolve) => {
      pending = resolve;
    });
  };

  onBeforeUnmount(() => settle(false));

  return { isOpen, ask, settle };
}
