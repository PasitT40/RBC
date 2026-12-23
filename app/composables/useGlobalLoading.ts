const DEFAULT_MESSAGE = "กำลังโหลด...";

export type LoadingOptions = {
  /** true (ค่าเริ่มต้น) = มี overlay บังหน้าจอ, false = แสดงแค่แถบความคืบหน้าด้านบน */
  blocking?: boolean;
};

export function useGlobalLoading() {
  const blockingCount = useState<number>("global-loading:count", () => 0);
  const backgroundCount = useState<number>("global-loading:background-count", () => 0);
  const message = useState<string>("global-loading:message", () => DEFAULT_MESSAGE);

  const pendingCount = computed(() => blockingCount.value + backgroundCount.value);
  const isLoading = computed(() => pendingCount.value > 0);
  const isBlocking = computed(() => blockingCount.value > 0);

  const start = (nextMessage = DEFAULT_MESSAGE, options: LoadingOptions = {}) => {
    if (options.blocking === false) {
      // ข้อความอยู่ใน overlay เท่านั้น งานเบื้องหลังจึงต้องไม่เขียนทับข้อความของงานที่บังหน้าจออยู่
      backgroundCount.value += 1;
      return;
    }
    message.value = nextMessage;
    blockingCount.value += 1;
  };

  const finish = (options: LoadingOptions = {}) => {
    if (options.blocking === false) {
      backgroundCount.value = Math.max(0, backgroundCount.value - 1);
      return;
    }
    blockingCount.value = Math.max(0, blockingCount.value - 1);
    if (blockingCount.value === 0) message.value = DEFAULT_MESSAGE;
  };

  const track = async <T>(
    task: () => Promise<T>,
    nextMessage?: string,
    options: LoadingOptions = {},
  ): Promise<T> => {
    start(nextMessage, options);
    try {
      return await task();
    } finally {
      finish(options);
    }
  };

  return { pendingCount, isLoading, isBlocking, message, start, finish, track };
}
