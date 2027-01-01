/**
 * 일반전표입력의 「한 달 표」 규칙. 화면 없이 셈만 한다 (화면: components/ledger/entry/MonthSheet.tsx).
 * 한 줄 = 전표의 한 줄, 같은 일·번호 = 한 전표. 구분은 1 출금 2 입금 3 차변 4 대변 5 결차 6 결대.
 * - 출금·입금 줄은 현금(101) 상대 줄이 저절로 생기는 한 줄짜리 전표다. 저장할 때 두 줄로 펴고, 읽을 때 「현금과 한 줄」인 전표는 다시 한 줄로 접는다.
 * - 결차·결대는 줄에 t: "c" 로 적어 보낸다. 서버(_gl_manual_lines, 0166)가 그대로 지닌다.
 * 저장 규칙(쓰는 중·승인 올리기·바로 승인, rev, client_key)은 voucherEntry.ts 와 gl_manual_save 그대로다.
 */
import type { Chart } from "./chart";
import type { GlVoucher } from "./glAccounts";
import type { BookLine, ManualSave, ManualStatus, ManualVoucher } from "./ledgerBooks";
import { actionsOf, draftProblems, type Can, type EntryCtx, type Problem, type SaveMode, type Side } from "./voucherEntry";

export type Gubun = 1 | 2 | 3 | 4 | 5 | 6;
export const GUBUN: Record<Gubun, { name: string; side: Side; cash: boolean; close: boolean; say: string }> = {
  1: { name: "출금", side: "D", cash: true, close: false, say: "현금이 나갔어요. 현금 줄은 저절로 생겨요" },
  2: { name: "입금", side: "C", cash: true, close: false, say: "현금이 들어왔어요. 현금 줄은 저절로 생겨요" },
  3: { name: "차변", side: "D", cash: false, close: false, say: "대체 전표의 차변" },
  4: { name: "대변", side: "C", cash: false, close: false, say: "대체 전표의 대변" },
  5: { name: "결차", side: "D", cash: false, close: true, say: "결산 전표의 차변" },
  6: { name: "결대", side: "C", cash: false, close: true, say: "결산 전표의 대변" },
};
export const GUBUNS = [1, 2, 3, 4, 5, 6] as Gubun[];
export const CASH = "101";
/** 구분 칸에서 누른 글자. 숫자 1~6, 그리고 차·대 글자(3·4) */
export function gubunOfKey(key: string): Gubun | null {
  if (/^[1-6]$/.test(key)) return Number(key) as Gubun;
  return key === "차" || key === "ㅊ" ? 3 : key === "대" || key === "ㄷ" ? 4 : null;
}
/** 같은 갈래(대체·결산) 안에서 반대쪽 구분 */
const flip = (g: Gubun): Gubun => (g === 3 ? 4 : g === 4 ? 3 : g === 5 ? 6 : g === 6 ? 5 : g);
const ofSide = (s: Side, close: boolean): Gubun => (close ? (s === "D" ? 5 : 6) : s === "D" ? 3 : 4);

export type SheetRow = { id: string; g: Gubun; code: string; partner: string; memo: string; amount: number; /** 틀이 적어 둔 도움말 */ hint?: string };
export type SheetVoucher = {
  /** 화면에서만 쓰는 열쇠: 저장된 전표는 id, 새 전표는 n1, n2 … */ key: string; id: string | null; rev: number | null; no: number | null; day: number;
  status: ManualStatus | "new"; company_id: string; branch: string; memo: string; rows: SheetRow[]; /** 이 표에서 못 고치는 까닭 */ lock: string | null; mine: boolean; created_by_name?: string | null; reason?: string | null;
};
let seq = 0;
export const newRow = (g: Gubun = 3, over: Partial<SheetRow> = {}): SheetRow => ({ id: `r${++seq}`, g, code: "", partner: "", memo: "", amount: 0, ...over });
export const newVoucher = (day: number, place: { company_id: string; branch: string }, g: Gubun = 3): SheetVoucher => ({ key: `n${++seq}`, id: null, rev: null, no: null, day, status: "new", ...place, memo: "", rows: [newRow(g)], lock: null, mine: true });
export const isBlankRow = (r: SheetRow) => !r.code && !r.amount && !r.partner.trim() && !r.memo.trim();
export const isBlank = (v: SheetVoucher) => v.rows.every(isBlankRow);

/* ── 줄 ↔ 전표 줄 ────────────────────────────────────────── */
type Line = BookLine & { /** c = 결산 전표 줄 */ t?: string | null };
/** 저장된 전표의 줄 → 표의 줄. 현금(101)과 다른 계정 한 줄씩, 금액이 같고 차·대가 반대면 출금·입금 한 줄로 접는다 */
export function rowsOf(lines: BookLine[], chart: Chart): SheetRow[] {
  const L = lines as Line[], code = (l: Line) => (l.k ? chart.codeOf(l.k) : "");
  if (L.length === 2 && L[0].s !== L[1].s && L[0].a === L[1].a && L[0].a > 0 && !L.some((l) => l.t === "c")) {
    const cash = L.findIndex((l) => code(l) === CASH), other = L[1 - cash];
    const same = (a?: string | null, b?: string | null) => !a || a === b; // 현금 줄에 따로 적은 거래처나 적요가 있으면 접지 않는다: 접었다 저장하면 그 값이 덮인다
    if (cash >= 0 && code(other) !== CASH && code(other) && same(L[cash].p, other.p) && same(L[cash].m, other.m)) return [newRow(other.s === "D" ? 1 : 2, { code: code(other), partner: other.p ?? "", memo: other.m ?? "", amount: Math.round(other.a) })];
  }
  return L.map((l) => newRow(ofSide(l.s, l.t === "c"), { code: code(l), partner: l.p ?? "", memo: l.m ?? "", amount: Math.round(Number(l.a) || 0) }));
}
const text = (s: string) => s.replace(/\s+/g, " ").trim() || null;
/** 표의 줄 → 저장할 전표 줄. 빈 줄은 빼고, 출금·입금은 현금 줄을 붙인다 */
export function linesOf(rows: SheetRow[]): Line[] {
  const out: Line[] = [];
  for (const r of rows) {
    if (isBlankRow(r)) continue;
    const G = GUBUN[r.g], base = { a: r.amount, p: text(r.partner), m: text(r.memo) };
    out.push({ k: r.code ? `acc:${r.code}` : "", s: G.side, ...base, ...(G.close ? { t: "c" } : {}) });
    if (G.cash) out.push({ k: `acc:${CASH}`, s: G.side === "D" ? "C" : "D", ...base });
  }
  return out;
}

/* ── 합계와 차액 ─────────────────────────────────────────── */
export type SheetTotals = { dr: number; cr: number; diff: number; balanced: boolean };
/** 출금·입금 줄은 현금 줄이 같이 있으므로 차변과 대변 양쪽에 센다 */
export function sheetTotals(rows: SheetRow[]): SheetTotals {
  let dr = 0, cr = 0;
  for (const r of rows) { const G = GUBUN[r.g]; if (G.cash || G.side === "D") dr += r.amount; if (G.cash || G.side === "C") cr += r.amount; }
  return { dr, cr, diff: dr - cr, balanced: dr === cr && dr > 0 };
}
/** 차변(출금) 칸과 대변(입금) 칸 가운데 이 줄의 금액이 적히는 쪽 */
export const amountSide = (g: Gubun): Side => GUBUN[g].side;
/** 전표에 차액이 있는지 (차액전표 보기). 통째로 빈 전표는 아니다 */
export const hasDiff = (v: SheetVoucher) => !isBlank(v) && !sheetTotals(v.rows).balanced;
/** i 번째 줄을 차액으로 채운다. 대체·결산 줄만. 반대쪽이 모자라면 구분을 바꿔서 메운다 */
export function fillRow(rows: SheetRow[], i: number): SheetRow[] {
  const me = rows[i];
  if (!me || GUBUN[me.g].cash) return rows;
  const rest = sheetTotals(rows.filter((_, j) => j !== i)), need = GUBUN[me.g].side === "D" ? -rest.diff : rest.diff;
  if (!need) return rows;
  return rows.map((r, j) => (j !== i ? r : need > 0 ? { ...r, amount: need } : { ...r, g: flip(r.g), amount: -need }));
}

/* ── 칸 옮기기 ───────────────────────────────────────────── */
export const SCOLS = ["day", "g", "code", "partner", "memo", "amount"] as const;
export type SCol = (typeof SCOLS)[number];
/** Enter: 다음 칸. 전표의 첫 줄만 일 칸이 있다 */
export const nextCol = (col: SCol): SCol => SCOLS[Math.min(SCOLS.indexOf(col) + 1, SCOLS.length - 1)];
export function prevCell(rowIndex: number, col: SCol): { row: number; col: SCol } {
  const i = SCOLS.indexOf(col), first = rowIndex === 0 ? 0 : 1;
  if (i > first) return { row: rowIndex, col: SCOLS[i - 1] };
  return rowIndex > 0 ? { row: rowIndex - 1, col: "amount" } : { row: 0, col };
}
export type AfterAmount = { rows: SheetRow[]; /** done = 전표가 끝났다 (저장하고 다음 전표로) */ to: "done" | { row: number; col: SCol } };
/**
 * 금액 칸에서 Enter. 출금·입금은 금액이 있으면 그 줄로 전표가 끝난다.
 * 대체·결산은 빈 금액이면 차액을 채우고, 차·대가 맞으면 끝, 아니면 모자란 쪽 구분으로 새 줄을 만든다 (적요는 물려받는다).
 */
export function afterAmount(rows: SheetRow[], i: number, max = 200): AfterAmount {
  const me = rows[i];
  if (!me) return { rows, to: "done" };
  if (GUBUN[me.g].cash) return me.amount ? { rows, to: "done" } : { rows, to: { row: i, col: "amount" } };
  const filled = me.amount ? rows : fillRow(rows, i), now = filled[i];
  if (!now.amount) return { rows: filled, to: { row: i, col: "amount" } };
  if (i < filled.length - 1) return { rows: filled, to: { row: i + 1, col: "g" } };
  const t = sheetTotals(filled);
  if (t.balanced || filled.length >= max) return { rows: filled, to: "done" };
  return { rows: [...filled, newRow(ofSide(t.diff > 0 ? "C" : "D", GUBUN[now.g].close), { memo: now.memo })], to: { row: i + 1, col: "g" } };
}
/**
 * 구분 바꾸기. 출금·입금은 한 줄짜리 전표에서만 된다: 다른 줄이 모두 비어 있으면 그 줄들을 버리고, 아니면 null (화면이 새 전표로 떼어 낸다).
 * 출금·입금이던 줄을 3~6 으로 바꾸면 대체 전표가 된다.
 */
export function setGubun(rows: SheetRow[], i: number, g: Gubun): SheetRow[] | null {
  if (!rows[i]) return rows;
  if (!GUBUN[g].cash) return rows.map((r, j) => (j === i ? { ...r, g } : r));
  if (rows.some((r, j) => j !== i && !isBlankRow(r))) return null;
  return [{ ...rows[i], g }];
}
/** 줄 넣기: i 번째 줄 아래, 모자란 쪽 구분 */
export function insertRow(rows: SheetRow[], i: number, max = 200): SheetRow[] {
  if (rows.length >= max || GUBUN[rows[i]?.g ?? 3].cash) return rows;
  const t = sheetTotals(rows), row = newRow(ofSide(t.diff > 0 ? "C" : "D", GUBUN[rows[i]?.g ?? 3].close), { memo: rows[i]?.memo ?? "" });
  return [...rows.slice(0, i + 1), row, ...rows.slice(i + 1)];
}
export const copyRow = (rows: SheetRow[], i: number, max = 200): SheetRow[] => (!rows[i] || rows.length >= max || GUBUN[rows[i].g].cash ? rows : [...rows.slice(0, i + 1), { ...rows[i], id: newRow().id, hint: undefined }, ...rows.slice(i + 1)]);
/** 줄 지우기. 마지막 한 줄은 비우기만 한다 (전표를 지우는 것은 화면이 따로 묻는다) */
export const dropRow = (rows: SheetRow[], i: number): SheetRow[] => (rows.length <= 1 ? [newRow(rows[0]?.g ?? 3)] : rows.filter((_, j) => j !== i));

/* ── 날짜 ────────────────────────────────────────────────── */
export const lastDay = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
export const dateOf = (ym: string, day: number) => `${ym}-${String(day).padStart(2, "0")}`;
/** 일 칸에 친 글 → 날. 그 달에 없는 날이면 null */
export function dayOf(text: string, ym: string): number | null {
  const t = text.trim();
  if (!/^\d{1,2}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= lastDay(ym) ? n : null;
}

/* ── 문제 · 저장 ─────────────────────────────────────────── */
export type SheetProblem = { text: string; row?: number; col?: SCol };
const formOf = (v: SheetVoucher, ym: string) => ({ id: v.id, rev: v.rev, d: v.day ? dateOf(ym, v.day) : "", company_id: v.company_id, branch: v.branch, memo: v.memo, lines: v.rows.map((r) => ({ id: r.id, s: GUBUN[r.g].side, code: r.code, partner: r.partner, memo: r.memo, amount: r.amount })) });
const asSheet = (p: Problem): SheetProblem => ({ text: p.text, row: p.line ?? (p.col === "d" ? 0 : undefined), col: p.col === "d" ? "day" : p.col === "s" ? "g" : p.col === "company" ? undefined : p.col });
/** 「쓰는 중」으로도 저장하지 못하는 문제: 날짜, 사업자, 표에 없는 계정 */
export const sheetDraftProblems = (v: SheetVoucher, ym: string, ctx: EntryCtx): SheetProblem[] => draftProblems(formOf(v, ym), ctx).map(asSheet);
/** 승인을 올리거나 바로 승인할 때 더 보는 것 */
export function sheetSubmitProblems(v: SheetVoucher, ym: string, ctx: EntryCtx): SheetProblem[] {
  const out = sheetDraftProblems(v, ym, ctx), t = sheetTotals(v.rows);
  let live = 0, cash = false;
  v.rows.forEach((r, i) => {
    if (isBlankRow(r)) return;
    live++; cash ||= GUBUN[r.g].cash;
    if (!r.code) out.push({ text: `${i + 1}번째 줄: 계정을 골라 주세요`, row: i, col: "code" });
    else if (GUBUN[r.g].cash && r.code === CASH) out.push({ text: `${i + 1}번째 줄: 출금과 입금은 현금의 상대 계정을 적어요`, row: i, col: "code" });
    if (!r.amount) out.push({ text: `${i + 1}번째 줄: 금액을 적어 주세요`, row: i, col: "amount" });
  });
  if (cash && live > 1) out.push({ text: "출금과 입금은 한 줄이 한 전표예요. 줄을 나눠 주세요" });
  else if (!cash && live === 1) out.push({ text: "차변과 대변에 한 줄씩은 있어야 해요" });
  else if (!cash && live > 1 && t.diff) out.push({ text: `${t.diff > 0 ? "대변" : "차변"}이 ${Math.abs(t.diff).toLocaleString("ko-KR")}원 모자라요` });
  return out;
}
/** 저절로 저장할 때의 방식. 맞고 다 적은 전표는 고른 방식(auto)으로, 아니면 쓰는 중으로. 승인을 기다리던 전표는 그대로 기다리게 */
export function modeFor(v: SheetVoucher, ym: string, ctx: EntryCtx, auto: SaveMode, can: Can): SaveMode {
  if (sheetSubmitProblems(v, ym, ctx).length) return "draft";
  const want: SaveMode = v.status === "waiting" && auto === "draft" ? "submit" : auto;
  return want === "approve" && !can.approve ? "submit" : want;
}
/** gl_manual_save 의 p */
export function sheetPayload(v: SheetVoucher, ym: string, mode: SaveMode, clientKey?: string): ManualSave {
  return { ...(v.id ? { id: v.id, rev: v.rev ?? undefined } : clientKey ? { client_key: clientKey } : {}), d: dateOf(ym, v.day), company_id: v.company_id, branch: v.branch || null, memo: text(v.memo), lines: linesOf(v.rows), submit: mode !== "draft", ...(mode === "approve" ? { approve: true } : {}) };
}
/** 고쳤는지 견주는 글 */
export const sheetSnap = (v: SheetVoucher) => JSON.stringify([v.day, v.company_id, v.branch, v.memo.trim(), v.rows.filter((r) => !isBlankRow(r)).map((r) => [r.g, r.code, r.partner.trim(), r.memo.trim(), r.amount])]);

/* ── 읽어 온 전표 → 표 ───────────────────────────────────── */
export const VAT_LOCK = "부가세 칸이 있는 전표라 매입매출전표입력에서 고쳐요";
export function sheetVoucher(m: ManualVoucher, chart: Chart, can: Can): SheetVoucher {
  // 줄의 id 는 전표 id 와 차례로 정한다: 목록을 다시 읽어도 같은 줄이라 적던 칸의 초점이 남는다
  const a = actionsOf(m, can), rows = rowsOf(m.lines, chart).map((r, i) => ({ ...r, id: `${m.id}:${i}` }));
  return { key: m.id, id: m.id, rev: m.rev, no: m.no, day: Number(m.d.slice(8, 10)), status: m.status, company_id: m.company_id, branch: m.branch ?? "", memo: m.memo ?? "", rows: rows.length ? rows : [newRow()], lock: m.vat ? VAT_LOCK : a.edit ? null : a.why ?? "고칠 수 없는 전표예요", mine: m.mine, created_by_name: m.created_by_name, reason: m.reason };
}
/** 전산이 만든 전표를 회색 줄로 보일 때의 모양 (고치지 못한다) */
export type AutoRow = { g: 3 | 4; code: string; name: string; amount: number };
export type AutoVoucher = { key: string; id: string; day: number; source: string; partner: string; memo: string; rows: AutoRow[]; origin_type: string | null; origin_id: string | null };
export function autoVoucher(g: GlVoucher, chart: Chart): AutoVoucher {
  return { key: `a:${g.id}`, id: g.id, day: Number(g.d.slice(8, 10)), source: g.source, partner: g.partner ?? "", memo: g.memo ?? "", origin_type: g.origin_type, origin_id: g.origin_id,
    rows: g.lines.map((l) => { const a = chart.accountOf(l.k); return { g: l.s === "D" ? 3 : 4, code: a.code, name: a.name, amount: l.a }; }) };
}
/**
 * 한 달 표의 차례: 읽어 온 전표는 날짜·번호 순, 이번에 적은 전표(session 에 적힌 차례)는 적은 차례대로 맨 아래.
 * 적는 동안 줄이 위로 튀어 올라가지 않게 하려는 것이고, 다시 읽으면 날짜 순으로 돌아간다.
 */
export function sheetOrder<V extends { key: string; day: number; no?: number | null }>(saved: V[], session: string[]): V[] {
  const at = new Map(session.map((k, i) => [k, i]));
  const old = saved.filter((v) => !at.has(v.key)).sort((a, b) => a.day - b.day || (a.no ?? 0) - (b.no ?? 0));
  return [...old, ...saved.filter((v) => at.has(v.key)).sort((a, b) => at.get(a.key)! - at.get(b.key)!)];
}

/* ── 중복전표 찾기 ───────────────────────────────────────── */
export type DupBy = { day: boolean; code: boolean; partner: boolean; amount: boolean };
export type DupGroup = { label: string; items: { key: string; day: number; no: number | null; row: SheetRow }[] };
/** 고른 항목(일자·계정·거래처·금액)이 모두 같은 줄이 둘 이상인 묶음. 금액 0 과 빈 줄은 보지 않는다 */
export function findDups(list: SheetVoucher[], by: DupBy, chart?: Chart): DupGroup[] {
  if (!by.day && !by.code && !by.partner && !by.amount) return [];
  const map = new Map<string, DupGroup>();
  for (const v of list) for (const r of v.rows) {
    if (isBlankRow(r) || !r.amount || (by.partner && !r.partner.trim()) || (by.code && !r.code)) continue;
    const parts = [by.day ? `${v.day}일` : "", by.code ? `${r.code} ${chart?.byCode.get(r.code)?.name ?? ""}`.trim() : "", by.partner ? r.partner.trim() : "", by.amount ? `${r.amount.toLocaleString("ko-KR")}원` : ""].filter(Boolean);
    const k = `${by.code ? GUBUN[r.g].side : ""}|${parts.join("|")}`;
    const g = map.get(k) ?? { label: parts.join(" · "), items: [] };
    g.items.push({ key: v.key, day: v.day, no: v.no, row: r }); map.set(k, g);
  }
  // 한 전표 안의 두 줄은 중복이 아니다
  return [...map.values()].filter((g) => new Set(g.items.map((i) => i.key)).size > 1);
}

/* ── 자동분개 추천 ───────────────────────────────────────── */
/** 그 거래처의 지난 분개 → 줄. 계정과 구분만 채우고 금액은 비운다 (금액은 사람이 적는다) */
export function habitRows(lines: BookLine[], chart: Chart, partner: string, memo = ""): SheetRow[] {
  return rowsOf(lines, chart).map((r) => ({ ...r, partner: r.partner || partner, memo: r.memo || memo, amount: 0 }));
}
/** 추천 한 줄의 글: 「차 813 접대비 / 대 253 미지급금」 */
export function habitText(h: { dr: string[]; cr: string[] }, chart: Chart): string {
  const name = (keys: string[]) => keys.map((k) => { const a = chart.accountOf(k); return `${a.code} ${a.name}`; }).join(", ") || "-";
  return `차 ${name(h.dr)} / 대 ${name(h.cr)}`;
}
