/** โฮสต์เติม / ท้ายลิงก์เมื่อรีโหลดหน้า เช่น /products/create/ จึงต้องตัดออกก่อนเทียบ */
export const trimPath = (path: string): string => path.replace(/\/+$/, "") || "/";
