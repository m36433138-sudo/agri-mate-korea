import { hasFoot, leadCol, type BookRows } from "./bookCols";

type Cell = string | number | null;
/** 엑셀 시트 하나. bookSheet 로 만든다 */
export type ExcelSheet = { name: string; cells: Cell[][]; /** 표 머리글이 있는 줄 (0부터) */ headRow: number; numCols: number[]; widths: number[] };
const safe = (s: string) => s.replace(/[\\/:*?"<>|[\]]/g, "").trim();

/**
 * 표 정의 → 시트. 숫자 열은 숫자로 넣어 엑셀에서 바로 셈할 수 있고, 들여쓰기는 빈칸 둘씩이다.
 * @param top 표 위에 적을 제목·사업자·기간
 */
export function bookSheet<Row>(name: string, b: BookRows<Row>, top?: { title?: string; company?: string; period?: string }): ExcelSheet {
  const lead = leadCol(b.cols), cells: Cell[][] = top ? [[top.title ?? name], [[top.company, top.period].filter(Boolean).join("  ")], []] : [];
  const headRow = cells.length;
  cells.push(b.cols.map((c) => (c.group && c.group !== c.head ? `${c.group} ${c.head}` : c.head)));
  for (const r of b.rows) {
    const ind = b.kind?.(r) ? 0 : b.indent?.(r) ?? 0;
    cells.push(b.cols.map((c, j) => { const v = c.value(r) ?? null; return j === lead && ind && typeof v === "string" ? `${"  ".repeat(ind)}${v}` : v; }));
  }
  if (hasFoot(b.cols) && b.rows.length) cells.push(b.cols.map((c, j) => (c.foot === undefined ? (j === lead ? b.footLabel ?? "합계" : null) : c.foot)));
  return { name, cells, headRow, numCols: b.cols.flatMap((c, j) => (c.num ? [j] : [])), widths: b.cols.map((c) => (c.grow ? 32 : c.num ? 15 : 12)) };
}

/**
 * 엑셀로 내려받기. xlsx 는 누를 때 받아 온다 (처음 화면이 무거워지지 않게).
 * @param file 파일 이름 (확장자 없이). 예: `계정별원장_${pick.companyName}_${pick.from}_${pick.to}`
 */
export async function bookExcel(file: string, sheets: ExcelSheet[]): Promise<void> {
  const XLSX = await import("xlsx"), wb = XLSX.utils.book_new(), used = new Set<string>();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.cells);
    ws["!cols"] = s.widths.map((wch) => ({ wch }));
    for (const j of s.numCols) for (let i = s.headRow + 1; i < s.cells.length; i++) { const cell = ws[XLSX.utils.encode_cell({ r: i, c: j })]; if (cell && cell.t === "n") cell.z = "#,##0;-#,##0;-"; }
    let name = safe(s.name).slice(0, 31) || "장부";
    for (let n = 2; used.has(name); n++) name = `${name.slice(0, 28)}_${n}`;
    used.add(name);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, `${safe(file) || "장부"}.xlsx`);
}
