/**
 * 자금 화면(일일자금명세 = 경리일보, 자금계획, 예적금·차입금·어음)의 셈. 화면과 종이가 같은 값을 쓰게 순수 함수로만 둔다.
 * 자료는 fund_daily · fund_outlook · fund_plan_* (0166)가 주고, 통장 잔액은 통장·자금 화면(bank_account_balances)과 같은 값이다.
 * 앞날의 돈은 모두 「예상」이다: 적혀 있는 약속·기한·계획만 더하고 빼며, 월급·세금·앞으로 팔 것은 들어 있지 않다.
 */

/** 통장 하나의 하루: 전일잔액 + 입금 − 출금 = 당일잔액. last_tx_on = 그날까지 마지막으로 거래가 들어온 날 (null = 거래가 하나도 없음) */
export type FundAccount = { id: string; company_id: string | null; company_name: string | null; branch: string | null; nickname: string; bank_name: string | null; masked: string | null; prev: number; in: number; out: number; balance: number; last_tx_on: string | null };
/** 지점 금고의 현금 (현금 출납부). opening_date null = 출납부를 아직 시작하지 않음 → 잔액을 모른다 */
export type FundCash = { branch: string; opening_date: string | null; prev: number; in: number; out: number; balance: number };
/** 그날 들고 난 줄. what = 정리한 곳(거래처 대금, 경비 …), 없으면 아직 정리 전 */
export type FundMove = { src: "bank" | "cash"; id: string; /** 통장 줄이면 그 통장 */ account_id?: string | null; where: string; branch?: string | null; at: string | null; dir: "in" | "out"; amount: number; party: string | null; memo: string | null; what: string | null };
/** 남은 얀마 어음 (지급어음) */
export type FundBill = { id: string; branch: string; bill_no: string | null; sale_month: string | null; due_on: string | null; remaining: number };
export type FundLoan = { id: string; name: string; lender: string | null; company_id?: string | null; balance: number; maturity_date: string | null };
/** fund_daily(p_on). bills · loans 가 null 이면 그 화면을 볼 권한이 없다는 뜻 (0 이 아니다). hidden = 급여라서 가린 통장 줄 수 */
export type FundDaily = { on: string; today: string; accounts: FundAccount[]; cash: FundCash[]; moves: FundMove[]; hidden: number; bills: FundBill[] | null; loans: FundLoan[] | null };

export type OutlookKind = "plan" | "promise" | "vendor" | "bill" | "settle" | "interest" | "maturity";
export const OUTLOOK_LABEL: Record<OutlookKind, string> = { plan: "직접 적은 계획", promise: "입금 약속", vendor: "거래처 외상", bill: "얀마 어음", settle: "얀마 정산서", interest: "대출 이자", maturity: "대출 만기" };
/** 앞날의 한 줄. amt 는 들어올 돈 +, 나갈 돈 −. kind = plan 만 사람이 적은 것이고 나머지는 전산이 다른 화면의 기록에서 안 것 */
export type OutlookRow = { kind: OutlookKind; on: string; amt: number; title: string; url: string | null; plan_id?: string | null; grp?: string | null; company_id?: string | null };
/** fund_outlook(p_from, p_to). balance = 오늘 통장과 현금을 더한 것 (모르면 null). blind = 권한이 없어 빠진 출처 */
export type FundOutlook = { from: string; to: string; today: string; balance: number | null; rows: OutlookRow[]; blind: OutlookKind[] };

export type PlanRepeat = "none" | "monthly";
/** fund_plans 한 줄. dir in = 들어올 돈, out = 나갈 돈. 매달 되풀이는 on 의 날(日)에, 그 달에 그 날이 없으면 말일에 */
export type FundPlanRow = { id: string; on: string; dir: "in" | "out"; amount: number; title: string; grp: string | null; company_id: string | null; repeat: PlanRepeat; until?: string | null; done: boolean; memo?: string | null; created_by_name?: string | null; mine?: boolean };
export type FundPlans = { can_write: boolean; rows: FundPlanRow[] };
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
const four = <T extends Four>(list: T[]): Four => ({ prev: sum(list, (x) => x.prev), in: sum(list, (x) => x.in), out: sum(list, (x) => x.out), balance: sum(list, (x) => x.balance) });
/** 통장에 마지막 거래가 들어온 지 이만큼 지나면 「오래된 잔액일 수 있어요」 (문자·엑셀이 안 들어온 것일 수 있다) */
export const STALE_DAYS = 7;
export type DailyPick = { company?: string; branch?: string };
export type DailyView = {
  on: string; accounts: FundAccount[]; bank: Four; cash: FundCash[]; cashSum: Four | null; /** 현금 + 예금. 현금 출납부를 시작하지 않은 지점이 있으면 예금만 더하고 cashUnknown 에 그 지점을 적는다 */ total: Four; cashUnknown: string[];
  stale: { nickname: string; last: string | null; days: number | null }[]; /** 전일 + 입금 − 출금 ≠ 당일인 통장 (있으면 안 되는 일) */ broken: string[];
  moves: FundMove[]; moveIn: number; moveOut: number; hidden: number;
  bills: FundBill[] | null; billSum: number | null; loans: FundLoan[] | null; loanSum: number | null;
};
/** 「공통」(none)은 지점이 없는 통장. 현금 출납부는 지점마다 있어 사업자를 골라도 그대로 보인다 (금고는 사업자로 나누지 않는다) */
const inPick = (p: DailyPick, company: string | null | undefined, branch: string | null | undefined) =>
  (!p.company || (p.company === "none" ? !company : company === p.company)) && (!p.branch || (p.branch === "none" ? !branch : branch === p.branch));
export function dailyView(d: FundDaily, pick: DailyPick = {}): DailyView {
  const accounts = d.accounts.filter((a) => inPick(pick, a.company_id, a.branch));
  const cash = pick.company && pick.company !== "none" && !pick.branch ? d.cash : d.cash.filter((c) => !pick.branch || c.branch === pick.branch);
  const known = cash.filter((c) => c.opening_date && c.opening_date <= d.on), cashUnknown = cash.filter((c) => !known.includes(c)).map((c) => c.branch);
  const bank = four(accounts), cashSum = known.length ? four(known) : null;
  const ids = new Set(accounts.map((a) => a.id)), branches = new Set(cash.map((c) => c.branch));
  const moves = d.moves.filter((m) => (m.src === "bank" ? !m.account_id || ids.has(m.account_id) : branches.has(m.branch ?? m.where)));
  const bills = d.bills?.filter((b) => !pick.branch || b.branch === pick.branch) ?? null;
  const loans = d.loans?.filter((l) => !pick.company || l.company_id === undefined || inPick({ company: pick.company }, l.company_id, null)) ?? null;
  return {
    on: d.on, accounts, bank, cash, cashSum, cashUnknown, total: cashSum ? four([bank, cashSum]) : bank,
    stale: accounts.map((a) => ({ nickname: a.nickname, last: a.last_tx_on, days: a.last_tx_on ? daysBetween(a.last_tx_on, d.on) : null })).filter((s) => s.days === null || s.days >= STALE_DAYS),
    broken: accounts.filter((a) => a.prev + a.in - a.out !== a.balance).map((a) => a.nickname),
    moves, moveIn: sum(moves.filter((m) => m.dir === "in"), (m) => m.amount), moveOut: sum(moves.filter((m) => m.dir === "out"), (m) => m.amount), hidden: d.hidden,
    bills, billSum: bills ? sum(bills, (b) => b.remaining) : null, loans, loanSum: loans ? sum(loans, (l) => l.balance) : null,
  };
}
/** 오래된 잔액을 알리는 글. 없으면 null */
export function staleText(v: DailyView): string | null {
  if (!v.stale.length) return null;
  return `${v.stale.map((s) => (s.last ? `${s.nickname}은 ${md(s.last)} 거래가 마지막이에요(${s.days}일 전)` : `${s.nickname}은 들어온 거래가 없어요`)).join(", ")}. 그 뒤 거래가 아직 안 들어왔다면 잔액이 실제와 다를 수 있어요.`;
}
/** 요약용: 같은 곳·같은 상대·같은 방향을 한 줄로 (건수와 합계). 큰 금액부터 */
export type MoveSum = { key: string; where: string; dir: "in" | "out"; party: string; n: number; amount: number };
export function moveSummary(moves: FundMove[]): MoveSum[] {
  const by = new Map<string, MoveSum>();
  for (const m of moves) {
    const party = m.party?.trim() || m.what?.trim() || "상대 모름", key = `${m.where}|${m.dir}|${party}`, x = by.get(key);
    if (x) { x.n += 1; x.amount += m.amount; } else by.set(key, { key, where: m.where, dir: m.dir, party, n: 1, amount: m.amount });
  }
  return [...by.values()].sort((a, b) => (a.dir === b.dir ? b.amount - a.amount : a.dir === "in" ? -1 : 1));
}

// ── 앞날 (예상) ───────────────────────────────────────────
export type OutlookDay = { on: string; in: number; out: number; /** 그날 끝 예상 잔액. 오늘 잔액을 모르면 null */ balance: number | null; rows: OutlookRow[]; /** 기한이 지났는데 아직 안 나간 것이 오늘에 얹혀 있다 */ late: number };
export type OutlookView = { days: OutlookDay[]; in: number; out: number; start: number | null; end: number | null; low: OutlookDay | null; maturities: OutlookRow[]; planned: number; known: number };
/**
 * 날짜마다 들어올 돈·나갈 돈·예상 잔액. 경영 현황(flowView)과 같은 규칙: 기한이 지난 나갈 돈은 오늘 나가는 것으로 치고,
 * 대출 만기 원금은 대개 연장하므로 잔액에서 빼지 않고 따로 보인다. 돈이 움직이는 날만 줄이 생긴다 (everyDay 면 빈 날도).
 */
export function outlookView(o: Pick<FundOutlook, "today" | "balance" | "rows">, from: string, to: string, opts: { kinds?: OutlookKind[]; everyDay?: boolean } = {}): OutlookView {
  const start = from < o.today ? o.today : from;
  const live = o.rows.filter((r) => r.kind !== "maturity" && r.amt !== 0 && (!opts.kinds || opts.kinds.includes(r.kind)) && r.on <= to && (r.on >= start || (r.amt < 0 && start === o.today)))
    .map((r) => ({ ...r, was: r.on, on: r.on < start ? start : r.on })).sort((a, b) => a.on.localeCompare(b.on) || b.amt - a.amt);
  const days: OutlookDay[] = [];
  // 오늘 잔액에서 시작한다. 조회가 오늘보다 뒤에서 시작하면 그 사이에 움직일 돈을 먼저 더해 둔다
  let bal = o.balance;
  if (bal !== null && start > o.today) bal += sum(o.rows.filter((r) => r.kind !== "maturity" && r.on < start), (r) => r.amt);
  const first = bal;
  const add = (on: string, rows: typeof live) => {
    const i = sum(rows.filter((r) => r.amt > 0), (r) => r.amt), out = -sum(rows.filter((r) => r.amt < 0), (r) => r.amt);
    if (bal !== null) bal += i - out;
    days.push({ on, in: i, out, balance: bal, rows: rows.map(({ was, ...r }) => ({ ...r, on: was })), late: rows.filter((r) => r.was < on).length });
  };
  if (opts.everyDay) for (let d = start; d <= to; d = addDays(d, 1)) add(d, live.filter((r) => r.on === d));
  else for (const d of [...new Set(live.map((r) => r.on))]) add(d, live.filter((r) => r.on === d));
  const low = first === null ? null : days.reduce<OutlookDay | null>((m, d) => (m === null || (d.balance ?? 0) < (m.balance ?? 0) ? d : m), null);
  return { days, in: sum(days, (d) => d.in), out: sum(days, (d) => d.out), start: first, end: bal, low: low && first !== null && (low.balance ?? 0) < first ? low : null,
    maturities: o.rows.filter((r) => r.kind === "maturity" && r.on <= to), planned: live.filter((r) => r.kind === "plan").length, known: live.filter((r) => r.kind !== "plan").length };
}
/** 경리일보 아래 칸: 기준일부터 7일 안에 나갈 돈 (지난 것은 「지남」으로 맨 위) */
export function weekOut(o: Pick<FundOutlook, "rows">, on: string, days = 7): { rows: (OutlookRow & { late: boolean })[]; total: number } {
  const rows = o.rows.filter((r) => r.kind !== "maturity" && r.amt < 0 && r.on <= addDays(on, days)).map((r) => ({ ...r, late: r.on < on })).sort((a, b) => a.on.localeCompare(b.on) || a.amt - b.amt);
  return { rows, total: -sum(rows, (r) => r.amt) };
}

// ── 자금계획 적기 ─────────────────────────────────────────
export type PlanForm = { id?: string; on: string; dir: "in" | "out"; amount: string; title: string; grp: string; company_id: string; repeat: PlanRepeat; until: string; memo: string };
export const emptyPlan = (on: string, dir: "in" | "out" = "out"): PlanForm => ({ on, dir, amount: "", title: "", grp: "", company_id: "", repeat: "none", until: "", memo: "" });
export const planForm = (r: FundPlanRow): PlanForm => ({ id: r.id, on: r.on, dir: r.dir, amount: String(r.amount), title: r.title, grp: r.grp ?? "", company_id: r.company_id ?? "", repeat: r.repeat, until: r.until ?? "", memo: r.memo ?? "" });
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s)) && new Date(utc(s)).toISOString().slice(0, 10) === s;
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
export const planPayload = (f: PlanForm) => ({ id: f.id, on: f.on, dir: f.dir, amount: planAmount(f.amount) ?? 0, title: f.title.trim(), grp: f.grp.trim() || null, company_id: f.company_id || null, repeat: f.repeat, until: f.repeat === "monthly" && f.until ? f.until : null, memo: f.memo.trim() || null });
/** 매달 되풀이하는 계획이 기간 안에 오는 날들. 31일처럼 그 달에 없는 날은 말일로 */
export function planDates(p: Pick<FundPlanRow, "on" | "repeat" | "until">, from: string, to: string): string[] {
  if (p.repeat !== "monthly") return p.on >= from && p.on <= to ? [p.on] : [];
  const out: string[] = [], day = +p.on.slice(8, 10), end = p.until && p.until < to ? p.until : to;
  for (let y = +p.on.slice(0, 4), m = +p.on.slice(5, 7) - 1, i = 0; i < 240; i++, m++) {
    const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12, last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    const d = `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
    if (d > end) break;
    if (d >= from) out.push(d);
  }
  return out;
}
