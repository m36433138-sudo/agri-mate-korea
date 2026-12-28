/**
 * 급여 화면의 타입과 순수 규칙. 금액은 모두 서버(0147)가 셈하고, 여기서는 보여 줄 말·비교·엑셀 줄만 만든다.
 * 금액이 든 것은 알림·주소·기기 저장소에 절대 넣지 않는다.
 */
export type Side = "지급" | "공제" | "회사부담";
export type SlipLine = { id: string; item_code: string; seq: number; side: Side; name: string; qty: number | null; unit: string | null; formula: string | null; calc_amount: number; amount: number; tax_free_amount: number; fix_reason: string | null; manual: boolean; filled: boolean };
export type Paid = { on: string; method: string; bank: boolean } | null;
export type Amounts = Record<string, number>;
export type Slip = {
  id: string; run_id: string; employee_id: string; emp_name: string; emp_no: string; branch: string | null; job: string | null; hourly_wage: number; monthly_hours: number; ordinary_pay: number;
  work_days: number; real_min: number; ot_min: number; night_min: number; hol_min: number; hol_over_min: number; absent_min: number; law_pay: number; old_pay: number;
  gross: number; tax_free: number; deducted: number; net: number; company_cost: number; memo: string | null;
  issued_at: string | null; issued_how: string | null; first_viewed_at: string | null; question: string | null; question_at: string | null; answer: string | null; answered_by_name: string | null;
  changed: boolean; prev: Amounts | null; prev_net: number | null; user: boolean; bank: string | null; lines: SlipLine[]; paid: Paid; compare: { amounts: Amounts; reason: string | null } | null;
};
export type PayCheck = { level: "block" | "warn"; key: string; text: string; url?: string | null; employee_id?: string };
export type PayRun = { id: string; company_id: string; pay_month: string; status: "작성중" | "확정"; basis: OtBasis; pay_date: string; head_count: number; gross: number; tax_free: number; deducted: number; net: number; company_cost: number; rev: number; confirmed_by_name: string | null; confirmed_at: string | null };
export type Remit = { id: string; kind: string; base_month: string; due_on: string; employee_part: number; company_part: number; billed: number | null; diff_note: string | null; paid_on: string | null; paid_amount: number | null; bank: boolean };
export type PayFix = { run_id: string; slip_id: string; parent: string; name: string; reason: string; pay_date: string; net: number; issued_at: string; viewed_at: string | null; paid: Paid };
export type PayMonth = {
  company: { id: string; name: string } | null; month: string; can: boolean; settings: PaySettings | null; pay_date: string | null;
  work: { status: "확정" | "다시 엶" | "아직"; from: string | null; to: string | null; by: string | null; at: string | null };
  no_terms: { id: string; name: string }[]; run: PayRun | null; prev_month: string | null; checks: PayCheck[]; slips: Slip[]; fixes: PayFix[]; remits: Remit[];
  log: { at: string; who: string | null; action: string; note: string | null }[];
};
export type OtBasis = "법" | "지금 방식" | "큰 쪽";
export type PaySettings = { first_month: string; pay_day: number; pay_month_offset: number; holiday_shift: "앞" | "뒤"; withholding_cycle: "매월" | "반기"; filer: "세무사" | "직접"; ot_basis: OtBasis; account_note: string | null };
export type PayMonths = {
  level: "view" | "edit" | "owner"; companies: { id: string; name: string; first_month: string | null }[];
  runs: { id: string; company_id: string; month: string; status: "작성중" | "확정"; pay_date: string; people: number; issued: number; unpaid: number; questions: number; compared: number }[];
};
export type DocLine = { side: "지급" | "공제"; code: string; name: string; qty: number | null; unit: string | null; formula: string | null; amount: number; tax_free: number; was: number | null };
export type PayDoc = {
  id: string; kind: "급여" | "정정"; parent_id: string | null; reason: string | null; month: string; pay_date: string; company: string; ceo: string | null; name: string; emp_no: string; birth: string | null; join: string | null; branch: string | null; job: string | null;
  period_from: string | null; period_to: string | null; hourly: number; monthly_hours: number; ordinary: number; work_days: number; real_min: number; ot_min: number; night_min: number; hol_min: number; hol_over_min: number; absent_min: number;
  lines: DocLine[]; gross: number; deducted: number; net: number; diff: number | null; memo: string | null; issued_at: string | null; issued_how: string | null; viewed_at: string | null;
  question: string | null; question_at: string | null; answer: string | null; answered_by: string | null; answered_at: string | null; corrections: { id: string; issued_at: string }[];
};
export type MySlip = { id: string; kind: "급여" | "정정"; month: string; pay_date: string; company: string; issued_at: string; viewed: boolean; answered: boolean };

export const won = (n: number | null | undefined) => (n == null ? "" : `${n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("ko-KR")}원`);
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("ko-KR")}원`;
/** 숫자만 뽑은 금액. 빈 칸은 null (0원과 다르다) */
export const readWon = (s: string): number | null => { const d = s.replace(/[^\d]/g, ""); return d ? Number(d) : null; };
export const monthLabel = (m: string) => `${Number(m.slice(0, 4))}년 ${Number(m.slice(5, 7))}월`;
export const monthShort = (m: string) => `${Number(m.slice(5, 7))}월`;
export const dayText = (iso: string | null | undefined) => (iso ? `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일` : "");
/** "2026-07-01" → "2026년 7월 1일부터" */
export const fromText = (iso: string) => `${monthLabel(iso)} ${Number(iso.slice(8, 10))}일부터`;
/** 서버 시각(UTC) → 한국 날짜와 시각 */
export function atText(iso: string | null | undefined): string {
  if (!iso) return "";
  const k = new Date(Date.parse(iso) + 9 * 3600_000).toISOString();
  return `${dayText(k)} ${k.slice(11, 16)}`;
}
export const shiftMonth = (m: string, n: number) => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };

export const amountsOf = (s: Pick<Slip, "lines">): Amounts => s.lines.reduce<Amounts>((a, l) => { a[l.item_code] = (a[l.item_code] ?? 0) + l.amount; return a; }, {});
/** 지난달과 달라진 항목 (공제는 더 떼면 +). 처음이면 null. 소득세를 아직 안 넣었으면 세금 두 줄은 세지 않는다(SQL _payroll_changed 와 같게) */
export function changesOf(s: Slip): { name: string; diff: number }[] | null {
  if (!s.prev) return null;
  const now = amountsOf(s), names = new Map(s.lines.map((l) => [l.item_code, l.name]));
  const codes = new Set([...Object.keys(now), ...Object.keys(s.prev)]);
  const noTax = s.lines.some((l) => l.item_code === "itax" && !l.filled);
  return [...codes].filter((c) => !c.endsWith("_co") && !(noTax && (c === "itax" || c === "ltax"))).map((c) => ({ code: c, name: names.get(c) ?? ITEM_NAME[c] ?? c, diff: (now[c] ?? 0) - (s.prev![c] ?? 0) }))
    .filter((x) => x.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).map(({ name, diff }) => ({ name, diff }));
}
export const ITEM_NAME: Record<string, string> = {
  base: "기본급", meal: "식대", car: "자가운전보조금", childcare: "보육수당", duty: "직책수당", skill: "기술수당", allowance: "수당", fixed_ot: "고정연장수당", ot: "연장수당", ot_gap: "고정연장 차액", extra: "더 일한 시간", night: "야간수당", hol: "휴일수당", hol_over: "휴일수당(8시간 넘음)", ot_old: "연장수당",
  absent: "결근·무급", leave_pay: "연차수당", bonus: "상여금", other_pay: "그 밖의 지급", np: "국민연금", hi: "건강보험", ltc: "장기요양", ei: "고용보험", itax: "소득세", ltax: "지방소득세", other_ded: "그 밖의 공제",
};

export type PayStep = "settings" | "work" | "prepare" | "stale" | "blocks" | "confirm" | "issue" | "pay" | "remit" | "done";
/** 지금 할 일 하나 */
export function nextStep(m: PayMonth): PayStep {
  if (m.run?.status === "확정") {
    if (m.slips.some((s) => !s.issued_at)) return "issue";
    if (m.slips.some((s) => s.net > 0 && !s.paid) || m.fixes.some((f) => f.net > 0 && !f.paid)) return "pay";
    return m.remits.some((r) => !r.paid_on) ? "remit" : "done";
  }
  if (!m.settings) return "settings";
  if (m.work.status !== "확정") return "work";
  if (!m.run) return "prepare";
  const blocks = m.checks.filter((c) => c.level === "block");
  if (blocks.some((c) => c.key === "stale")) return "stale";
  return blocks.length ? "blocks" : "confirm";
}

// ───────── 세무사 급여대장과 맞춰 보기 ─────────
export const COMPARE_ITEMS: { key: string; label: string; words: RegExp }[] = [
  { key: "gross", label: "지급 합계", words: /지급합계|지급액계|지급총액|급여합계|총지급/ }, { key: "np", label: "국민연금", words: /국민연금/ }, { key: "hi", label: "건강보험", words: /건강보험/ }, { key: "ltc", label: "장기요양", words: /장기요양|요양보험/ },
  { key: "ei", label: "고용보험", words: /고용보험/ }, { key: "itax", label: "소득세", words: /^소득세|갑근세|근로소득세/ }, { key: "ltax", label: "지방소득세", words: /지방소득세|주민세/ }, { key: "deducted", label: "공제 합계", words: /공제합계|공제액계|공제총액/ }, { key: "net", label: "줄 돈", words: /차인지급|실지급|실수령|차감지급/ },
];
export function oursOf(s: Slip): Amounts { const a = amountsOf(s); return { gross: s.gross, np: a.np ?? 0, hi: a.hi ?? 0, ltc: a.ltc ?? 0, ei: a.ei ?? 0, itax: a.itax ?? 0, ltax: a.ltax ?? 0, deducted: s.deducted, net: s.net }; }
/** 세무사 금액에서 우리 금액을 뺀 것 (세무사가 적은 칸만) */
export function compareSlip(s: Slip): { key: string; label: string; theirs: number; ours: number; diff: number }[] {
  if (!s.compare) return [];
  const ours = oursOf(s);
  return COMPARE_ITEMS.filter((c) => s.compare!.amounts[c.key] != null).map((c) => ({ key: c.key, label: c.label, theirs: s.compare!.amounts[c.key], ours: ours[c.key], diff: s.compare!.amounts[c.key] - ours[c.key] }));
}
/** 끝까지 맞춰 본 사람인지: 실제로 받는 돈(또는 지급·공제 합계)을 넣었을 때만. 소득세만 옮겨 적으면 늘 같게 나온다 */
export const compareFull = (s: Pick<Slip, "compare">) => !!s.compare && (s.compare.amounts.net != null || (s.compare.amounts.gross != null && s.compare.amounts.deducted != null));
export function compareSummary(slips: Slip[]): { filled: number; people: number; full: number; diffs: number; ok: boolean } {
  const done = slips.filter((s) => s.compare), off = done.map((s) => compareSlip(s).filter((c) => c.diff !== 0).length);
  const full = slips.filter(compareFull).length, diffs = off.reduce((a, b) => a + b, 0);
  return { filled: done.length, people: slips.length, full, diffs, ok: slips.length > 0 && full === slips.length && diffs === 0 };
}
/** 세무사 엑셀에서 복사해 붙인 표 읽기: 머리줄의 항목 이름과 이름 칸을 찾는다. 못 읽은 이름은 따로 돌려준다 */
export function readCompareTable(text: string, people: { id: string; name: string }[]): { rows: { employee_id: string; name: string; amounts: Amounts }[]; unknown: string[]; columns: string[]; error: string | null } {
  const grid = text.replace(/\r/g, "").split("\n").map((l) => l.split("\t").map((c) => c.trim())).filter((r) => r.some(Boolean));
  const squeeze = (s: string) => s.replace(/[\s()·]/g, "");
  let at = -1, cols: [number, string][] = [], nameCol = -1;
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const found: [number, string][] = [];
    grid[i].forEach((c, x) => { const hit = COMPARE_ITEMS.find((k) => k.words.test(squeeze(c)) && !(k.key === "itax" && /지방/.test(c))); if (hit && !found.some(([, k]) => k === hit.key)) found.push([x, hit.key]); });
    const n = grid[i].findIndex((c) => /^(성명|이름|사원명|성함)$/.test(squeeze(c)));
    if (found.length > cols.length && n >= 0) { at = i; cols = found; nameCol = n; }
  }
  if (at < 0) return { rows: [], unknown: [], columns: [], error: "이름 칸과 항목 이름(국민연금, 소득세 …)이 든 머리줄까지 같이 복사해 주세요" };
  const rows: { employee_id: string; name: string; amounts: Amounts }[] = [], unknown: string[] = [];
  for (const r of grid.slice(at + 1)) {
    const name = squeeze(r[nameCol] ?? "");
    if (!name || /합계|^계$|소계/.test(name)) continue;
    const p = people.filter((x) => squeeze(x.name) === name);
    if (p.length !== 1 || rows.some((x) => x.employee_id === p[0].id)) { unknown.push(name); continue; }
    const amounts: Amounts = {};
    for (const [x, k] of cols) { const v = (r[x] ?? "").replace(/[,\s원]/g, ""); if (/^-?\d+$/.test(v)) amounts[k] = Number(v); else if (v === "-") amounts[k] = 0; }
    if (Object.keys(amounts).length) rows.push({ employee_id: p[0].id, name: p[0].name, amounts });
  }
  return { rows, unknown, columns: cols.map(([, k]) => COMPARE_ITEMS.find((c) => c.key === k)!.label), error: rows.length || unknown.length ? null : "금액이 든 줄을 찾지 못했어요" };
}

// ───────── 엑셀 줄 ─────────
const hours = (m: number) => Math.round((m / 60) * 100) / 100;
/** 임금대장 (근로기준법 시행령 27조의 순서). 급여 담당만 받고, 받을 때마다 기록이 남는다 */
export function ledgerRows(m: PayMonth): (string | number)[][] {
  const pays = new Map<string, string>(), cuts = new Map<string, string>(), cos = new Map<string, string>();
  for (const s of m.slips) for (const l of s.lines) (l.side === "지급" ? pays : l.side === "공제" ? cuts : cos).set(l.item_code, ITEM_NAME[l.item_code] ?? l.name.replace(/\(회사\)/, ""));
  const head = ["이름", "사원번호", "지점", "하는 일", "통상시급", "한 달 기준 시간", "일한 날", "일한 시간", "연장 시간", "야간 시간", "휴일 시간(8시간까지)", "휴일 시간(넘음)", "결근·무급 시간", ...pays.values(), "지급 합계", "그중 비과세", ...cuts.values(), "공제 합계", "줄 돈", ...[...cos.keys()].map((k) => `회사 부담 ${ITEM_NAME[k.replace(/_co$/, "")] ?? cos.get(k)}`), "회사 부담 합계"];
  const rows = m.slips.map((s) => { const a = amountsOf(s); return [s.emp_name, s.emp_no, s.branch ?? "", s.job ?? "", s.hourly_wage, s.monthly_hours, s.work_days, hours(s.real_min), hours(s.ot_min), hours(s.night_min), hours(s.hol_min), hours(s.hol_over_min), hours(s.absent_min), ...[...pays.keys()].map((k) => a[k] ?? 0), s.gross, s.tax_free, ...[...cuts.keys()].map((k) => a[k] ?? 0), s.deducted, s.net, ...[...cos.keys()].map((k) => a[k] ?? 0), s.company_cost]; });
  const sum = head.map((_, i) => (i < 13 ? (i === 0 ? "합계" : "") : rows.reduce((n, r) => n + Number(r[i] || 0), 0)));
  return [head, ...rows, sum];
}
/** 이름 없는 합계: 세무사 자료·분개용 */
export function totalRows(m: PayMonth): (string | number)[][] {
  const t = new Map<string, { side: Side; name: string; sum: number; sort: number }>();
  let i = 0;
  for (const s of m.slips) for (const l of s.lines) { const x = t.get(l.item_code) ?? { side: l.side, name: l.side === "회사부담" ? l.name : ITEM_NAME[l.item_code] ?? l.name, sum: 0, sort: i++ }; x.sum += l.amount; t.set(l.item_code, x); }
  const of = (side: Side) => [...t.values()].filter((x) => x.side === side && x.sum !== 0).sort((a, b) => a.sort - b.sort).map((x) => [side, x.name, x.sum]);
  const r = m.run;
  return [["구분", "항목", "금액"], ["", "사람 수", m.slips.length], ...of("지급"), ["지급", "합계", r?.gross ?? 0], ["지급", "그중 비과세", r?.tax_free ?? 0], ...of("공제"), ["공제", "합계", r?.deducted ?? 0], ["", "직원에게 줄 돈", r?.net ?? 0], ...of("회사부담"), ["회사부담", "합계", r?.company_cost ?? 0]];
}
export type TransferRow = { slip_id: string; name: string; amount: number; bank: string | null; holder: string | null; number: string | null };
/** 은행 대량이체에 옮겨 적기 좋은 다섯 칸. 은행마다 양식이 달라 칸 순서는 은행 화면에 맞춰 옮긴다 */
export const transferRows = (list: TransferRow[], month: string): (string | number)[][] => [["입금은행", "입금계좌번호", "예금주", "이체금액", "받는 분 통장 표시"], ...list.filter((r) => r.number).map((r) => [r.bank!, r.number!, r.holder!, r.amount, `${monthShort(month)} 급여`])];

// ───────── 명세서 ─────────
export const hm = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return [h ? `${h}시간` : "", m ? `${m}분` : ""].filter(Boolean).join(" ") || "0시간"; };
/** 명세서 위쪽의 시간·일수 */
export const docHours = (d: PayDoc): [string, string][] => ([["일한 날", d.work_days ? `${d.work_days}일` : ""], ["일한 시간", d.real_min ? hm(d.real_min) : ""], ["연장", d.ot_min ? hm(d.ot_min) : ""], ["야간", d.night_min ? hm(d.night_min) : ""],
  ["휴일(8시간까지)", d.hol_min ? hm(d.hol_min) : ""], ["휴일(8시간 넘음)", d.hol_over_min ? hm(d.hol_over_min) : ""], ["결근·무급", d.absent_min ? hm(d.absent_min) : ""]] as [string, string][]).filter(([, v]) => v);
export const docTitle = (d: Pick<PayDoc, "kind" | "month">) => `${monthLabel(d.month)} ${d.kind === "정정" ? "정정 " : ""}임금명세서`;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** 인쇄·PDF 한 장. 휴대폰과 PC 모두 A4 세로 */
export function payslipHtml(d: PayDoc): string {
  const rows = (side: "지급" | "공제") => d.lines.filter((l) => l.side === side).map((l) => `<tr><td class="n">${esc(l.name)}${l.qty != null && l.unit ? ` <small>${esc(l.unit === "시간" ? hm(Math.round(l.qty * 60)) : `${l.qty}일`)}</small>` : ""}${l.formula ? `<div class="f">${esc(l.formula)}</div>` : ""}</td>${d.kind === "정정" ? `<td class="r">${l.was == null || l.was === l.amount ? "" : esc(won(l.was))}</td>` : ""}<td class="r">${esc(won(l.amount))}</td></tr>`).join("");
  const table = (side: "지급" | "공제", total: number) => `<table><thead><tr><th>${side === "지급" ? "받는 돈" : "빼는 돈"}</th>${d.kind === "정정" ? '<th class="r">고치기 전</th>' : ""}<th class="r">금액</th></tr></thead><tbody>${rows(side) || `<tr><td>없음</td>${d.kind === "정정" ? "<td></td>" : ""}<td class="r">0원</td></tr>`}</tbody><tfoot><tr><td${d.kind === "정정" ? ' colspan="2"' : ""}>${side} 합계</td><td class="r">${esc(won(total))}</td></tr></tfoot></table>`;
  const info: [string, unknown][] = [["이름", d.name], ["생년월일", d.birth ?? ""], ["사원번호", d.emp_no], ["하는 일", d.job ?? ""], ["지점", d.branch ?? ""], ["입사일", d.join ?? ""], ["임금 지급일", d.pay_date], ["근태 계산 기간", d.period_from ? `${d.period_from} ~ ${d.period_to}` : ""], ["통상시급", `${d.hourly.toLocaleString("ko-KR", { maximumFractionDigits: 4 })}원 (${d.ordinary.toLocaleString("ko-KR")}원 ÷ ${d.monthly_hours}시간)`], ...docHours(d)];
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(docTitle(d))}</title><style>
@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:"Pretendard","Noto Sans KR","Malgun Gothic",sans-serif;color:#111;font-size:12px;line-height:1.5;margin:0}
h1{font-size:21px;margin:0 0 2px}.co{color:#444;margin-bottom:12px}.info{display:grid;grid-template-columns:1fr 1fr;border-top:1.5px solid #111;border-bottom:1px solid #bbb;margin-bottom:14px}.info div{display:flex;gap:8px;padding:4px 2px;border-bottom:1px solid #e5e5e5}.info b{width:104px;flex:none;color:#555;font-weight:500}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}table{width:100%;border-collapse:collapse}th{text-align:left;border-bottom:1.5px solid #111;padding:5px 2px;font-size:12px}td{border-bottom:1px solid #e5e5e5;padding:5px 2px;vertical-align:top}.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.f{color:#666;font-size:10.5px}small{color:#555}tfoot td{border-top:1.5px solid #111;border-bottom:0;font-weight:700}
.net{margin-top:16px;padding:12px 14px;border:1.5px solid #111;display:flex;justify-content:space-between;align-items:baseline;font-size:15px;font-weight:700}.net span:last-child{font-size:20px}.memo{margin-top:12px;padding:8px 10px;background:#f5f5f5}.foot{margin-top:18px;color:#555;font-size:11px}</style></head><body>
<h1>${esc(docTitle(d))}</h1><div class="co">${esc(d.company)}${d.ceo ? ` · 대표 ${esc(d.ceo)}` : ""}</div>
<div class="info">${info.filter(([, v]) => v !== "").map(([k, v]) => `<div><b>${esc(k)}</b><span>${esc(v)}</span></div>`).join("")}</div>
${d.reason ? `<div class="memo" style="margin:0 0 12px">고친 이유: ${esc(d.reason)}</div>` : ""}<div class="two">${table("지급", d.gross)}${table("공제", d.deducted)}</div>
<div class="net"><span>${d.kind === "정정" ? "고친 뒤 받는 돈" : "실제로 받는 돈"}</span><span>${esc(won(d.net))}</span></div>${d.diff != null ? `<div class="net" style="border-width:1px"><span>이번에 ${d.diff >= 0 ? "더 받는" : "덜 받는"} 돈</span><span>${esc(won(Math.abs(d.diff)))}</span></div>` : ""}
${d.memo ? `<div class="memo">${esc(d.memo)}</div>` : ""}<div class="foot">궁금한 것은 사내 전산 「내 급여」의 「물어보기」나 급여 담당에게 말씀해 주세요.</div></body></html>`;
}
