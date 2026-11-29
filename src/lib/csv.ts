/**
 * Uma célula de CSV, entre aspas. Um texto que comece por = + - @ (ou tab/enter)
 * seria uma fórmula no Excel: com um apóstrofo à frente, o Excel mostra-o como texto.
 */
export function csvCell(v: string | number) {
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

/** CSV para o Excel em português: BOM (acentos) e ";" a separar as colunas. */
export function toCsv(rows: (string | number)[][]) {
  return "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
}
