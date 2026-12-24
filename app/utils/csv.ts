export const toCsv = (rows: (string | number)[][]): string =>
  rows.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, "\"\"")}"`).join(",")).join("\n");

/** ใส่ BOM ให้ Excel อ่านภาษาไทยได้ */
export const downloadCsv = (fileName: string, rows: (string | number)[][]) => {
  const url = URL.createObjectURL(new Blob([`\uFEFF${toCsv(rows)}`], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};
