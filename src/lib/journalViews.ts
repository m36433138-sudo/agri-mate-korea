/**
 * 전표에서 바로 만드는 주요장부의 셈: 전표출력, 분개장, 일계표·월계표(현금/대체), 총계정원장, 매입매출장.
 * gl_list 가 준 전표(줄 모두)를 날짜 순으로 세우고, 전표마다 입금·출금·대체를 가린다. 계정별·거래처 원장과 시산표의 셈은 bookViews.ts.
 * 장부끼리 맞는지(분개장 합 = 시산표의 기간 합 = 총계정원장 합)는 crossCheck 가 본다.
 */
import { byAccount, CLASS_LABEL, CLASS_ORDER, natural } from "./bookViews";
import { ACC_GROUPS, classOfGroup, type AccClass, type AccGroup, type Chart } from "./chart";
import type { GlVoucher } from "./glAccounts";
import type { BalanceRow, Balances, BookLine } from "./ledgerBooks";

/** 현금 계정 번호. 입금·출금 전표와 현금출납장은 이 계정의 줄로 가린다 */
export const CASH = "101";
export type SlipKind = "out" | "in" | "transfer";
export const SLIP_LABEL: Record<SlipKind, string> = { out: "출금", in: "입금", transfer: "대체" };
/** 전표의 갈래: 일반, 매입매출(부가세가 있는 거래), 결산, 마감 뒤 고침 */
export type SlipType = "general" | "trade" | "close" | "adjust";
export const TYPE_LABEL: Record<SlipType, string> = { general: "일반전표", trade: "매입매출", close: "결산전표", adjust: "마감 뒤 고침" };
/** 매입매출 전표의 번호는 이 다음부터 (일반전표는 1부터) */
export const TRADE_NO = 50000;

export type JLine = { i: number; k: string; code: string; name: string; side: "D" | "C"; amount: number; partner: string | null; memo: string | null; cash: boolean };
export type JVoucher = {
  id: string; key: string; d: string; /** 그날 안의 차례. 매입매출은 50001부터 */ no: number; slip: SlipKind; type: SlipType; /** 매입매출 전표의 쪽 */ side: "sale" | "buy" | null;
  source: string; partner: string | null; bizno: string | null; memo: string | null; company_id: string | null; branch: string | null; manual: boolean;
  lines: JLine[]; dr: number; cr: number; vat: GlVoucher["vat"]; flags: string[]; origin_type: string | null; origin_id: string | null;
};
const ORDER = ["매출", "매출 취소", "환불", "입금", "할인", "대물", "매입", "매입 반품", "출금", "지출"];
const at = (s: string) => { const i = ORDER.indexOf(s); return i < 0 ? 99 : i; };
const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
/** 과세유형 번호 11~24 는 매출, 51~ 는 매입 */
export const sideOfVat = (code: string | null | undefined): "sale" | "buy" | null => { const n = Number(code); return !code || !Number.isFinite(n) ? null : n < 50 ? "sale" : "buy"; };

/** 입금(현금이 차변에만, 나머지는 모두 대변) / 출금(그 반대) / 대체(그 밖) */
export function slipKind(lines: Pick<JLine, "side" | "cash" | "amount">[]): SlipKind {
  const cash = lines.filter((l) => l.cash), rest = lines.filter((l) => !l.cash);
  if (!cash.length || !rest.length) return "transfer";
  if (cash.every((l) => l.side === "D") && rest.every((l) => l.side === "C")) return "in";
  if (cash.every((l) => l.side === "C") && rest.every((l) => l.side === "D")) return "out";
  return "transfer";
}
/**
 * 전표를 날짜 순(같은 날은 종류, 열쇠 순)으로 세우고 번호를 붙인다. 줄이 없는 전표(원가를 몰라 비운 것)는 뺀다.
 * 번호는 저장된 값이 아니라 그날 안의 차례라서, 전표가 더해지면 뒤 번호가 밀린다.
 */
export function buildJournal(chart: Chart, rows: GlVoucher[]): JVoucher[] {
  const list = rows.filter((r) => r.lines.length).sort((a, b) => a.d.localeCompare(b.d) || at(a.source) - at(b.source) || a.key.localeCompare(b.key));
  const seq = new Map<string, number>();
  return list.map((r) => {
    const type: SlipType = r.grp === "close" ? "close" : r.grp === "adjust" ? "adjust" : r.vat ? "trade" : "general";
    const nk = `${r.d}|${type === "trade" ? "t" : "g"}`, n = (seq.get(nk) ?? 0) + 1;
    seq.set(nk, n);
    const lines: JLine[] = (r.lines as BookLine[]).map((l, i) => {
      const a = chart.accountOf(l.k);
      return { i: i + 1, k: l.k, code: a.code, name: a.name, side: l.s, amount: l.a, partner: l.p?.trim() || r.partner?.trim() || null, memo: l.m?.trim() || r.memo?.trim() || null, cash: a.code === CASH };
    });
    return {
      id: r.id, key: r.key, d: r.d, no: type === "trade" ? TRADE_NO + n : n, slip: slipKind(lines), type, side: type === "trade" ? sideOfVat(r.vat?.code) : null,
      source: r.source, partner: r.partner?.trim() || null, bizno: r.bizno ?? null, memo: r.memo ?? null, company_id: r.company_id, branch: r.branch, manual: r.kind === "manual",
      lines, dr: sum(lines, (l) => (l.side === "D" ? l.amount : 0)), cr: sum(lines, (l) => (l.side === "C" ? l.amount : 0)), vat: r.vat, flags: r.flags, origin_type: r.origin_type, origin_id: r.origin_id,
    };
  });
}

/* ── 조회 조건 ───────────────────────────────────────────── */
/** 구분: 전체 / 출금 / 입금 / 대체 / 현금(입금 + 출금) */
export type SlipPick = "" | SlipKind | "cash";
/** 유형: 전체 / 일반 / 매입매출 / 매출 / 매입 / 결산 / 마감 뒤 고침 */
export type TypePick = "" | SlipType | "sale" | "buy";
export type JournalFilter = { slip?: SlipPick; type?: TypePick; q?: string; no?: number | null };
const flat = (s: string) => s.replace(/[\s,]/g, "").toLowerCase();
export function filterJournal(list: JVoucher[], f: JournalFilter): JVoucher[] {
  const q = flat(f.q ?? "");
  return list.filter((v) => (!f.slip || (f.slip === "cash" ? v.slip !== "transfer" : v.slip === f.slip))
    && (!f.type || (f.type === "sale" || f.type === "buy" ? v.side === f.type : v.type === f.type))
    && (!f.no || v.no === f.no)
    && (!q || flat(`${v.partner ?? ""}${v.memo ?? ""}${v.source}`).includes(q) || v.lines.some((l) => l.code === q || flat(l.name).includes(q) || flat(`${l.partner ?? ""}${l.memo ?? ""}`).includes(q) || String(l.amount) === q)));
}

/* ── 분개장 · 전표출력의 줄 ──────────────────────────────── */
export type JRow = { id: string; v: JVoucher; line: JLine; /** 그 전표의 첫 줄 (날짜·번호를 적는 줄) */ first: boolean; dr: number; cr: number };
/**
 * 전표의 줄을 한 줄씩. withCash = false(전표출력)면 입금·출금 전표의 현금 줄은 빼고 상대 계정만 보인다
 * (출금 전표의 금액은 차변(출금) 칸, 입금 전표는 대변(입금) 칸). 분개장은 현금 줄도 보인다.
 */
export function journalRows(list: JVoucher[], withCash = true, joinCash = false): JRow[] {
  const out: JRow[] = [];
  for (const v of list) {
    let lines = withCash || v.slip === "transfer" ? v.lines : v.lines.filter((l) => !l.cash);
    // 현금합산: 한 전표에 같은 쪽 현금 줄이 여럿이면 한 줄로
    if (joinCash) { const seen = new Map<string, JLine>(); lines = lines.flatMap((l) => { if (!l.cash) return [l]; const had = seen.get(l.side); if (had) { had.amount += l.amount; return []; } const c = { ...l }; seen.set(l.side, c); return [c]; }); }
    lines.forEach((l, i) => out.push({ id: `${v.id}:${l.i}`, v, line: l, first: i === 0, dr: l.side === "D" ? l.amount : 0, cr: l.side === "C" ? l.amount : 0 }));
  }
  return out;
}
export const journalTotal = (list: JVoucher[]) => ({ n: list.length, dr: sum(list, (v) => v.dr), cr: sum(list, (v) => v.cr), bad: list.filter((v) => v.dr !== v.cr).length });

/* ── 일계표 · 월계표 (차변 계·대체·현금 | 계정 | 대변 현금·대체·계) ── */
export type DayAmounts = { drTr: number; drCash: number; crCash: number; crTr: number };
export type DayLine = DayAmounts & { kind: "class" | "group" | "account"; id: string; name: string; code?: string; cls: AccClass; keys?: string[] };
export type DaySheet = {
  lines: DayLine[]; sub: DayAmounts;
  /** 현금이 들고 난 돈: in = 대변 현금 칸의 합, out = 차변 현금 칸의 합 */ cashIn: number; cashOut: number;
  /** 차변 대체 합 = 대변 대체 합 */ ok: boolean; vouchers: number;
};
const ZERO: DayAmounts = { drTr: 0, drCash: 0, crCash: 0, crTr: 0 };
const plus = (a: DayAmounts, b: DayAmounts): DayAmounts => ({ drTr: a.drTr + b.drTr, drCash: a.drCash + b.drCash, crCash: a.crCash + b.crCash, crTr: a.crTr + b.crTr });
export const drSum = (a: DayAmounts) => a.drTr + a.drCash, crSum = (a: DayAmounts) => a.crTr + a.crCash;
/**
 * 전표마다 현금이 순수하게 들어온(나간) 만큼을 상대 계정의 「현금」 칸에, 나머지를 「대체」 칸에 적는다. 현금 계정 자신은 줄로 나오지 않는다.
 * 현금과 다른 계정이 섞인 대체 전표는 순 현금만큼을 상대 쪽 줄의 앞에서부터 현금으로 친다.
 * 그래서 차변 현금 합 = 나간 현금, 대변 현금 합 = 들어온 현금이고, 전일 현금 + 들어온 − 나간 = 금일 현금이다.
 */
export function daySheet(chart: Chart, list: JVoucher[]): DaySheet {
  const m = new Map<string, DayAmounts & { k: string }>();
  const add = (l: JLine, cash: number) => {
    const id = l.code || `?${l.k}`, x = m.get(id) ?? { ...ZERO, k: l.k };
    if (l.side === "D") { x.drCash += cash; x.drTr += l.amount - cash; } else { x.crCash += cash; x.crTr += l.amount - cash; }
    m.set(id, x);
  };
  for (const v of list) {
    const net = sum(v.lines, (l) => (l.cash ? (l.side === "D" ? l.amount : -l.amount) : 0));
    // 순 현금이 들어왔으면 대변 줄에, 나갔으면 차변 줄에 나눠 준다
    let left = Math.abs(net);
    const to = net > 0 ? "C" : net < 0 ? "D" : null;
    for (const l of v.lines) {
      if (l.cash) continue;
      const c = l.side === to && l.amount > 0 ? Math.min(left, l.amount) : 0;
      left -= c; add(l, c);
    }
    // 전표는 차·대가 같고 금액이 양수라 순 현금은 늘 상대 줄에 다 들어간다 (left = 0). 아니면 대체 합이 어긋나 ok 가 꺼진다
  }
  const accs = [...m.entries()].map(([id, x]) => { const a = id.startsWith("?") ? chart.accountOf(x.k) : chart.byCode.get(id) ?? chart.accountOf(x.k); return { id, code: a.code, name: a.name, cls: a.cls, group: a.group as AccGroup, keys: a.code ? chart.keysOf(a.code) : [x.k], x }; })
    .sort((a, b) => (a.code && b.code ? a.code.localeCompare(b.code) : a.code ? -1 : b.code ? 1 : a.name.localeCompare(b.name)));
  const lines: DayLine[] = [];
  let total = ZERO;
  for (const cls of CLASS_ORDER) {
    const mine = accs.filter((a) => a.cls === cls);
    if (!mine.length) continue;
    const head: DayLine = { kind: "class", id: `c:${cls}`, name: CLASS_LABEL[cls], cls, ...ZERO };
    lines.push(head);
    let cs = ZERO;
    for (const g of ACC_GROUPS.filter((x) => classOfGroup(x) === cls)) {
      const inG = mine.filter((a) => a.group === g);
      if (!inG.length) continue;
      const gl: DayLine = { kind: "group", id: `g:${g}`, name: g, cls, ...ZERO };
      lines.push(gl);
      let gs = ZERO;
      for (const a of inG) { gs = plus(gs, a.x); lines.push({ kind: "account", id: `a:${a.id}`, name: a.name, code: a.code, cls, keys: a.keys, drTr: a.x.drTr, drCash: a.x.drCash, crCash: a.x.crCash, crTr: a.x.crTr }); }
      Object.assign(gl, gs); cs = plus(cs, gs);
    }
    Object.assign(head, cs); total = plus(total, cs);
  }
  return { lines, sub: total, cashIn: total.crCash, cashOut: total.drCash, ok: total.drTr === total.crTr, vouchers: list.length };
}
/** 일계표 아래 세 줄: 금일소계, 금일잔고 / 전일잔고, 합계. 현금 잔액(prev)은 gl_balances 의 현금 계정 기간 전 잔액 */
export function dayFoot(s: DaySheet, prev: number) {
  const now = prev + s.cashIn - s.cashOut;
  return { prev, now, dr: drSum(s.sub) + now, cr: crSum(s.sub) + prev, ok: drSum(s.sub) + now === crSum(s.sub) + prev };
}

/* ── 총계정원장 ──────────────────────────────────────────── */
export type GeneralRow = { kind: "open" | "line" | "month" | "cum" | "total"; id: string; t: string; dr: number; cr: number; /** 그 계정이 늘어나는 쪽으로 본 잔액. 월계·누계 줄에는 없다 */ bal: number | null };
const months = (from: string, to: string) => { const out: string[] = []; let y = Number(from.slice(0, 4)), mo = Number(from.slice(5, 7)); while (`${y}-${String(mo).padStart(2, "0")}` <= to.slice(0, 7)) { out.push(`${y}-${String(mo).padStart(2, "0")}`); mo += 1; if (mo > 12) { mo = 1; y += 1; } } return out; };
/**
 * 월별: 전기이월 → 기간의 달마다 차변·대변·잔액(움직임이 없는 달도 적는다) → 합계. rows = gl_balances(by: month, keys = 그 계정)
 * 일별: 전기이월 → 움직인 날마다 → 달이 끝날 때 [월계]·[누계] → 합계. rows = gl_balances(by: day, keys)
 */
export function generalLedger(rows: BalanceRow[], cls: AccClass, by: "month" | "day", from: string, to: string): GeneralRow[] {
  const open = sum(rows, (r) => r.open), moved = new Map<string, { dr: number; cr: number }>();
  for (const r of rows) if (r.t && (r.dr || r.cr)) { const x = moved.get(r.t) ?? { dr: 0, cr: 0 }; x.dr += r.dr; x.cr += r.cr; moved.set(r.t, x); }
  const out: GeneralRow[] = [{ kind: "open", id: "open", t: "", dr: 0, cr: 0, bal: natural(open, cls) }];
  let bal = open, tDr = 0, tCr = 0;
  if (by === "month") {
    for (const ym of months(from, to)) { const x = moved.get(ym) ?? { dr: 0, cr: 0 }; bal += x.dr - x.cr; tDr += x.dr; tCr += x.cr; out.push({ kind: "line", id: ym, t: ym, dr: x.dr, cr: x.cr, bal: natural(bal, cls) }); }
  } else {
    const days = [...moved.keys()].sort();
    let mDr = 0, mCr = 0;
    days.forEach((d, i) => {
      const x = moved.get(d)!; bal += x.dr - x.cr; tDr += x.dr; tCr += x.cr; mDr += x.dr; mCr += x.cr;
      out.push({ kind: "line", id: d, t: d, dr: x.dr, cr: x.cr, bal: natural(bal, cls) });
      const ym = d.slice(0, 7);
      if (days[i + 1]?.slice(0, 7) !== ym) { out.push({ kind: "month", id: `m:${ym}`, t: ym, dr: mDr, cr: mCr, bal: null }, { kind: "cum", id: `c:${ym}`, t: ym, dr: tDr, cr: tCr, bal: null }); mDr = 0; mCr = 0; }
    });
  }
  out.push({ kind: "total", id: "total", t: "", dr: tDr, cr: tCr, bal: natural(bal, cls) });
  return out;
}

/* ── 현금출납장의 잔액 보이기 ────────────────────────────── */
/** 일자별 잔액표시: 같은 날의 마지막 줄에만 잔액을 적는다. 건별이면 줄마다 */
export const lastOfDay = <T extends { d: string }>(rows: T[], i: number) => rows[i + 1]?.d !== rows[i].d;

/* ── 매입매출장 ──────────────────────────────────────────── */
/** 부가세 칸이 있는 거래 한 줄. gl_trades 의 줄(TradeRow)도 이 모양이다 */
export type Trade = { id: string; d: string; side: "sale" | "buy" | null; code: string; partner: string | null; bizno: string | null; item: string | null; supply: number; vat: number; total: number; source: string; e?: boolean | null; /** 유형 번호를 증빙으로 정했는지. false = 짐작(확인 전) */ sure?: boolean; why?: string };
export type TradeLine =
  | ({ kind: "line" } & Trade)
  | { kind: "month" | "quarter" | "half" | "cum"; id: string; label: string; n: number; supply: number; vat: number; total: number };
export type TradeSum = { n: number; supply: number; vat: number; total: number };
const T0: TradeSum = { n: 0, supply: 0, vat: 0, total: 0 };
const tadd = (a: TradeSum, v: { supply: number; vat: number; total: number }): TradeSum => ({ n: a.n + 1, supply: a.supply + v.supply, vat: a.vat + v.vat, total: a.total + v.total });
const quarter = (ym: string) => Math.ceil(Number(ym.slice(5, 7)) / 3);
/** 전표 가운데 부가세 칸이 있는 것 */
export const tradesOf = (list: JVoucher[]): Trade[] => list.filter((v) => v.vat).map((v) => ({ id: v.id, d: v.d, side: v.side, code: v.vat!.code, partner: v.partner, bizno: v.bizno, item: (v.vat as { item?: string | null }).item ?? v.memo, supply: v.vat!.supply, vat: v.vat!.vat, total: v.vat!.total, source: v.source, e: (v.vat as { e?: boolean }).e ?? null }));
/** 쪽(매출·매입)과 유형 번호, 찾는 말(거래처·품명·사업자번호·금액)로 거른다 */
export function tradeList(list: Trade[], side: "sale" | "buy" | "", code = "", q = ""): Trade[] {
  const t = flat(q);
  return list.filter((v) => (!side || v.side === side) && (!code || v.code === code) && (!t || flat(`${v.partner ?? ""}${v.item ?? ""}${v.bizno ?? ""}`).includes(t) || String(v.total) === t || String(v.supply) === t));
}
/**
 * 날짜 순 줄 + 달이 끝날 때 [월계], 분기가 끝날 때 [분기 누계], 반기가 끝날 때 [반기 누계], 맨 끝에 [누계].
 * 누계는 조회 기간 안에서 센 값이다 (기간 앞의 거래는 들지 않는다).
 */
export function tradeBook(list: Trade[]): { rows: TradeLine[]; total: TradeSum } {
  const rows: TradeLine[] = [];
  let mo = T0, q = T0, h = T0, all = T0;
  list.forEach((x, i) => {
    const ym = x.d.slice(0, 7), next = list[i + 1]?.d.slice(0, 7);
    rows.push({ kind: "line", ...x });
    mo = tadd(mo, x); q = tadd(q, x); h = tadd(h, x); all = tadd(all, x);
    if (next === ym) return;
    rows.push({ kind: "month", id: `m:${ym}`, label: `[월계] ${Number(ym.slice(5, 7))}월`, ...mo }); mo = T0;
    const y = ym.slice(0, 4), qn = quarter(ym), nq = next ? `${next.slice(0, 4)}-${quarter(next)}` : "", hn = qn <= 2 ? 1 : 2, nh = next ? `${next.slice(0, 4)}-${quarter(next) <= 2 ? 1 : 2}` : "";
    if (nq !== `${y}-${qn}`) { rows.push({ kind: "quarter", id: `q:${y}-${qn}`, label: `[분기 누계] ${qn}분기`, ...q }); q = T0; }
    if (nh !== `${y}-${hn}`) { rows.push({ kind: "half", id: `h:${y}-${hn}`, label: `[반기 누계] ${hn === 1 ? "상" : "하"}반기`, ...h }); h = T0; }
  });
  if (list.length) rows.push({ kind: "cum", id: "cum", label: "[누계]", ...all });
  return { rows, total: all };
}
export type TradeGroup = TradeSum & { id: string; side: "sale" | "buy" | null; code: string; name: string };
/** 유형별 전표집계: 쪽(매출·매입)과 과세유형 번호마다 */
export function tradeByType(list: Trade[]): TradeGroup[] {
  const m = new Map<string, TradeGroup>();
  for (const v of list) { const id = `${v.side ?? ""}|${v.code}`; m.set(id, { ...tadd(m.get(id) ?? T0, v), id, side: v.side, code: v.code, name: "" }); }
  return [...m.values()].sort((a, b) => a.code.localeCompare(b.code));
}
/** 거래처별 집계: 같은 사업자번호(없으면 이름)끼리. 합계가 큰 거래처부터 */
export function tradeByPartner(list: Trade[]): TradeGroup[] {
  const m = new Map<string, TradeGroup>();
  for (const v of list) { const id = v.bizno?.replace(/\D/g, "") || v.partner || ""; m.set(id, { ...tadd(m.get(id) ?? T0, v), id, side: v.side, code: v.bizno ?? "", name: v.partner ?? m.get(id)?.name ?? "" }); }
  return [...m.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.name.localeCompare(b.name, "ko"));
}
/** 사업자번호 모양으로. 열 자리 사업자번호가 아니면(주민등록번호일 수 있는 열세 자리 포함) 적지 않는다 */
export function biznoText(s: string | null | undefined): string {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : "";
}

/** 사업자의 기초 잔액 기준일까지의 전표를 뺀다: 장부(gl_balances)는 그 전표를 움직임이 아니라 기초로 친다 */
export function movedOnly(list: JVoucher[], openings: Balances["openings"]): JVoucher[] {
  const asOf = new Map(openings.filter((o) => o.as_of).map((o) => [o.company_id, o.as_of!]));
  return asOf.size ? list.filter((v) => !(v.company_id && asOf.has(v.company_id) && v.d <= asOf.get(v.company_id)!)) : list;
}
/** 조회 기간을 달 단위로 넓힌다 (월계표·총계정원장 월별): 첫 달 1일부터 끝 달 말일까지 */
export function wholeMonths(from: string, to: string): [string, string] {
  const last = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate();
  return [`${from.slice(0, 7)}-01`, `${to.slice(0, 7)}-${String(last).padStart(2, "0")}`];
}

/* ── 장부끼리 맞는지 ─────────────────────────────────────── */
export type CrossPair = { label: string; dr: number; cr: number };
export type CrossCheck = {
  journal: CrossPair; trial: CrossPair; general: CrossPair | null;
  /** 세 장부의 차변 합이 같고 대변 합도 같고, 차변 = 대변 */ ok: boolean;
  /** 기초 잔액 기준일까지라 장부가 「기초」로 치는 전표 수 (분개장 합에서 뺐다) */ asOpening: number;
  /** 계정마다 분개장 합과 시산표의 기간 합이 다른 번호 */ badAccounts: string[];
};
/**
 * 분개장 합 = 시산표의 기간 합(gl_balances by account 의 dr·cr) = 총계정원장 합(by month 의 dr·cr).
 * 사업자의 기초 잔액 기준일까지의 전표는 장부가 움직임이 아니라 기초로 치므로 분개장 쪽에서도 빼고 견준다.
 */
export function crossCheck(chart: Chart, list: JVoucher[], trial: Pick<Balances, "rows" | "openings">, general?: BalanceRow[] | null): CrossCheck {
  const moved = movedOnly(list, trial.openings);
  const mine = new Map<string, { dr: number; cr: number }>();
  for (const v of moved) for (const l of v.lines) { const id = l.code || `?${l.k}`, x = mine.get(id) ?? { dr: 0, cr: 0 }; if (l.side === "D") x.dr += l.amount; else x.cr += l.amount; mine.set(id, x); }
  const theirs = new Map(byAccount(chart, trial.rows).map((a) => [a.code || `?${a.keys[0]}`, a]));
  const bad = [...new Set([...mine.keys(), ...theirs.keys()])].filter((id) => (mine.get(id)?.dr ?? 0) !== (theirs.get(id)?.dr ?? 0) || (mine.get(id)?.cr ?? 0) !== (theirs.get(id)?.cr ?? 0)).sort();
  const journal = { label: "분개장", dr: sum(moved, (v) => v.dr), cr: sum(moved, (v) => v.cr) };
  const t = { label: "시산표 (기간에 움직인 합)", dr: sum(trial.rows, (r) => r.dr), cr: sum(trial.rows, (r) => r.cr) };
  const g = general ? { label: "총계정원장 (달마다 합)", dr: sum(general, (r) => r.dr), cr: sum(general, (r) => r.cr) } : null;
  const same = [journal, t, ...(g ? [g] : [])];
  return { journal, trial: t, general: g, asOpening: list.length - moved.length, badAccounts: bad, ok: !bad.length && same.every((p) => p.dr === journal.dr && p.cr === journal.cr && p.dr === p.cr) };
}

/* ── 전표 양식 (전표출력) ─────────────────────────────────── */
export type SlipForm = {
  kind: SlipKind; title: string; /** 전표를 끊은 사업자 */ company?: string; d: string; no: number; partner: string; /** 이어지는 장이면 2, 3 … */ page: number; pages: number;
  rows: { account: string; memo: string; dr: number | null; cr: number | null; partner: string }[]; /** 마지막 장에만 합계. 이어지는 장은 null */ total: { dr: number; cr: number } | null;
};
/**
 * 전표 한 장의 양식. 입금·출금 전표는 상대 계정만(현금은 제목이 말한다), 대체 전표는 차변·대변을 모두 적는다.
 * 줄이 perSlip 을 넘으면 다음 장으로 잇고 합계는 마지막 장에만 적는다.
 */
export function slipForms(v: JVoucher, perSlip = 5, company?: string): SlipForm[] {
  const lines = v.slip === "transfer" ? v.lines : v.lines.filter((l) => !l.cash);
  const rows = lines.map((l) => ({ account: `${l.code ? `${l.code} ` : ""}${l.name}`, memo: l.memo ?? "", partner: l.partner ?? "", dr: l.side === "D" ? l.amount : null, cr: l.side === "C" ? l.amount : null }));
  const pages = Math.max(1, Math.ceil(rows.length / perSlip)), total = { dr: sum(lines, (l) => (l.side === "D" ? l.amount : 0)), cr: sum(lines, (l) => (l.side === "C" ? l.amount : 0)) };
  return Array.from({ length: pages }, (_, p) => ({ kind: v.slip, company, title: `${SLIP_LABEL[v.slip]}전표`, d: v.d, no: v.no, partner: v.partner ?? "", page: p + 1, pages, rows: rows.slice(p * perSlip, (p + 1) * perSlip), total: p === pages - 1 ? total : null }));
}
