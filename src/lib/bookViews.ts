/**
 * 장부 화면(계정별 원장, 거래처별 원장, 일계표·월계표, 합계잔액시산표)의 셈. 화면은 여기 값을 그대로 보인다.
 * gl_balances / gl_book (0164) 이 준 줄은 계정의 열쇠(sales_goods, exp:유류비, acc:108 …)마다 하나라서,
 * 같은 번호로 가는 열쇠를 한 줄로 모으는 일과 차변·대변 합계가 같은지 보는 일을 여기서 한다.
 * 기초 잔액을 안 넣은 사업자가 있으면 잔액은 「장부를 시작한 날부터 움직인 만큼」일 뿐이라 partial 로 알리고, 화면이 말로 적는다.
 */
import { isDebit, type AccClass, type AccGroup, type Chart, ACC_GROUPS, classOfGroup } from "./chart";
import type { BalanceRow, Balances, Book, BookRow } from "./ledgerBooks";

export const CLASS_ORDER: AccClass[] = ["asset", "liability", "equity", "income", "expense"];
export const CLASS_LABEL: Record<AccClass, string> = { asset: "자산", liability: "부채", equity: "자본", income: "수익", expense: "비용" };
/** 지난 해까지의 손익을 모아 보이는 계정 (저장하지 않고 화면에서만 옮긴다) */
export const RETAINED = "375";

/** 한 계정 번호의 합. open = 기간 전 잔액(차변 − 대변) */
export type AccLine = { code: string; name: string; cls: AccClass; group: AccGroup; open: number; dr: number; cr: number; keys: string[]; guess: boolean };
/** 번호 차례, 번호를 모르는 것은 맨 뒤 */
const byCode = (a: AccLine, b: AccLine) => (a.code && b.code ? (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) : a.code ? -1 : b.code ? 1 : a.name.localeCompare(b.name));
const idOf = (chart: Chart, k: string) => chart.codeOf(k) || `?${k}`;

/** 열쇠마다 온 줄을 계정 번호마다 한 줄로. 번호를 모르는 열쇠는 따로 한 줄씩 (합계에서 빠지면 안 된다) */
export function byAccount(chart: Chart, rows: BalanceRow[]): AccLine[] {
  const m = new Map<string, AccLine>();
  for (const r of rows) {
    const id = idOf(chart, r.k), a = chart.accountOf(r.k);
    const x = m.get(id) ?? { code: a.code, name: a.name, cls: a.cls, group: a.group, open: 0, dr: 0, cr: 0, keys: [], guess: !!a.guess || !a.code };
    x.open += r.open; x.dr += r.dr; x.cr += r.cr;
    if (!x.keys.includes(r.k)) x.keys.push(r.k);
    m.set(id, x);
  }
  return [...m.values()].sort(byCode);
}
export const endOf = (r: { open: number; dr: number; cr: number }) => r.open + r.dr - r.cr;
/** 그 계정이 늘어나는 쪽으로 본 잔액 (부채·자본·수익은 대변이 +) */
export const natural = (bal: number, cls: AccClass) => (isDebit(cls) ? bal : -bal);
const isPl = (cls: AccClass) => cls === "income" || cls === "expense";

/**
 * 회계연도(1월 1일) 앞의 손익은 이월이익잉여금으로 옮겨 보인다.
 * yearOpen = 그 해 1월 1일부터 부른 gl_balances 의 줄 (open 이 지난 해까지의 잔액). 기간이 1월 1일부터면 같은 줄을 넣는다.
 */
export function carryYear(chart: Chart, lines: AccLine[], yearOpen: BalanceRow[]): { lines: AccLine[]; carried: number } {
  const prior = new Map<string, number>();
  for (const a of byAccount(chart, yearOpen)) if (isPl(a.cls) && a.open) prior.set(a.code || `?${a.keys[0]}`, a.open);
  const carried = [...prior.values()].reduce((s, v) => s + v, 0);
  if (!prior.size) return { lines, carried: 0 };
  const out = lines.map((a) => { const p = prior.get(a.code || `?${a.keys[0]}`); return p ? { ...a, open: a.open - p } : a; });
  const at = out.findIndex((a) => a.code === RETAINED);
  if (at >= 0) out[at] = { ...out[at], open: out[at].open + carried };
  else {
    const a = chart.byCode.get(RETAINED);
    out.push({ code: RETAINED, name: a?.name ?? "이월이익잉여금", cls: "equity", group: "이익잉여금", open: carried, dr: 0, cr: 0, keys: chart.keysOf(RETAINED), guess: false });
    out.sort(byCode);
  }
  return { lines: out, carried };
}

/* ── 합계잔액시산표 ───────────────────────────────────────── */
export type TrialAmounts = { drBal: number; drSum: number; crSum: number; crBal: number };
export type TrialLine = TrialAmounts & { kind: "class" | "group" | "account"; id: string; name: string; code?: string; cls: AccClass; keys?: string[]; guess?: boolean };
export type Trial = { lines: TrialLine[]; total: TrialAmounts; /** 차변 합계 = 대변 합계, 차변 잔액 = 대변 잔액 */ ok: boolean; diffSum: number; diffBal: number; carried: number; accounts: number };
const ZERO: TrialAmounts = { drBal: 0, drSum: 0, crSum: 0, crBal: 0 };
const plus = (a: TrialAmounts, b: TrialAmounts): TrialAmounts => ({ drBal: a.drBal + b.drBal, drSum: a.drSum + b.drSum, crSum: a.crSum + b.crSum, crBal: a.crBal + b.crBal });
/** 합계 = 기간 전 잔액(남은 쪽에) + 기간의 차변·대변. 잔액 = 두 합계의 차이를 큰 쪽에 */
export function trialAmounts(a: { open: number; dr: number; cr: number }): TrialAmounts {
  const drSum = a.dr + Math.max(a.open, 0), crSum = a.cr + Math.max(-a.open, 0), bal = drSum - crSum;
  return { drSum, crSum, drBal: Math.max(bal, 0), crBal: Math.max(-bal, 0) };
}
export function trialBalance(chart: Chart, rows: BalanceRow[], opt: { yearOpen?: BalanceRow[] | null; zero?: boolean } = {}): Trial {
  const base = byAccount(chart, rows), { lines: accs, carried } = opt.yearOpen ? carryYear(chart, base, opt.yearOpen) : { lines: base, carried: 0 };
  const shown = accs.filter((a) => opt.zero || a.open || a.dr || a.cr);
  const lines: TrialLine[] = [];
  let total = ZERO;
  for (const cls of CLASS_ORDER) {
    const mine = shown.filter((a) => a.cls === cls);
    if (!mine.length) continue;
    const head: TrialLine = { kind: "class", id: `c:${cls}`, name: CLASS_LABEL[cls], cls, ...ZERO };
    lines.push(head);
    let sum = ZERO;
    for (const g of ACC_GROUPS.filter((x) => classOfGroup(x) === cls)) {
      const inG = mine.filter((a) => a.group === g);
      if (!inG.length) continue;
      const gl: TrialLine = { kind: "group", id: `g:${g}`, name: g, cls, ...ZERO };
      lines.push(gl);
      let gs = ZERO;
      for (const a of inG) { const t = trialAmounts(a); gs = plus(gs, t); lines.push({ kind: "account", id: `a:${a.code || a.keys[0]}`, name: a.name, code: a.code, cls, keys: a.keys, guess: a.guess, ...t }); }
      Object.assign(gl, gs); sum = plus(sum, gs);
    }
    Object.assign(head, sum); total = plus(total, sum);
  }
  const diffSum = total.drSum - total.crSum, diffBal = total.drBal - total.crBal;
  return { lines, total, ok: diffSum === 0 && diffBal === 0, diffSum, diffBal, carried, accounts: shown.length };
}

/* ── 기초 잔액이 있는지 ───────────────────────────────────── */
export type OpeningState = { /** 기초 잔액이 빠져 있어 잔액이 다가 아니다 */ partial: boolean; missing: string[]; entered: { name: string; as_of: string }[]; text: string; /** 잔액 칸 머리에 붙일 짧은 말. 다 들어 있으면 "" */ tag: string };
const ymd = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;
/**
 * 고른 사업자(없으면 모두)의 기초 잔액이 이 잔액에 들어 있는지와 화면에 적을 말.
 * 기초 잔액은 지점으로 나누지 않아서 지점(장흥·강진)을 고르면 들지 않는다. 기준일이 보는 기간보다 뒤여도 들지 않는다.
 */
export function openingState(b: Pick<Balances, "openings" | "start_on" | "to">, company = "", branch = ""): OpeningState {
  const r = openingText(b, company, branch), some = r.entered.length > 0 && !(branch && branch !== "none");
  return { ...r, tag: !r.partial ? "" : some ? "기초 잔액 일부 없이" : "기초 잔액 없이" };
}
function openingText(b: Pick<Balances, "openings" | "start_on" | "to">, company: string, branch: string): Omit<OpeningState, "tag"> {
  const list = b.openings.filter((o) => !company || o.company_id === company);
  const missing = list.filter((o) => !o.as_of).map((o) => o.name), entered = list.filter((o) => o.as_of).map((o) => ({ name: o.name, as_of: o.as_of! }));
  const late = entered.filter((e) => e.as_of > b.to), since = `장부를 시작한 날(${ymd(b.start_on)})`;
  const moved = "움직인 만큼만이라 실제 잔액과 달라요";
  if (branch && branch !== "none") return { partial: true, missing, entered, text: `기초 잔액은 지점으로 나누지 않아요. ${branch} 지점만 보는 지금은 기초 잔액이 빠져 있어서, 잔액은 그 지점에서 ${moved}.` };
  if (!list.length) return { partial: true, missing, entered, text: company === "none" ? `사업자를 모르는 전표만 모았어요. 기초 잔액은 사업자마다 넣기 때문에 여기 잔액은 ${moved}.` : `기초 잔액을 넣은 사업자가 없어요. 잔액은 ${since}부터 ${moved}.` };
  if (late.length) return { partial: true, missing, entered, text: `${late.map((e) => `${e.name}의 기초 잔액 기준일(${ymd(e.as_of)})`).join(", ")}이 보는 기간보다 뒤예요. 기준일까지의 기록은 장부에 넣지 않아서 이 기간에는 그 사업자 몫이 비어 있어요.` };
  if (!missing.length) return { partial: false, missing, entered, text: `기초 잔액이 들어 있어요 (${entered.map((e) => `${e.name} ${ymd(e.as_of)} 끝 기준`).join(", ")}).` };
  if (!entered.length) return { partial: true, missing, entered, text: `기초 잔액을 아직 넣지 않았어요. 잔액은 ${since}부터 ${moved}. 세무사에게 그 전날 시산표를 받아 「기초 잔액」에 넣으면 맞아져요.` };
  return { partial: true, missing, entered, text: `${missing.join(", ")}의 기초 잔액이 아직 없어요. 그 사업자 몫은 ${since}부터 움직인 만큼만 들어 있어요.` };
}

/* ── 계정별 원장 ─────────────────────────────────────────── */
export type BookLineView =
  | { kind: "open"; id: string; bal: number }
  | { kind: "line"; id: string; row: BookRow; bal: number }
  | { kind: "month" | "cum"; id: string; ym: string; dr: number; cr: number; bal: number };
/**
 * 전기이월 → 줄 → 달마다 [월계]·[누계]. 잔액은 그 계정이 늘어나는 쪽으로 바꿔 보인다.
 * rows 는 날짜 오름차순으로 온 줄. 다 읽지 않았으면(rows < n) 마지막 달의 월계는 적지 않는다 (반쪽 합계를 다 센 것처럼 보이면 안 된다).
 */
export function bookLines(book: Pick<Book, "open" | "n" | "rows">, cls: AccClass, opt: { months?: boolean } = {}): BookLineView[] {
  const out: BookLineView[] = [{ kind: "open", id: "open", bal: natural(book.open, cls) }];
  const complete = book.rows.length >= book.n, months = opt.months !== false;
  let mDr = 0, mCr = 0, cDr = 0, cCr = 0;
  book.rows.forEach((r, i) => {
    out.push({ kind: "line", id: `${r.id}:${r.i}`, row: r, bal: natural(r.bal, cls) });
    mDr += r.dr; mCr += r.cr; cDr += r.dr; cCr += r.cr;
    const ym = r.d.slice(0, 7), next = book.rows[i + 1];
    if (months && (next ? next.d.slice(0, 7) !== ym : complete)) {
      out.push({ kind: "month", id: `m:${ym}`, ym, dr: mDr, cr: mCr, bal: natural(r.bal, cls) }, { kind: "cum", id: `c:${ym}`, ym, dr: cDr, cr: cCr, bal: natural(r.bal, cls) });
      mDr = 0; mCr = 0;
    }
  });
  return out;
}
/** 서버가 준 줄마다 잔액이 앞 줄 잔액 + 차변 − 대변과 같은지 (쪽을 넘겨도 맞는지 화면이 확인한다). 틀린 첫 줄의 번호, 다 맞으면 -1 */
export function brokenAt(book: Pick<Book, "open" | "rows">, firstBal = book.open): number {
  let bal = firstBal;
  for (let i = 0; i < book.rows.length; i++) { const r = book.rows[i]; bal += r.dr - r.cr; if (bal !== r.bal) return i; }
  return -1;
}

/* ── 거래처별 원장 ───────────────────────────────────────── */
export type PartnerLine = { p: string | null; name: string; open: number; dr: number; cr: number; end: number };
export const NO_PARTNER = "거래처 안 적힘";
/** 한 계정(열쇠 여럿)의 거래처마다 한 줄. 잔액은 그 계정이 늘어나는 쪽. 남은 돈이 큰 거래처부터 */
export function partnerLines(rows: BalanceRow[], cls: AccClass, opt: { q?: string; zero?: boolean } = {}): { lines: PartnerLine[]; total: PartnerLine; all: number } {
  const m = new Map<string, PartnerLine>();
  for (const r of rows) {
    const p = r.p?.trim() || null, x = m.get(p ?? "") ?? { p, name: p ?? NO_PARTNER, open: 0, dr: 0, cr: 0, end: 0 };
    x.open += natural(r.open, cls); x.dr += r.dr; x.cr += r.cr;
    m.set(p ?? "", x);
  }
  const all = [...m.values()].map((x) => ({ ...x, end: x.open + natural(x.dr - x.cr, cls) }));
  const total = all.reduce<PartnerLine>((t, x) => ({ ...t, open: t.open + x.open, dr: t.dr + x.dr, cr: t.cr + x.cr, end: t.end + x.end }), { p: null, name: "합계", open: 0, dr: 0, cr: 0, end: 0 });
  const t = (opt.q ?? "").replace(/\s/g, "").toLowerCase();
  const lines = all.filter((x) => (opt.zero || x.end || x.dr || x.cr || x.open) && (!t || x.name.replace(/\s/g, "").toLowerCase().includes(t)))
    .sort((a, b) => Math.abs(b.end) - Math.abs(a.end) || a.name.localeCompare(b.name, "ko"));
  return { lines, total, all: all.length };
}

/** 총괄잔액의 왼쪽: 줄이 있는 거래처 이름 (가나다 순, 거래처 안 적힌 줄은 맨 뒤). rows = gl_balances(by: partner) 의 모든 계정 줄 */
export function partnerNames(rows: BalanceRow[], q = ""): { p: string | null; name: string }[] {
  const t = q.replace(/\s/g, "").toLowerCase(), seen = new Set<string>();
  for (const r of rows) seen.add(r.p?.trim() || "");
  return [...seen].map((p) => ({ p: p || null, name: p || NO_PARTNER })).filter((x) => !t || x.name.replace(/\s/g, "").toLowerCase().includes(t))
    .sort((a, b) => (a.p === null ? 1 : b.p === null ? -1 : a.name.localeCompare(b.name, "ko")));
}
/** 총괄잔액의 오른쪽: 한 거래처의 계정마다 한 줄 (번호 순). only = 볼 계정 번호를 거르는 함수 */
export function partnerAccounts(chart: Chart, rows: BalanceRow[], p: string | null, only?: (code: string) => boolean): AccLine[] {
  return byAccount(chart, rows.filter((r) => (r.p?.trim() || null) === p)).filter((a) => (a.open || a.dr || a.cr) && (!only || only(a.code)));
}

/* ── 일계표 · 월계표 ─────────────────────────────────────── */
export type PeriodAccount = { code: string; name: string; cls: AccClass; dr: number; cr: number; keys: string[] };
export type PeriodLine = { t: string; dr: number; cr: number; /** 그날(달) 차변 합 = 대변 합 */ ok: boolean; accounts: PeriodAccount[] };
export type PeriodView = { periods: PeriodLine[]; accounts: PeriodAccount[]; dr: number; cr: number; ok: boolean; /** 차·대가 안 맞는 날(달) */ bad: string[] };
/** gl_balances(by day|month) 의 줄을 날(달)마다, 그 안에서 계정 번호마다 모은다. 새 날짜가 위 */
export function periodView(chart: Chart, rows: BalanceRow[]): PeriodView {
  const days = new Map<string, BalanceRow[]>();
  for (const r of rows) if (r.t && (r.dr || r.cr)) days.set(r.t, [...(days.get(r.t) ?? []), r]);
  const acc = (list: BalanceRow[]): PeriodAccount[] => byAccount(chart, list).map((a) => ({ code: a.code, name: a.name, cls: a.cls, dr: a.dr, cr: a.cr, keys: a.keys }));
  const periods = [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([t, list]) => {
    const accounts = acc(list), dr = accounts.reduce((s, a) => s + a.dr, 0), cr = accounts.reduce((s, a) => s + a.cr, 0);
    return { t, dr, cr, ok: dr === cr, accounts };
  });
  const dr = periods.reduce((s, p) => s + p.dr, 0), cr = periods.reduce((s, p) => s + p.cr, 0);
  return { periods, accounts: acc(rows.filter((r) => r.t && (r.dr || r.cr))), dr, cr, ok: dr === cr && periods.every((p) => p.ok), bad: periods.filter((p) => !p.ok).map((p) => p.t) };
}
/** 2027-03-05 → 「3월 5일 (금)」, 2027-03 → 「2027년 3월」 */
export function periodLabel(t: string): string {
  if (t.length === 7) return `${t.slice(0, 4)}년 ${Number(t.slice(5, 7))}월`;
  const day = "일월화수목금토"[new Date(`${t}T00:00:00Z`).getUTCDay()];
  return `${Number(t.slice(5, 7))}월 ${Number(t.slice(8, 10))}일 (${day})`;
}

/** 회계연도 첫날 */
export const yearStart = (d: string) => `${d.slice(0, 4)}-01-01`;
/** 그 날(YYYY-MM-DD)이나 달(YYYY-MM)의 첫날과 끝날 */
export function periodDays(t: string): [string, string] {
  if (t.length !== 7) return [t, t];
  const last = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)), 0)).getUTCDate();
  return [`${t}-01`, `${t}-${String(last).padStart(2, "0")}`];
}
