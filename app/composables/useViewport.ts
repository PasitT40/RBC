/** จุดตัดหน้าจอต้องตรงกับ media query ใน main.css */
const PHONE_QUERY = "(max-width: 720px)";
const COMPACT_QUERY = "(max-width: 1100px)";

let isListening = false;

/** HTML ที่ generate ไว้เป็นแบบ desktop เสมอ จึงอ่านขนาดจอจริงหลัง mount เพื่อให้ hydration ตรงกัน */
export function useViewport() {
  const isPhone = useState("viewport:phone", () => false);
  const isCompact = useState("viewport:compact", () => false);

  onMounted(() => {
    if (isListening) return;
    isListening = true;
    for (const [query, state] of [[PHONE_QUERY, isPhone], [COMPACT_QUERY, isCompact]] as const) {
      const media = window.matchMedia(query);
      state.value = media.matches;
      media.addEventListener("change", (event) => { state.value = event.matches; });
    }
  });

  return { isPhone, isCompact };
}
