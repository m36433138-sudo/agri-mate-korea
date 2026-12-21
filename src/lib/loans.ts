/**
 * 대출 (통장·자금 「대출」 탭): 원금·잔액·금리·이자 내는 날·만기.
 * 잔액·지금 만기·갚음 상태는 DB(_loan_refresh)가 기록에서 채우고, 여기서는 보여 줄 값만 계산한다.
 * 다음 이자 출금일(nextInterestDate)은 DB loan_next_interest 와, 만기 단계는 loan_maturity_stage 와 같게 맞춘다.
 * 대출 계좌번호는 끝 4자리만 다룬다 (tailOf: 통째로 붙여 넣어도 보내기 전에 끝 4자리만 남김).
 */
import { isKrHoliday } from "./krHolidays";
import { daysBetween } from "../../supabase/functions/_shared/loanAlerts";

export * from "../../supabase/functions/_shared/loanAlerts";

export type LoanEventKind = "이자" | "상환" | "추가대출" | "금리변경" | "만기연장";
export type RepaymentType = "일시상환" | "원금균등" | "원리금균등" | "기타";

export type LoanRow = {
  id: string;
  company_id: string;
  lender: string;
  lender_office: string | null;
  office_phone: string | null;
  loan_kind: string;
  nickname: string | null;
  account_tail: string | null;
  principal: number;
  start_date: string;
  first_maturity: string;
  repayment_type: RepaymentType;
  rate_kind: string | null;
  rate_reset_months: number | null;
  interest_day: number | null;
  interest_cycle_months: number;
  pay_account_id: string | null;
  collateral: string | null;
  memo: string | null;
  notify: string | null;
  interest_alert: boolean;
  balance: number;
  maturity_date: string;
  status: "active" | "repaid";
  repaid_on: string | null;
  created_at: string;
  updated_at: string;
};

export type LoanEvent = {
  id: string;
  loan_id: string;
  kind: LoanEventKind;
  event_date: string;
  amount: number | null;
  base_rate: number | null;
  spread: number | null;
  applied_rate: number | null;
  new_maturity: string | null;
  memo: string | null;
  created_by_name: string | null;
  created_at: string;
};

export const EVENT_KINDS: { value: LoanEventKind; label: string; hint: string }[] = [
  { value: "이자", label: "이자 냄", hint: "통장에서 빠져나간 이자 금액" },
  { value: "상환", label: "원금 갚음", hint: "갚은 만큼 잔액이 줄어요" },
  { value: "추가대출", label: "더 빌림", hint: "더 받은 만큼 잔액이 늘어요" },
  { value: "금리변경", label: "금리 바뀜", hint: "바뀐 날부터 새 금리로 보여요" },
  { value: "만기연장", label: "만기 연장", hint: "새 만기일로 알림을 다시 맞춰요" },
];
export const eventLabel = (k: LoanEventKind) => EVENT_KINDS.find((e) => e.value === k)?.label ?? k;
export const REPAYMENT_TYPES: RepaymentType[] = ["일시상환", "원금균등", "원리금균등", "기타"];
export const INTEREST_CYCLES = [1, 3, 6, 12] as const;
export const cycleLabel = (m: number) => (m === 1 ? "매달" : m === 12 ? "1년마다" : `${m}달마다`);

// ── 날짜 ─────────────────────────────────────────────────
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => iso(ms(d) + n * 86_400_000);
/** 달 더하기 (말일은 그 달 말일로: 1/31 + 1달 = 2/28) */
export function addMonths(d: string, months: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return iso(first.getTime());
}
const weekday = (d: string) => new Date(ms(d)).getUTCDay();
/** 은행이 쉬는 날: 토·일·공휴일 (DB kr_is_holiday 와 같은 목록) */
export const bankClosed = (d: string) => weekday(d) === 0 || weekday(d) === 6 || isKrHoliday(d);
/** 쉬는 날이면 다음 영업일 */
export function businessDay(d: string): string {
  let x = d;
  for (let i = 0; i < 15 && bankClosed(x); i++) x = addDays(x, 1);
  return x;
}
const monthIndex = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;

/**
 * 오늘이나 그 뒤 첫 이자 출금일. 대출일이 있는 달부터 주기마다, 예정일이 주말·공휴일이면 다음 영업일.
 * 대출일 당일이나 그 전 예정일은 세지 않는다. (DB loan_next_interest 와 같게)
 */
export function nextInterestDate(day: number | null | undefined, cycle: number | null | undefined, start: string, today: string): string | null {
  if (!day || !start || !today) return null;
  const step = cycle && cycle > 0 ? cycle : 1;
  const from = ms(addDays(today, -31)) > ms(start) ? addDays(today, -31) : start;
  let m = `${from.slice(0, 7)}-01`;
  for (let i = 0; i < 15; i++) {
    const diff = monthIndex(m) - monthIndex(start);
    if (diff >= 0 && diff % step === 0) {
      const last = addDays(addMonths(m, 1), -1);
      let s = addDays(m, day - 1);
      if (ms(s) > ms(last)) s = last;
      if (ms(s) > ms(start)) {
        s = businessDay(s);
        if (ms(s) >= ms(today)) return s;
      }
    }
    m = addMonths(m, 1);
  }
  return null;
}

/** 다음 금리 바뀌는 날(예상): 대출일부터 주기마다. 은행 안내가 오면 「금리 바뀜」으로 적는다 */
export function nextRateReset(start: string, resetMonths: number | null | undefined, today: string): string | null {
  if (!resetMonths || resetMonths <= 0) return null;
  for (let k = 1; k < 400; k++) {
    const d = addMonths(start, resetMonths * k);
    if (ms(d) > ms(today)) return d;
  }
  return null;
}

// ── 금리 ─────────────────────────────────────────────────
export type RateNow = { applied: number; base: number | null; spread: number | null; since: string };
const byDate = (a: LoanEvent, b: LoanEvent) => a.event_date.localeCompare(b.event_date) || a.created_at.localeCompare(b.created_at);

/** 오늘 적용되는 금리: 오늘이나 그 전에 시작한 「금리 바뀜」 중 가장 나중 것 (없으면 가장 이른 것) */
export function currentRate(events: LoanEvent[], today: string): RateNow | null {
  const rates = events.filter((e) => e.kind === "금리변경" && e.applied_rate != null).sort(byDate);
  if (!rates.length) return null;
  const past = rates.filter((e) => e.event_date <= today);
  const e = past.length ? past[past.length - 1] : rates[0];
  return { applied: Number(e.applied_rate), base: e.base_rate == null ? null : Number(e.base_rate), spread: e.spread == null ? null : Number(e.spread), since: e.event_date };
}

/** 오늘 뒤에 바뀌기로 적어 둔 금리 */
export function scheduledRate(events: LoanEvent[], today: string): RateNow | null {
  const e = events.filter((x) => x.kind === "금리변경" && x.applied_rate != null && x.event_date > today).sort(byDate)[0];
  return e ? { applied: Number(e.applied_rate), base: e.base_rate == null ? null : Number(e.base_rate), spread: e.spread == null ? null : Number(e.spread), since: e.event_date } : null;
}

/** 「4.12%」 (소수 셋째 자리까지, 끝 0 없이) */
export const pct = (n: number | null | undefined) => (n == null ? "" : `${Number(n.toFixed(3))}%`);
/** 「기준 3.63 + 가산 0.49」 */
export function rateParts(r: Pick<RateNow, "base" | "spread"> | null): string {
  if (!r || r.base == null || r.spread == null) return "";
  return `기준 ${Number(r.base.toFixed(3))} + 가산 ${Number(r.spread.toFixed(3))}`;
}
/** 기준 + 가산 (소수 3자리로 맞춰 부동소수 찌꺼기 없애기) */
export const ratePlus = (base: number, spread: number) => Math.round((base + spread) * 1000) / 1000;

/** 한 달 이자 어림 (잔액 × 금리 ÷ 12). 은행은 날수로 계산하니 참고만 */
export const monthlyInterest = (balance: number, rate: number | null | undefined) =>
  rate == null || balance <= 0 ? null : Math.round((balance * rate) / 100 / 12);

// ── 만기 ─────────────────────────────────────────────────
export type MaturityTone = "later" | "soon" | "urgent" | "today" | "late" | "repaid";
export type MaturityStatus = { tone: MaturityTone; days: number; title: string; detail: string };

const dot = (d: string) => d.replace(/-/g, ".");
export function maturityStatus(loan: Pick<LoanRow, "status" | "maturity_date" | "repaid_on">, today: string): MaturityStatus {
  const days = daysBetween(today, loan.maturity_date);
  if (loan.status === "repaid") return { tone: "repaid", days, title: "다 갚음", detail: loan.repaid_on ? `${dot(loan.repaid_on)}에 다 갚았어요` : "남은 대출이 없어요" };
  if (days > 90) return { tone: "later", days, title: `만기 D-${days}`, detail: `만기 ${dot(loan.maturity_date)}` };
  if (days > 30) return { tone: "soon", days, title: `만기 D-${days}`, detail: `만기 ${dot(loan.maturity_date)} · 연장·상환을 은행과 미리 정해 두세요` };
  if (days > 0) return { tone: "urgent", days, title: `만기 D-${days}`, detail: `만기 ${dot(loan.maturity_date)} · 연장 서류나 상환할 돈을 준비해 주세요` };
  if (days === 0) return { tone: "today", days, title: "오늘 만기", detail: "연장했으면 「만기 연장」, 갚았으면 「원금 갚음」을 적어 주세요" };
  return { tone: "late", days, title: `만기 ${-days}일 지남`, detail: "연장·상환이 끝났으면 기록을 남겨 주세요" };
}
export const MATURITY_TONE_STYLE: Record<MaturityTone, string> = {
  later: "bg-muted text-muted-foreground border-transparent",
  soon: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  urgent: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40",
  today: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40",
  late: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40",
  repaid: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
};
/** 홈·목록 맨 위에 알릴 만기 (30일 안·당일·지남) */
export const maturityNeedsAttention = (t: MaturityTone) => t === "urgent" || t === "today" || t === "late";

// ── 이름·합계 ─────────────────────────────────────────────
/** 「농협 농식품기업운전자금대출」 또는 별명 */
export const loanTitle = (l: Pick<LoanRow, "nickname" | "lender" | "loan_kind">) => l.nickname?.trim() || `${l.lender} ${l.loan_kind}`;
/** 계좌번호는 끝 4자리만: 붙여 넣은 번호에서도 숫자 끝 4자리만 남긴다 (4자리 안 되면 그대로 → 저장 때 걸러짐) */
export const tailOf = (s: string) => s.replace(/[^0-9]/g, "").slice(-4);

export type LoanTotals = {
  active: number;
  repaid: number;
  balance: number;
  principal: number;
  /** 금리를 아는 대출만 더한 한 달 이자 어림 */
  monthlyInterest: number;
  /** 금리 기록이 없는 대출 수 (한 달 이자에서 빠짐) */
  noRate: number;
  /** 가장 가까운 만기 (갚는 중인 것만) */
  nearest: { loan: LoanRow; days: number } | null;
  /** 가장 가까운 이자 출금일 */
  nextInterest: { loan: LoanRow; date: string } | null;
};

export function loanTotals(loans: LoanRow[], events: LoanEvent[], today: string): LoanTotals {
  const t: LoanTotals = { active: 0, repaid: 0, balance: 0, principal: 0, monthlyInterest: 0, noRate: 0, nearest: null, nextInterest: null };
  for (const l of loans) {
    if (l.status === "repaid") { t.repaid += 1; continue; }
    t.active += 1;
    t.balance += l.balance;
    t.principal += l.principal;
    const r = currentRate(events.filter((e) => e.loan_id === l.id), today);
    const m = monthlyInterest(l.balance, r?.applied);
    if (m == null) t.noRate += 1; else t.monthlyInterest += m;
    const days = daysBetween(today, l.maturity_date);
    if (!t.nearest || days < t.nearest.days) t.nearest = { loan: l, days };
    const n = nextInterestDate(l.interest_day, l.interest_cycle_months, l.start_date, today);
    if (n && n < l.maturity_date && (!t.nextInterest || n < t.nextInterest.date)) t.nextInterest = { loan: l, date: n };
  }
  return t;
}

/** 목록 순서: 갚는 중(만기 가까운 순) → 다 갚은 것(최근 순) */
export function sortLoans(loans: LoanRow[]): LoanRow[] {
  return [...loans].sort((a, b) => {
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    if (a.status === "active") return a.maturity_date.localeCompare(b.maturity_date) || b.balance - a.balance;
    return (b.repaid_on ?? "").localeCompare(a.repaid_on ?? "");
  });
}

/** 기록 최신 순 */
export const eventsNewestFirst = (events: LoanEvent[]) => [...events].sort((a, b) => byDate(b, a));

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
/** 기록 한 줄 요약: 「원금 갚음 · 10,000원」 「금리 바뀜 · 4.12% (기준 3.63 + 가산 0.49)」 「만기 연장 · 2028.03.18까지」 */
export function eventText(e: LoanEvent): string {
  const label = eventLabel(e.kind);
  if (e.kind === "금리변경") {
    const parts = rateParts({ base: e.base_rate == null ? null : Number(e.base_rate), spread: e.spread == null ? null : Number(e.spread) });
    return `${label} · ${pct(e.applied_rate == null ? null : Number(e.applied_rate))}${parts ? ` (${parts})` : ""}`;
  }
  if (e.kind === "만기연장") return `${label} · ${e.new_maturity ? dot(e.new_maturity) : ""}까지`;
  return `${label} · ${won(Number(e.amount ?? 0))}`;
}

// ── 입력 ─────────────────────────────────────────────────
const digits = (s: string) => s.replace(/[^0-9]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)) : null);
/** 「3.33」「3.33%」 → 3.33 (숫자 아니면 null) */
export function parseRate(s: string | null | undefined): number | null {
  const t = (s ?? "").replace(/[%\s]/g, "").replace(/,/g, ".");
  if (!t || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}
export const rateText = (n: number | null | undefined) => (n == null ? "" : String(Number(Number(n).toFixed(3))));
const moneyText = (n: number | null | undefined) => (n == null ? "" : n.toLocaleString("ko-KR"));

export type LoanForm = {
  company_id: string;
  lender: string;
  lender_office: string;
  office_phone: string;
  loan_kind: string;
  nickname: string;
  account_tail: string;
  principal: string;
  start_date: string;
  first_maturity: string;
  repayment_type: RepaymentType;
  rate_kind: string;
  rate_reset_months: string;
  interest_day: string;
  interest_cycle_months: number;
  pay_account_id: string;
  collateral: string;
  memo: string;
  notify: string;
  interest_alert: boolean;
  // 새로 등록할 때만: 지금 금리
  base_rate: string;
  spread: string;
  applied_rate: string;
  rate_since: string;
};

export function emptyLoanForm(): LoanForm {
  return {
    company_id: "", lender: "", lender_office: "", office_phone: "", loan_kind: "", nickname: "", account_tail: "", principal: "",
    start_date: "", first_maturity: "", repayment_type: "일시상환", rate_kind: "", rate_reset_months: "", interest_day: "", interest_cycle_months: 1,
    pay_account_id: "", collateral: "", memo: "", notify: "", interest_alert: true, base_rate: "", spread: "", applied_rate: "", rate_since: "",
  };
}

export function loanFormFrom(l: LoanRow): LoanForm {
  return {
    company_id: l.company_id, lender: l.lender, lender_office: l.lender_office ?? "", office_phone: l.office_phone ?? "", loan_kind: l.loan_kind,
    nickname: l.nickname ?? "", account_tail: l.account_tail ?? "", principal: moneyText(l.principal), start_date: l.start_date,
    first_maturity: l.first_maturity, repayment_type: l.repayment_type, rate_kind: l.rate_kind ?? "",
    rate_reset_months: l.rate_reset_months ? String(l.rate_reset_months) : "", interest_day: l.interest_day ? String(l.interest_day) : "",
    interest_cycle_months: l.interest_cycle_months || 1, pay_account_id: l.pay_account_id ?? "", collateral: l.collateral ?? "", memo: l.memo ?? "",
    notify: l.notify ?? "", interest_alert: l.interest_alert, base_rate: "", spread: "", applied_rate: "", rate_since: "",
  };
}

/** 적용 금리: 직접 적은 값, 없으면 기준 + 가산 */
export function formRate(f: Pick<LoanForm, "base_rate" | "spread" | "applied_rate">): number | null {
  const direct = parseRate(f.applied_rate);
  if (direct != null) return direct;
  const b = parseRate(f.base_rate), s = parseRate(f.spread);
  return b != null && s != null ? ratePlus(b, s) : null;
}

export function loanFormProblems(f: LoanForm, isNew: boolean): string[] {
  const p: string[] = [];
  if (!f.company_id) p.push("빌린 사업자를 골라 주세요");
  if (!f.lender.trim()) p.push("은행을 적어 주세요");
  if (!f.loan_kind.trim()) p.push("대출 종류를 적어 주세요");
  if (!money(f.principal)) p.push("대출금액을 적어 주세요");
  if (!f.start_date) p.push("대출일을 적어 주세요");
  if (!f.first_maturity) p.push("만기일을 적어 주세요");
  if (f.start_date && f.first_maturity && f.first_maturity < f.start_date) p.push("만기일이 대출일보다 빨라요");
  if (f.account_tail && tailOf(f.account_tail).length < 4) p.push("계좌번호는 끝 4자리를 적어 주세요");
  if (f.office_phone.trim() && !/^[0-9][0-9-]{6,14}$/.test(f.office_phone.trim())) p.push("지점 전화번호를 숫자와 -로 적어 주세요");
  const day = f.interest_day ? Number(f.interest_day) : null;
  if (day != null && (!Number.isInteger(day) || day < 1 || day > 31)) p.push("이자 내는 날은 1~31일로 적어 주세요");
  const reset = f.rate_reset_months ? Number(f.rate_reset_months) : null;
  if (reset != null && (!Number.isInteger(reset) || reset < 1 || reset > 60)) p.push("금리 바뀌는 주기는 1~60개월로 적어 주세요");
  if (isNew) {
    const r = formRate(f);
    if (r == null) p.push("지금 적용 금리(또는 기준·가산 금리)를 적어 주세요");
    else if (r < 0 || r > 30) p.push("금리를 다시 확인해 주세요 (0~30%)");
    if (f.rate_since && f.start_date && f.rate_since < f.start_date) p.push("금리 적용일이 대출일보다 빨라요");
  }
  return p;
}

export function loanPayload(f: LoanForm, id?: string): Record<string, unknown> {
  const tail = tailOf(f.account_tail);
  const base = parseRate(f.base_rate), spread = parseRate(f.spread);
  return {
    ...(id ? { id } : {}),
    company_id: f.company_id, lender: f.lender.trim(), lender_office: f.lender_office.trim(), office_phone: f.office_phone.trim(),
    loan_kind: f.loan_kind.trim(), nickname: f.nickname.trim(), account_tail: tail.length === 4 ? tail : "",
    principal: money(f.principal), start_date: f.start_date, first_maturity: f.first_maturity, repayment_type: f.repayment_type,
    rate_kind: f.rate_kind.trim(), rate_reset_months: f.rate_reset_months ? Number(f.rate_reset_months) : null,
    interest_day: f.interest_day ? Number(f.interest_day) : null, interest_cycle_months: f.interest_cycle_months,
    pay_account_id: f.pay_account_id || null, collateral: f.collateral.trim(), memo: f.memo.trim(), notify: f.notify.trim(),
    interest_alert: f.interest_alert,
    ...(id ? {} : { base_rate: base, spread, applied_rate: formRate(f), rate_since: f.rate_since || f.start_date }),
  };
}

export type EventForm = { kind: LoanEventKind; event_date: string; amount: string; base_rate: string; spread: string; applied_rate: string; new_maturity: string; memo: string };
export const emptyEventForm = (kind: LoanEventKind, date: string): EventForm =>
  ({ kind, event_date: date, amount: "", base_rate: "", spread: "", applied_rate: "", new_maturity: "", memo: "" });

export function eventProblems(f: EventForm, loan: Pick<LoanRow, "start_date" | "balance" | "maturity_date">): string[] {
  const p: string[] = [];
  if (!f.event_date) p.push("날짜를 적어 주세요");
  else if (f.event_date < loan.start_date) p.push("대출일보다 앞선 날짜예요");
  if (f.kind === "이자" || f.kind === "상환" || f.kind === "추가대출") {
    const a = money(f.amount);
    if (!a) p.push("금액을 적어 주세요");
    else if (f.kind === "상환" && a > loan.balance) p.push("남은 대출보다 많이 갚을 수 없어요");
  } else if (f.kind === "금리변경") {
    const r = formRate(f);
    if (r == null) p.push("바뀐 적용 금리(또는 기준·가산 금리)를 적어 주세요");
    else if (r < 0 || r > 30) p.push("금리를 다시 확인해 주세요 (0~30%)");
  } else {
    if (!f.new_maturity) p.push("새 만기일을 적어 주세요");
    else if (f.event_date && f.new_maturity < f.event_date) p.push("새 만기일이 연장한 날보다 빨라요");
  }
  return p;
}

export function eventPayload(f: EventForm, loanId: string): Record<string, unknown> {
  const out: Record<string, unknown> = { loan_id: loanId, kind: f.kind, event_date: f.event_date, memo: f.memo.trim() };
  if (f.kind === "금리변경") Object.assign(out, { base_rate: parseRate(f.base_rate), spread: parseRate(f.spread), applied_rate: formRate(f) });
  else if (f.kind === "만기연장") out.new_maturity = f.new_maturity;
  else out.amount = money(f.amount);
  return out;
}

/** 연장할 때 새 만기일 제안: 지금 만기 + 1년 */
export const suggestExtension = (maturity: string) => addMonths(maturity, 12);
/** 금리 바뀜 제안 날짜: 다음 바뀌는 날이 30일 안이면 그 날, 아니면 오늘 */
export function suggestRateDate(loan: Pick<LoanRow, "start_date" | "rate_reset_months">, today: string): string {
  const next = nextRateReset(loan.start_date, loan.rate_reset_months, addDays(today, -1));
  return next && daysBetween(today, next) <= 30 ? next : today;
}
