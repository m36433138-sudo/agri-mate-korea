import type { SlipForm } from "@/lib/journalViews";
import { money } from "../frame/Money";

export type SlipPrint = {
  /** 전표를 끊은 사업자 이름 */ company?: string;
  /** A4 한 쪽에 찍는 전표 수 (2 또는 3) */ perPage?: 2 | 3;
  /** 전표번호를 찍을지 */ showNo?: boolean;
  /** 결재 칸의 이름 */ approvers?: string[];
  /** 전표 한 장의 줄 수 (slipForms 에 넘긴 값과 같게: 빈 줄로 높이를 맞춘다) */ perSlip?: number;
  printedAt?: Date;
};
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ymd = (d: string) => `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const spaced = (t: string) => t.split("").join(" ");

/** 전표 한 장. 입금·출금 전표는 금액 한 칸, 대체 전표는 차변·대변 두 칸 */
function slipHtml(f: SlipForm, o: Required<Pick<SlipPrint, "showNo" | "approvers" | "perSlip">> & { company?: string }): string {
  const two = f.kind === "transfer", amount = (r: SlipForm["rows"][number]) => (f.kind === "in" ? r.cr : r.dr);
  const body = f.rows.map((r) => `<tr><td>${esc(r.account)}</td><td>${esc(r.partner)}</td><td>${esc(r.memo)}</td>${two ? `<td class="n">${r.dr === null ? "" : money(r.dr, "0")}</td><td class="n">${r.cr === null ? "" : money(r.cr, "0")}</td>` : `<td class="n">${money(amount(r), "0")}</td>`}</tr>`).join("");
  const blank = Array.from({ length: Math.max(0, o.perSlip - f.rows.length) }, () => `<tr class="blank"><td>&nbsp;</td><td></td><td></td><td></td>${two ? "<td></td>" : ""}</tr>`).join("");
  const sum = f.total ? (two ? `<td class="n">${money(f.total.dr, "0")}</td><td class="n">${money(f.total.cr, "0")}</td>` : `<td class="n">${money(f.kind === "in" ? f.total.cr : f.total.dr, "0")}</td>`) : `<td class="next"${two ? ' colspan="2"' : ""}>다음 장으로 이어짐</td>`;
  return `<section class="slip ${f.kind}">
<div class="head"><div class="title"><h1>${spaced(f.title)}</h1><p>${esc(f.company ?? o.company ?? "")}</p></div>
<table class="sign"><tr><th rowspan="2" class="v">결<br>재</th>${o.approvers.map((a) => `<th>${esc(a)}</th>`).join("")}</tr><tr>${o.approvers.map(() => "<td></td>").join("")}</tr></table></div>
<div class="meta"><span>${ymd(f.d)}</span>${o.showNo ? `<span>전표번호 ${String(f.no).padStart(5, "0")}${f.pages > 1 ? ` (${f.page}/${f.pages})` : ""}</span>` : f.pages > 1 ? `<span>${f.page}/${f.pages}</span>` : ""}<span class="grow">${f.partner ? `거래처 ${esc(f.partner)}` : ""}</span></div>
<table class="lines"><colgroup><col style="width:${two ? 22 : 26}%"><col style="width:${two ? 17 : 20}%"><col><col style="width:${two ? 15 : 20}%">${two ? '<col style="width:15%">' : ""}</colgroup>
<thead><tr><th>계정과목</th><th>거래처</th><th>적요</th>${two ? "<th>차변</th><th>대변</th>" : `<th>${f.kind === "in" ? "입금액" : "출금액"}</th>`}</tr></thead>
<tbody>${body}${blank}</tbody><tfoot><tr><th colspan="3">합 계</th>${sum}</tr></tfoot></table></section>`;
}

/**
 * 전표 인쇄 문서 (A4 세로 흑백). 한 쪽에 두 장이나 세 장, 전표 사이에는 자르는 점선.
 * 우리 양식이다: 제목·결재 칸·날짜·번호·거래처, 계정과목·거래처·적요·금액, 합계.
 */
export function slipsHtml(forms: SlipForm[], opt: SlipPrint = {}): string {
  const per = opt.perPage ?? 3, perSlip = opt.perSlip ?? 5, o = { company: opt.company, showNo: opt.showNo !== false, approvers: opt.approvers ?? ["담당", "검토", "승인"], perSlip };
  const at = (opt.printedAt ?? new Date()).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const pages: string[] = [];
  for (let i = 0; i < forms.length; i += per) pages.push(`<div class="page">${forms.slice(i, i + per).map((f) => slipHtml(f, o)).join("")}</div>`);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>전표 ${forms.length}장</title><style>
@page { size: A4 portrait; margin: 9mm 12mm 11mm; @bottom-left { content: "${at.replace(/"/g, "")} 뽑음"; font: 7.5pt sans-serif; color: #555; } @bottom-right { content: counter(page) " / " counter(pages) " 쪽"; font: 7.5pt sans-serif; color: #555; } }
* { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff; font: 9pt/1.3 "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { break-after: page; } .page:last-child { break-after: auto; }
.slip { height: ${per === 3 ? 88 : 132}mm; padding: ${per === 3 ? 3 : 6}mm 0; display: flex; flex-direction: column; break-inside: avoid; }
.slip + .slip { border-top: 0.4pt dashed #888; }
.head { display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; }
.title h1 { margin: 0; font-size: 15pt; letter-spacing: 0.15em; } .title p { margin: 1pt 0 0; font-size: 8.5pt; }
table { border-collapse: collapse; }
.sign th, .sign td { border: 0.5pt solid #000; text-align: center; font-weight: normal; font-size: 8pt; }
.sign th { width: 17mm; height: 5mm; background: #eee; } .sign th.v { width: 6mm; line-height: 1.5; } .sign td { height: ${per === 3 ? 11 : 14}mm; }
.meta { display: flex; gap: 8mm; margin: 2mm 0 1.2mm; font-size: 9pt; } .meta .grow { flex: 1; text-align: right; }
.lines { width: 100%; table-layout: fixed; flex: 1; }
.lines th, .lines td { border: 0.5pt solid #000; padding: 1.5pt 4pt; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.lines thead th, .lines tfoot th { background: #eee; font-weight: 700; text-align: center; }
.lines td.n { text-align: right; font-variant-numeric: tabular-nums; }
.lines tfoot td { font-weight: 700; } .lines td.next { text-align: center; font-weight: normal; font-size: 8pt; }
</style></head><body>${pages.join("") || '<p style="padding:20mm 0;text-align:center">찍을 전표가 없어요.</p>'}</body></html>`;
}
