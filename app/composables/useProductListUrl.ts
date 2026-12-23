/** หน้ารายการสินค้าล่าสุดพร้อมตัวกรอง ใช้กลับไปที่เดิมหลังแก้ไขสินค้า */
export const useProductListUrl = () => useState("products:list-url", () => "/products");
