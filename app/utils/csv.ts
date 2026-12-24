/**
 * ข้อความที่ขึ้นต้นด้วยอักขระเหล่านี้ โปรแกรมตารางจะรันเป็นสูตร จึงใส่ ' นำหน้า
 * ตัวเลขธรรมดาอย่าง -500 และขีดเดี่ยวที่แปลว่าไม่มีข้อมูล ต้องคงเดิม
 */
const toSafeCell = (cell: string | number): string => {
  const text = String(cell);
  return typeof cell === "string" && /^[=+\-@\t\r]/.test(text) && !/^-(\d+(\.\d+)?)?$/.test(text) ? `'${text}` : text;
};

export const toCsv = (rows: (string | number)[][]): string =>
  rows.map((line) => line.map((cell) => `"${toSafeCell(cell).replace(/"/g, "\"\"")}"`).join(",")).join("\n");

/** ใส่ BOM ให้ Excel อ่านภาษาไทยได้ */
export const downloadCsv = (fileName: string, rows: (string | number)[][]) => {
  const url = URL.createObjectURL(new Blob([`\uFEFF${toCsv(rows)}`], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};
