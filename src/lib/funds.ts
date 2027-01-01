/**
 * 자금 화면(일일자금명세 = 경리일보, 자금계획, 예적금·차입금·어음)의 셈. 화면과 종이가 같은 값을 쓰게 순수 함수로만 둔다.
 * 자료는 fund_daily · fund_outlook · fund_plan_* (0166)가 주고, 통장 잔액은 통장·자금 화면(bank_account_balances)과 같은 값이다.
 * 앞날의 돈은 모두 「예상」이다: 적혀 있는 약속·기한·계획만 더하고 빼며, 월급·세금·앞으로 팔 것은 들어 있지 않다.
 */

import type { FundDaily, FundFlow, FundOutlook, FundPlan, FundPlanSave, FundSrc } from "./ledgerBooks";
export type { FundDaily, FundFlow, FundOutlook, FundPlan, FundPlans, FundPlanSave, FundSrc } from "./ledgerBooks";

export type FundAccount = FundDaily["accounts"][number];
export type FundCash = NonNullable<FundDaily["cash"]>[number];
export type FundMove = FundDaily["moves"][number];
export type FundBill = NonNullable<FundDaily["bills"]>[number];
export type FundLoan = NonNullable<FundDaily["loans"]>[number];
/** plan 만 사람이 적은 것이고 나머지는 전산이 다른 화면의 기록에서 안 것 */
export const SRC_LABEL: Record<FundSrc, string> = { plan: "직접 적은 계획", promise: "입금 약속", vendor: "거래처 외상", bill: "얀마 어음", settle: "얀마 정산서", loan_interest: "대출 이자", loan_due: "대출 만기" };
/** 그 줄이 나온 화면 (계획은 이 화면에서 고친다) */
export const flowLink = (f: Pick<FundFlow, "src" | "id"> & Partial<Pick<FundFlow, "url">>): string | null =>
  f.url ? f.url : f.src === "promise" ? "/receivables?tab=promise" : f.src === "vendor" ? (f.id ? `/purchases?purchase=${f.id}` : "/purchases") : f.src === "bill" || f.src === "settle" ? "/purchases?tab=settle"
    : f.src === "loan_interest" || f.src === "loan_due" ? `/bank?tab=loan${f.id ? `&loan=${f.id}` : ""}` : null;
/** 빠진 출처를 사람 말로 (missing 은 FundSrc 이거나 묶음 이름) */
const MISSING: Record<string, string> = { ...SRC_LABEL, cash: "현금 출납부", bills: "얀마 어음", loans: "대출", loan: "대출", yanmar: "얀마 어음과 정산서", receivable: "입금 약속", purchase: "거래처 외상", bank: "통장" };
export const missingText = (m: string[]): string | null => (m.length ? `권한이 없어 빠진 것: ${[...new Set(m.map((x) => MISSING[x] ?? x))].join(", ")}. 이 돈은 들어 있지 않아요.` : null);
/** 더존의 자금항목 이름을 본뜬 묶음 (고르기 쉬우라고 둔 것일 뿐, 셈에는 쓰지 않는다) */
export const PLAN_GROUPS: Record<"in" | "out", string[]> = { in: ["외상대금 회수", "기타 수입", "차입", "예적금 만기"], out: ["외상대금 지급", "인건비", "세금·공과금", "임차료", "차입금 상환", "지급이자", "일반경비", "기타 지출"] };

const DAY = 86_400_000;
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const addDays = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((n, x) => n + f(x), 0);
export const md = (d: string) => `${+d.slice(5, 7)}.${+d.slice(8, 10)}`;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
export const weekday = (d: string) => WEEK[new Date(utc(d)).getUTCDay()];

// ── 경리일보 ──────────────────────────────────────────────
export type Four = { prev: number; in: number; out: number; balance: number };
/** 통장에 마지막 거래가 들어온 지 이만큼 지나면 「오래된 잔액일 수 있어요」 (문자·엑셀이 안 들어온 것일 수 있다) */
export const STALE_DAYS = 7;
export type DailyPick = { company?: string; branch?: string };
export type DailyView = {
  on: string; accounts: FundAccount[]; /** 잔액을 아는 통장만 더한 것. 모르는 통장(기준일 전)은 bankUnknown 에 */ bank: Four; bankUnknown: string[];
  cash: FundCash[] | null; cashSum: Four | null; /** 현금 + 예금 (현금 출납부를 쓰는 지점이 없거나 못 보면 예금만) */ total: Four;
  stale: { name: string; last: string | null; days: number | null }[]; /** 은행이 찍어 준 잔액과 줄이 이어지지 않는 통장 */ gaps: string[]; /** 전일 + 입금 − 출금 ≠ 당일인 통장 (있으면 안 되는 일) */ broken: string[];
  moves: FundMove[]; moveIn: number; moveOut: number; unsorted: number; hidden: number;
  bills: FundBill[] | null; billSum: number | null; loans: FundLoan[] | null; loanSum: number | null; missing: string[];
};
/** 사업자 「모르는 것」(none)은 사업자가 없는 통장. 현금 출납부는 지점마다 있어 사업자를 골라도 그대로 보인다 (금고는 사업자로 나누지 않는다) */
const ofCompany = (pick: string | undefined, company: string | null | undefined) => !pick || (pick === "none" ? !company : company === pick);
export function dailyView(d: FundDaily, pick: DailyPick = {}): DailyView {
  const accounts = d.accounts.filter((a) => ofCompany(pick.company, a.company_id));
  const known = accounts.filter((a) => a.bal !== null && a.prev !== null);
  const bank: Four = { prev: sum(known, (a) => a.prev ?? 0), in: sum(known, (a) => a.in), out: sum(known, (a) => a.out), balance: sum(known, (a) => a.bal ?? 0) };
  const cash = d.cash?.filter((c) => !pick.branch || pick.branch === "none" || c.branch === pick.branch) ?? null;
  const cashSum: Four | null = cash?.length ? { prev: sum(cash, (c) => c.prev), in: sum(cash, (c) => c.in), out: sum(cash, (c) => c.out), balance: sum(cash, (c) => c.bal) } : null;
  const names = new Set(accounts.map((a) => a.name)), branches = new Set((cash ?? []).map((c) => c.branch));
  // 현금 줄의 account 는 「현금 장흥」처럼 지점 이름을 품는다
  const moves = d.moves.filter((m) => (m.src === "bank" ? names.has(m.account) : [...branches].some((b) => m.account.includes(b))));
  const bills = d.bills?.filter((b) => !pick.branch || pick.branch === "none" || b.branch === pick.branch) ?? null;
  const loans = d.loans?.filter((l) => ofCompany(pick.company, l.company_id)) ?? null;
  return {
    on: d.on, accounts, bank, bankUnknown: accounts.filter((a) => !known.includes(a)).map((a) => a.name), cash, cashSum,
    total: cashSum ? { prev: bank.prev + cashSum.prev, in: bank.in + cashSum.in, out: bank.out + cashSum.out, balance: bank.balance + cashSum.balance } : bank,
    stale: known.map((a) => ({ name: a.name, last: a.last_on, days: a.last_on ? daysBetween(a.last_on, d.on) : null })).filter((s) => s.days === null || s.days >= STALE_DAYS),
    gaps: accounts.filter((a) => a.gaps > 0).map((a) => a.name), broken: known.filter((a) => (a.prev ?? 0) + a.in - a.out !== a.bal).map((a) => a.name),
    moves, moveIn: sum(moves.filter((m) => m.dir === "in"), (m) => m.amount), moveOut: sum(moves.filter((m) => m.dir === "out"), (m) => m.amount), unsorted: moves.filter((m) => m.src === "bank" && !m.sorted).length, hidden: d.hidden_payroll,
    bills, billSum: bills ? sum(bills, (b) => b.left) : null, loans, loanSum: loans ? sum(loans, (l) => l.bal) : null, missing: d.missing,
  };
}
/** 통장 줄의 시각(서버가 준 때)을 한국 시각 HH:MM 으로. 시각을 모르는 줄(엑셀·현금)은 빈칸 */
export const moveTime = (at: string | null): string => {
  if (!at) return "";
  if (/^\d{2}:\d{2}/.test(at)) return at.slice(0, 5);
  const t = Date.parse(at);
  return Number.isNaN(t) ? "" : new Date(t + 9 * 3_600_000).toISOString().slice(11, 16);
};
/** 오래된 잔액을 알리는 글. 없으면 null */
export function staleText(v: Pick<DailyView, "stale">): string | null {
  if (!v.stale.length) return null;
  return `${v.stale.map((s) => (s.last ? `${s.name}은 ${md(s.last)} 거래가 마지막이에요(${s.days}일 전)` : `${s.name}은 들어온 거래가 없어요`)).join(", ")}. 그 뒤 거래가 아직 안 들어왔다면 잔액이 실제와 다를 수 있어요.`;
}
/** 요약용: 같은 곳·같은 상대·같은 방향을 한 줄로 (건수와 합계). 입금 먼저, 큰 금액부터 */
export type MoveSum = { key: string; account: string; dir: "in" | "out"; party: string; n: number; amount: number };
export function moveSummary(moves: FundMove[]): MoveSum[] {
  const by = new Map<string, MoveSum>();
  for (const m of moves) {
    const party = m.party?.trim() || m.memo?.trim() || "상대 모름", key = `${m.account}|${m.dir}|${party}`, x = by.get(key);
    if (x) { x.n += 1; x.amount += m.amount; } else by.set(key, { key, account: m.account, dir: m.dir, party, n: 1, amount: m.amount });
  }
  return [...by.values()].sort((a, b) => (a.dir === b.dir ? b.amount - a.amount : a.dir === "in" ? -1 : 1));
}

// ── 앞날 (예상) ───────────────────────────────────────────
const signed = (f: Pick<FundFlow, "dir" | "amount">) => (f.dir === "in" ? f.amount : -f.amount);
/** 잔액에 셈하는 줄: 끝낸 계획과 대출 만기 원금(대개 연장)은 뺀다 */
const counts = (f: FundFlow) => !f.done && f.src !== "loan_due" && f.amount !== 0;
/** 오늘 가진 돈: 통장 + 현금. 통장을 모르면 모름(null), 현금만 모르면 통장만 */
export const outlookStart = (o: Pick<FundOutlook, "bal" | "cash">): number | null => (o.bal === null ? null : o.bal + (o.cash ?? 0));
/** 자금계획을 읽을 시작일: 앞날부터 볼 때도 잔액을 이어 셈하려면 오늘부터 받아야 한다. 서버는 180일까지만 주므로 그보다 멀면 고른 날부터 받는다 */
export const outlookFrom = (from: string, to: string, today: string): string => (from > today && daysBetween(today, to) <= 180 ? today : from);
export type OutlookDay = { on: string; in: number; out: number; /** 그날 끝 예상 잔액. 오늘 잔액을 모르면 null */ balance: number | null; rows: FundFlow[]; /** 기한이 지났는데 아직 안 나간 것이 오늘에 얹혀 있다 */ late: number };
export type OutlookView = { /** 사업자나 줄의 종류를 골라 잔액을 셈하지 못했다 (가진 돈은 모든 사업자의 합만 안다) */ partial: boolean; days: OutlookDay[]; in: number; out: number; start: number | null; end: number | null; /** 잔액이 가장 적은 날 (오늘보다 줄어들 때만) */ low: OutlookDay | null; maturities: FundFlow[]; planned: number; known: number };
/**
 * 날짜마다 들어올 돈·나갈 돈·예상 잔액. 경영 현황(flowView)과 같은 규칙: 기한이 지난 나갈 돈은 오늘 나가는 것으로 치고,
 * 대출 만기 원금은 잔액에서 빼지 않고 따로 보인다. 돈이 움직이는 날만 줄이 생긴다 (everyDay 면 빈 날도).
 */
export function outlookView(o: Pick<FundOutlook, "today" | "bal" | "cash" | "rows"> & { from?: string }, from: string, to: string, opts: { src?: FundSrc[]; company?: string; everyDay?: boolean } = {}): OutlookView {
  const start = from < o.today ? o.today : from;
  const mine = o.rows.filter((r) => (!opts.src || opts.src.includes(r.src)) && (!opts.company || !r.company_id || r.company_id === opts.company));
  const live = mine.filter((r) => counts(r) && r.on <= to && (r.on >= start || (r.dir === "out" && start === o.today)))
    .map((r) => ({ ...r, at: r.on < start ? start : r.on })).sort((a, b) => a.at.localeCompare(b.at) || signed(b) - signed(a));
  const days: OutlookDay[] = [];
  // 오늘 잔액에서 시작한다. 조회가 오늘보다 뒤에서 시작하면 그 사이에 움직일 돈을 먼저 더해 둔다
  // 오늘 가진 돈은 모든 사업자의 통장·현금을 더한 값 하나뿐이다. 사업자를 골라 그 사업자의 줄만 더하고 빼면 맞지 않는 잔액이 되므로 모름으로 둔다
  const partial = !!opts.company || !!opts.src; // 일부 줄만 골라 보면 그 줄만으로 셈한 잔액은 틀린 값이다
  // 오늘부터 조회 시작일 사이의 줄을 받지 않았으면(너무 먼 앞날) 시작 잔액을 셈할 수 없다: 모름
  let bal = partial || (start > o.today && !!o.from && o.from > o.today) ? null : outlookStart(o);
  if (bal !== null && start > o.today) bal += sum(mine.filter((r) => counts(r) && r.on < start && (r.on >= o.today || r.dir === "out")), signed);
  const first = bal;
  const add = (on: string, rows: typeof live) => {
    const i = sum(rows.filter((r) => r.dir === "in"), (r) => r.amount), out = sum(rows.filter((r) => r.dir === "out"), (r) => r.amount);
    if (bal !== null) bal += i - out;
    days.push({ on, in: i, out, balance: bal, rows: rows.map(({ at: _at, ...r }) => r), late: rows.filter((r) => r.on < on).length });
  };
  if (opts.everyDay) for (let d = start; d <= to; d = addDays(d, 1)) add(d, live.filter((r) => r.at === d));
  else for (const d of [...new Set(live.map((r) => r.at))]) add(d, live.filter((r) => r.at === d));
  const low = first === null ? null : days.reduce<OutlookDay | null>((m, d) => (m === null || (d.balance ?? 0) < (m.balance ?? 0) ? d : m), null);
  return { partial, days, in: sum(days, (d) => d.in), out: sum(days, (d) => d.out), start: first, end: bal, low: low && first !== null && (low.balance ?? 0) < first ? low : null,
    maturities: mine.filter((r) => r.src === "loan_due" && r.on <= to && (r.on >= start || start === o.today)), planned: live.filter((r) => r.src === "plan").length, known: live.filter((r) => r.src !== "plan").length };
}
/** 경리일보 아래 칸: 기준일부터 7일 안에 나갈 돈. 기한이 지났는데 안 끝난 것(late)은 「기한 지남」으로 맨 위 */
export function weekOut(rows: FundFlow[], on: string, days = 7): { rows: FundFlow[]; total: number; lateTotal: number; inTotal: number } {
  const near = rows.filter((r) => counts(r) && r.on <= addDays(on, days)).map((r) => ({ ...r, late: !!r.late || r.on < on }));
  const out = near.filter((r) => r.dir === "out").sort((a, b) => a.on.localeCompare(b.on) || b.amount - a.amount);
  return { rows: out, total: sum(out, (r) => r.amount), lateTotal: sum(out.filter((r) => r.late), (r) => r.amount), inTotal: sum(near.filter((r) => r.dir === "in" && !r.late), (r) => r.amount) };
}

// ── 자금계획 적기 ─────────────────────────────────────────
export type PlanForm = { id?: string; rev?: number; on: string; dir: "in" | "out"; amount: string; title: string; grp: string; company_id: string; repeat: "none" | "monthly"; until: string; memo: string; done: boolean };
export const emptyPlan = (on: string, dir: "in" | "out" = "out"): PlanForm => ({ on, dir, amount: "", title: "", grp: "", company_id: "", repeat: "none", until: "", memo: "", done: false });
export const planForm = (r: FundPlan): PlanForm => ({ id: r.id, rev: r.rev, on: r.on, dir: r.dir, amount: String(r.amount), title: r.title, grp: r.grp ?? "", company_id: r.company_id ?? "", repeat: r.repeat, until: r.until ?? "", memo: r.memo ?? "", done: r.done });
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(utc(s)).toISOString().slice(0, 10) === s;
export const planAmount = (s: string): number | null => { const t = s.replace(/[,\s원]/g, ""); return /^\d+$/.test(t) ? Number(t) : null; };
/** 저장을 막는 까닭 (빈 목록이면 저장할 수 있다) */
export function planProblems(f: PlanForm): string[] {
  const out: string[] = [], amt = planAmount(f.amount);
  if (!isDate(f.on)) out.push("날짜를 골라 주세요");
  if (!f.title.trim()) out.push("무슨 돈인지 제목을 적어 주세요"); else if (f.title.trim().length > 60) out.push("제목은 60자까지예요");
  if (amt === null || amt <= 0) out.push("금액을 숫자로 적어 주세요"); else if (amt > 99_999_999_999) out.push("금액이 너무 커요");
  if (f.repeat === "monthly" && f.until && (!isDate(f.until) || f.until < f.on)) out.push("되풀이를 끝낼 날은 시작한 날보다 뒤여야 해요");
  if (/\d{6}-?[1-4]\d{6}/.test(`${f.title} ${f.memo}`)) out.push("주민등록번호는 적지 않아요");
  return out;
}
export const planPayload = (f: PlanForm): FundPlanSave => ({ ...(f.id ? { id: f.id, rev: f.rev } : {}), on: f.on, dir: f.dir, amount: planAmount(f.amount) ?? 0, title: f.title.trim(), grp: f.grp.trim() || null, company_id: f.company_id || null, repeat: f.repeat, until: f.repeat === "monthly" && f.until ? f.until : null, memo: f.memo.trim() || null, done: f.done });
/** 매달 되풀이하는 계획이 기간 안에 오는 날들 (적을 때 미리 보여 주는 용도; 셈은 fund_outlook 이 한다). 31일처럼 그 달에 없는 날은 말일로, 끝낼 날을 비우면 1년 */
export function planDates(p: Pick<FundPlan, "on" | "repeat"> & { until?: string | null }, from: string, to: string): string[] {
  if (p.repeat !== "monthly") return p.on >= from && p.on <= to ? [p.on] : [];
  const out: string[] = [], day = +p.on.slice(8, 10), stop = p.until || addDays(p.on, 365), end = stop < to ? stop : to;
  for (let y = +p.on.slice(0, 4), m = +p.on.slice(5, 7) - 1, i = 0; i < 240; i++, m++) {
    const yy = y + Math.floor(m / 12), mm = m % 12, last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    const d = `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
    if (d > end) break;
    if (d >= from) out.push(d);
  }
  return out;
}
