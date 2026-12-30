import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { hasFoot, headGroups, leadCol, type BookCol, type BookRows } from "./bookCols";
import { money } from "./Money";

export type PrintBook<Row> = BookRows<Row> & {
  /** 장부 이름 (계정별 원장, 합계잔액시산표 …) */
  title: string;
  /** 사업자 이름 (pick.companyName) */
  company?: string;
  /** 기간 글 (pick.periodText) 또는 「2026.12.31 현재」 */
  period?: string;
  /** 제목 아래 작은 글 (계정 이름, 지점, 조건) */
  sub?: string;
  /** 표 아래 덧붙이는 글 (모르는 값, 세무사 확인 전 …) */
  notes?: string[];
  /** 가로로 찍기. 안 적으면 열이 많을 때만 저절로 가로 */
  landscape?: boolean;
  /** 뽑은 때 (기본: 지금, 한국 시각) */
  printedAt?: Date;
};
/** 같은 문서에 이어 찍을 표. printSection 으로 만든다 */
export type PrintSection = { html: string };

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cellText = <Row,>(c: BookCol<Row>, v: string | number | null | undefined) => (typeof v === "number" ? (c.num ? money(v) : String(v)) : v ?? "");
const right = <Row,>(c: BookCol<Row>) => (c.align ?? (c.num ? "right" : "left"));

/** 종이에서의 열 너비(mm): 금액 열은 굵은 백억 자리(소계·합계)까지 들어가게 30, 글 열은 화면 너비(rem)에 맞춰. grow 열은 남는 자리 */
const paper = <Row,>(c: BookCol<Row>): number | null => (c.grow ? null : c.num ? 30 : Math.round((parseFloat(c.width ?? "") || 6.5) * 3.2));
const fixedWidth = <Row,>(cols: BookCol<Row>[]) => cols.filter((c) => !c.noPrint).reduce((s, c) => s + (paper(c) ?? 0), 0);
/** 세로 종이(쓸 수 있는 너비 186mm)에 글 열 자리가 36mm 도 안 남으면 가로로 */
export const needsLandscape = <Row,>(cols: BookCol<Row>[]) => fixedWidth(cols) > 150;

/** 표 하나의 HTML. 제목 줄은 thead 안에 있어 쪽마다 되풀이된다 */
function tableHtml<Row>(b: BookRows<Row>, top: string): string {
  const cols = b.cols.filter((c) => !c.noPrint), lead = leadCol(cols), groups = headGroups(cols);
  const head = `${top ? `<tr class="top"><th colspan="${cols.length}">${top}</th></tr>` : ""}${groups ? `<tr class="g">${groups.map((g) => `<th colspan="${g.span}"${g.label ? "" : ' class="none"'}>${esc(g.label)}</th>`).join("")}</tr>` : ""}<tr class="h">${cols.map((c) => `<th class="${right(c)}">${esc(c.head)}</th>`).join("")}</tr>`;
  const body = b.rows.map((r) => {
    const k = b.kind?.(r), ind = k ? 0 : Math.min(3, b.indent?.(r) ?? 0);
    return `<tr${k ? ` class="${k}"` : ""}>${cols.map((c, j) => `<td class="${right(c)}${c.num ? " n" : ""}"${j === lead && ind ? ` style="padding-left:${4 + ind * 10}pt"` : ""}>${esc(cellText(c, c.value(r)))}</td>`).join("")}</tr>`;
  }).join("");
  const foot = hasFoot(cols) && b.rows.length ? `<tr class="total foot">${cols.map((c, j) => `<td class="${c.foot === undefined ? "left" : right(c)}${c.num ? " n" : ""}">${esc(c.foot === undefined ? (j === lead ? b.footLabel ?? "합계" : "") : cellText(c, c.foot))}</td>`).join("")}</tr>` : "";
  return `<table><colgroup>${cols.map((c) => { const w = paper(c); return `<col${w === null ? "" : ` style="width:${w}mm"`}>`; }).join("")}</colgroup><thead>${head}</thead><tbody>${body || `<tr><td class="empty" colspan="${cols.length}">이 조건에는 줄이 없어요.</td></tr>`}${foot}</tbody></table>`;
}

/** 인쇄할 문서의 HTML (A4 흑백). 시험과 미리보기에서도 쓴다 */
export const printSection = <Row,>(b: BookRows<Row> & { heading?: string }): PrintSection => ({ html: `${b.heading ? `<h2>${esc(b.heading)}</h2>` : ""}${tableHtml(b, "")}` });
export function bookHtml<Row>(b: PrintBook<Row>, more: PrintSection[] = []): string {
  const at = (b.printedAt ?? new Date()).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const top = `<div class="title">${esc(b.title)}</div><div class="meta"><span>${esc(b.company ?? "")}${b.sub ? `${b.company ? " · " : ""}${esc(b.sub)}` : ""}</span><span>${esc(b.period ?? "")}</span></div>`;
  const sections = [tableHtml(b, top), ...more.map((s) => s.html)].join("");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(b.title)}${b.period ? ` ${esc(b.period)}` : ""}</title><style>
@page { size: A4 ${b.landscape ?? needsLandscape(b.cols) ? "landscape" : "portrait"}; margin: 14mm 12mm 16mm;
  @bottom-left { content: "${at.replace(/"/g, "")} 뽑음"; font: 8pt sans-serif; color: #444; }
  @bottom-right { content: counter(page) " / " counter(pages) " 쪽"; font: 8pt sans-serif; color: #444; } }
* { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff; font: 9pt/1.35 "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: 2.5pt 4pt; border-bottom: 0.4pt solid #999; overflow-wrap: anywhere; vertical-align: top; }
tr.top th { border: 0; padding: 0 0 6pt; font-weight: normal; }
.title { font-size: 15pt; font-weight: 700; text-align: center; letter-spacing: 0.3em; padding-bottom: 5pt; }
.meta { display: flex; justify-content: space-between; gap: 12pt; font-size: 9pt; }
tr.h th, tr.g th { border-top: 0.8pt solid #000; border-bottom: 0.8pt solid #000; background: #eee; font-weight: 700; white-space: nowrap; }
tr.g th { border-bottom: 0.4pt solid #999; text-align: center; }
tr.g th + th, tr.g th.none + th { border-left: 0.4pt solid #999; }
tr.g + tr.h th { border-top: 0; }
.left { text-align: left; } .right { text-align: right; } .center { text-align: center; }
td.n { font-variant-numeric: tabular-nums; white-space: nowrap; }
tr.group td { font-weight: 700; background: #f3f3f3; }
tr.sub td { font-weight: 700; border-top: 0.4pt solid #000; }
tr.total td { font-weight: 700; border-top: 0.8pt solid #000; border-bottom: 0.8pt solid #000; background: #eee; }
td.empty { text-align: center; padding: 24pt 0; color: #444; }
h2 { margin: 12pt 0 4pt; font-size: 10.5pt; }
.notes { margin: 8pt 0 0; padding: 0; list-style: none; font-size: 8pt; color: #333; }
.notes li::before { content: "※ "; }
</style></head><body>${sections}${b.notes?.length ? `<ul class="notes">${b.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</body></html>`;
}
/**
 * 장부 인쇄 (A4 흑백): 제목·사업자·기간과 열 머리글이 쪽마다 되풀이되고, 아래에 쪽 번호와 뽑은 때가 찍힌다.
 * 화면에 보이는 100줄이 아니라 넘겨준 rows 를 모두 찍으므로, 나눠 읽는 장부는 다 읽은 줄을 넘긴다.
 * @param more 같은 문서에 이어 찍을 표: [printSection({ heading: "부채", cols, rows })]
 */
export function printBook<Row>(b: PrintBook<Row>, more: PrintSection[] = []) {
  printHtmlDocument(bookHtml(b, more));
}
