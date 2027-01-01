import { money } from "@/components/ledger/frame";
import { SRC_LABEL, md, missingText, moveTime, staleText, weekday, type DailyView, type FundFlow, type MoveSum } from "@/lib/funds";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number | null | undefined, unknown = "") => (v === null || v === undefined ? unknown : money(v));
const tr = (cells: (string | [string, string])[], cls = "") => `<tr${cls ? ` class="${cls}"` : ""}>${cells.map((c) => (Array.isArray(c) ? `<td class="${c[1]}">${esc(c[0])}</td>` : `<td>${esc(c)}</td>`)).join("")}</tr>`;
const table = (heads: [string, string?][], widths: (number | null)[], body: string) =>
  `<table><colgroup>${widths.map((w) => `<col${w ? ` style="width:${w}mm"` : ""}>`).join("")}</colgroup><thead><tr>${heads.map(([h, c]) => `<th${c ? ` class="${c}"` : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;
const none = (span: number, text: string) => `<tr><td class="empty" colspan="${span}">${esc(text)}</td></tr>`;

export type DailyPaper = {
  view: DailyView; /** 오늘이 아닌 날을 찍으면 어음·차입금이 그날 것이 아니라고 적는다 */ past?: boolean; company: string; branch?: string; /** 요약용이면 같은 상대를 한 줄로 묶은 것 */ sums?: MoveSum[]; week: { rows: FundFlow[]; total: number; lateTotal?: number };
  /** 결재 칸 이름 (왼쪽부터) */ signers?: string[]; printedAt?: Date;
};
/**
 * 경리일보 한 장 (A4 세로, 흑백): 결재 칸, 현금·예금의 전일·입금·출금·당일 잔액, 어음·차입금 잔액, 오늘 들고 난 돈, 앞으로 7일 나갈 돈.
 * 화면과 같은 값(DailyView)만 찍는다. 모르는 값은 「모름」, 권한이 없어 못 본 것은 그렇게 적는다.
 */
export function dailyHtml({ view: v, past, company, branch, sums, week, signers = ["담당", "검토", "대표"], printedAt = new Date() }: DailyPaper): string {
  const at = printedAt.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const R = "r", four = (x: { prev: number; in: number; out: number; balance: number } | null) => (x ? [[n(x.prev), R], [n(x.in), R], [n(x.out), R], [n(x.balance), R]] : [["", R], ["", R], ["", R], ["모름", R]]) as [string, string][];
  const cashRows = v.cash === null ? none(7, "현금 출납부는 볼 권한이 없어 빠졌어요.") : !v.cash.length ? "" : v.cash.map((c) => tr(["현금", `${c.branch} 금고`, [n(c.prev), R], [n(c.in), R], [n(c.out), R], [n(c.bal), R], ""])).join("");
  const bankRows = v.accounts.length ? v.accounts.map((a) => tr(["예금", `${a.name}${a.masked ? ` (${a.bank ?? ""} ${a.masked})`.replace("( ", "(") : ""}`, [n(a.prev, "모름"), R], [n(a.in), R], [n(a.out), R], [n(a.bal, "모름"), R], a.last_on ? `${md(a.last_on)} 거래까지` : "거래 없음"])).join("") : none(7, "등록한 통장이 없어요.");
  const money1 = table([["구분"], ["계좌"], ["전일잔액", R], ["입금(증가)", R], ["출금(감소)", R], ["당일잔액", R], ["비고"]], [13, null, 27, 25, 25, 27, 24],
    `${cashRows}${v.cashSum && v.cash && v.cash.length > 1 ? tr(["", "현금 계", ...four(v.cashSum), ""], "sub") : ""}${bankRows}${v.accounts.length > 1 ? tr(["", "예금 계", ...four(v.bank), ""], "sub") : ""}${tr(["", v.cashSum ? "현금과 예금 합계" : "예금 합계", ...four(v.total), ""], "total")}`);
  const bills = v.bills === null ? none(3, "볼 권한이 없어 빠졌어요.") : v.bills.length ? v.bills.map((b) => tr([`얀마 ${b.branch}`, b.due_on ? `${b.due_on}${b.late ? " 지남" : ""}` : "만기 모름", [n(b.left), R]])).join("") + tr(["계", "", [n(v.billSum), R]], "total") : none(3, "남은 어음이 없어요.");
  const loans = v.loans === null ? none(3, "볼 권한이 없어 빠졌어요.") : v.loans.length ? v.loans.map((l) => tr([l.name, l.maturity ?? "", [n(l.bal), R]])).join("") + tr(["계", "", [n(v.loanSum), R]], "total") : none(3, "대출이 없어요.");
  const moves = sums
    ? table([["통장·현금"], ["상대"], ["건수", R], ["입금", R], ["출금", R]], [34, null, 14, 30, 30], sums.length ? sums.map((s) => tr([s.account, s.party, [String(s.n), R], [s.dir === "in" ? n(s.amount) : "", R], [s.dir === "out" ? n(s.amount) : "", R]])).join("") + tr(["합계", "", [String(v.moves.length), R], [n(v.moveIn), R], [n(v.moveOut), R]], "total") : none(5, "이날 들고 난 돈이 없어요."))
    : table([["시각"], ["통장·현금"], ["상대"], ["적요"], ["입금", R], ["출금", R]], [12, 30, 34, null, 27, 27], v.moves.length ? v.moves.map((m) => tr([moveTime(m.at), m.account, m.party ?? "", `${m.memo ?? ""}${m.src === "bank" && !m.sorted ? " (정리 전)" : ""}`.trim(), [m.dir === "in" ? n(m.amount) : "", R], [m.dir === "out" ? n(m.amount) : "", R]])).join("") + tr(["합계", "", "", `${v.moves.length}건`, [n(v.moveIn), R], [n(v.moveOut), R]], "total") : none(6, "이날 들고 난 돈이 없어요."));
  const next = table([["날짜"], ["구분"], ["내용"], ["나갈 돈", R]], [32, 30, null, 30], week.rows.length ? week.rows.map((r) => tr([`${md(r.on)}(${weekday(r.on)})${r.late ? " 기한 지남" : ""}`, SRC_LABEL[r.src], r.title, [n(r.amount), R]])).join("") + tr(["합계", "", `${week.rows.length}건${week.lateTotal ? ` (기한 지난 것 ${n(week.lateTotal)} 포함)` : ""}`, [n(week.total), R]], "total") : none(4, "7일 안에 나가기로 적힌 돈이 없어요."));
  const notes = [staleText(v), v.bankUnknown.length ? `${v.bankUnknown.join(", ")}은 이날 잔액을 몰라 합계에 넣지 않았어요(기준일 전).` : null, v.gaps.length ? `${v.gaps.join(", ")}은 은행이 찍은 잔액과 이어지지 않는 줄이 있어요. 통장 화면에서 빠진 거래를 확인해 주세요.` : null,
    past ? "지난 날짜의 일보예요. 통장과 현금은 그날 잔액이고, 지급어음과 차입금은 뽑은 때 남은 금액이에요." : null,
    v.hidden ? `급여라서 가린 통장 줄 ${v.hidden}건은 목록에 없어요(잔액에는 들어 있어요).` : null, missingText(v.missing),
    "나갈 돈은 예상이에요: 적혀 있는 약속·기한·계획만 들어 있고 월급·세금·대출 만기 원금은 들어 있지 않아요."].filter(Boolean);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>경리일보 ${esc(v.on)}</title><style>
@page { size: A4 portrait; margin: 12mm 12mm 14mm; @bottom-left { content: "${at.replace(/"/g, "")} 뽑음"; font: 8pt sans-serif; color: #444; } @bottom-right { content: counter(page) " / " counter(pages) " 쪽"; font: 8pt sans-serif; color: #444; } }
* { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff; font: 8.5pt/1.3 "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.top { display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; margin-bottom: 4mm; }
.title { font-size: 18pt; font-weight: 700; letter-spacing: 0.5em; }
.meta { margin-top: 2mm; font-size: 9.5pt; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th, td { padding: 2pt 3.5pt; border: 0.4pt solid #777; overflow-wrap: anywhere; vertical-align: top; }
th { background: #eee; font-weight: 700; white-space: nowrap; text-align: left; border-top: 0.8pt solid #000; }
.r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
tr { break-inside: avoid; }
tr.sub td { font-weight: 700; background: #f6f6f6; }
tr.total td { font-weight: 700; background: #eee; border-bottom: 0.8pt solid #000; }
td.empty { text-align: center; color: #444; padding: 5pt 0; }
table.sign { width: auto; }
table.sign th { width: 19mm; text-align: center; padding: 1.5pt 0; border-top: 0.4pt solid #777; }
table.sign td { height: 15mm; }
h2 { margin: 4mm 0 1.2mm; font-size: 9.5pt; }
h2 small { font-weight: normal; font-size: 8pt; color: #333; }
.two { display: flex; gap: 4mm; } .two > div { flex: 1; min-width: 0; }
.notes { margin: 3mm 0 0; padding: 0; list-style: none; font-size: 7.5pt; color: #333; }
.notes li::before { content: "※ "; }
.memo { margin-top: 3mm; border: 0.4pt solid #777; height: 16mm; padding: 2pt 4pt; font-size: 8pt; color: #333; }
</style></head><body>
<div class="top"><div><div class="title">경리일보</div><div class="meta">${esc(v.on.replace(/-/g, "."))} (${weekday(v.on)}) &nbsp; ${esc(company)}${branch ? ` · ${esc(branch)}` : ""}</div></div>
<table class="sign"><thead><tr>${signers.map((s) => `<th>${esc(s)}</th>`).join("")}</tr></thead><tbody><tr>${signers.map(() => "<td></td>").join("")}</tr></tbody></table></div>
<h2>1. 현금과 예금</h2>${money1}
<div class="two"><div><h2>2. 지급어음 <small>남은 금액</small></h2>${table([["어음"], ["만기일"], ["잔액", R]], [null, 26, 27], bills)}</div><div><h2>3. 차입금 <small>남은 원금</small></h2>${table([["대출"], ["만기일"], ["잔액", R]], [null, 22, 27], loans)}</div></div>
<h2>4. 오늘 들고 난 돈 <small>${sums ? "같은 상대끼리 묶음" : "줄마다"}</small></h2>${moves}
<h2>5. 앞으로 7일 안에 나갈 돈 <small>예상</small></h2>${next}
<div class="memo">특기사항</div>
<ul class="notes">${notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
</body></html>`;
}
