/** 통장·자금: 사업자 필터, 다른 사업자 통장, 사업자간 이체, 출금 추천. 추천만 하고 돈은 사람이 승인할 때만 움직인다. */
import { OLD_CATEGORY } from "@/lib/expenses";

export interface BankAccountRow {
  id: string; company_id: string; company_name: string; entity_type: "corp" | "sole" | null; branch: string | null; nickname: string;
  bank_code: string; bank_name: string; account_number_masked: string; is_active: boolean; sort_order: number;
  opening_balance: number; opening_date: string; balance: number; book_balance: number; bank_balance: number | null; bank_balance_at: string | null;
  diff: number | null; gap_count: number; first_gap_on: string | null; day_in: number; day_out: number;
  pending_in_count: number; pending_in_amount: number; pending_out_count: number; pending_out_amount: number;
  last_tx_at: string | null; last_synced_at: string | null;
}

export type BankMatchType = "customer" | "vendor" | "expense" | "card_settlement" | "internal_transfer" | "pre_switch" | "none" | "other_out" | "other_in";
/** 한 거래를 나눈 몫의 종류 (bank_tx_allocations.kind) */
export type AllocKind = "customer" | "vendor" | "expense" | "card_settlement" | "payroll" | "tax" | "loan_principal" | "loan_interest" | "loan_in" | "bill" | "owner" | "deposit" | "advance"
  | "card_payout" | "insurance" | "interest_income" | "subsidy" | "vendor_refund" | "tax_refund" | "other";

export interface BankTxRow {
  id: string; bank_account_id: string; direction: "in" | "out"; amount: number; occurred_at: string; tx_date: string; time_known: boolean;
  balance_after: number | null; counterparty: string | null; description: string | null; memo: string | null; source: "sms" | "excel" | "api" | "manual";
  match_status: "pending" | "matched" | "ignored"; match_type: BankMatchType | null; pair_tx_id: string | null; to_account_id: string | null;
  inter_company: boolean; cross_company: boolean; card_id: string | null; note: string | null; decided_by_name: string | null; decided_at: string | null;
  /** 정리한 몫의 종류들 (금액이 큰 것부터) */
  match_kinds?: AllocKind[] | null;
}

/** 「전체 통합」 */
export const ALL_COMPANIES = "all";

/** 「(주)업체 A」 「업체A㈜」 → 「업체a」 (DB _bank_norm_name 과 같은 규칙) */
export function normalizeParty(v: string | null | undefined): string {
  return (v ?? "").replace(/주식회사|유한회사|㈜/g, "").replace(/[(（][^)）]*[)）]/g, "").toLowerCase().replace(/[^가-힣a-z0-9]/g, "");
}

export interface CompanyOption { id: string; name: string; entity_type: "corp" | "sole" | null; accounts: number }

export function companyOptions(accounts: BankAccountRow[]): CompanyOption[] {
  const m = new Map<string, CompanyOption>();
  for (const a of accounts) {
    const c = m.get(a.company_id) ?? { id: a.company_id, name: a.company_name, entity_type: a.entity_type, accounts: 0 };
    c.accounts++; m.set(a.company_id, c);
  }
  return [...m.values()];
}

export const filterAccounts = (accounts: BankAccountRow[], company: string) =>
  company === ALL_COMPANIES ? accounts : accounts.filter((a) => a.company_id === company);

export interface BalanceTotals { balance: number; dayIn: number; dayOut: number; pendingIn: number; pendingInAmount: number; pendingOut: number; pendingOutAmount: number; warnings: number }

/** 쓰고 있는 통장만 합친다 */
export function balanceTotals(accounts: BankAccountRow[]): BalanceTotals {
  const t: BalanceTotals = { balance: 0, dayIn: 0, dayOut: 0, pendingIn: 0, pendingInAmount: 0, pendingOut: 0, pendingOutAmount: 0, warnings: 0 };
  for (const a of accounts) {
    if (!a.is_active) continue;
    t.balance += Number(a.balance); t.dayIn += Number(a.day_in); t.dayOut += Number(a.day_out);
    t.pendingIn += a.pending_in_count; t.pendingInAmount += Number(a.pending_in_amount);
    t.pendingOut += a.pending_out_count; t.pendingOutAmount += Number(a.pending_out_amount);
    if (balanceProblem(a)) t.warnings++;
  }
  return t;
}

/** 은행 잔액과 센 잔액이 다르면 알려 줄 말 */
export function balanceProblem(a: Pick<BankAccountRow, "diff" | "gap_count" | "first_gap_on">): string | null {
  if (!a.diff && !a.gap_count) return null;
  const when = a.first_gap_on ? `${Number(a.first_gap_on.slice(5, 7))}월 ${Number(a.first_gap_on.slice(8, 10))}일부터 ` : "";
  return a.diff ? `${when}빠진 거래가 있거나 기초 잔액이 달라요 (차이 ${Math.abs(Number(a.diff)).toLocaleString("ko-KR")}원)` : `${when}잔액이 이어지지 않는 줄이 있어요`;
}

/** 다른 사업자 통장: 거래한 사업장의 사업자를 아는데 돈이 오간 통장의 사업자가 거기 없을 때 (모르면 표시하지 않는다) */
export const isCrossCompany = (accountCompany: string | null | undefined, partyCompanies: string[] | null | undefined) =>
  !!accountCompany && !!partyCompanies?.length && !partyCompanies.includes(accountCompany);

/** 사업자간 이체: 우리 통장끼리인데 사업자가 다름 (법인 본점↔지점은 다른 사업장, 법인↔개인은 가지급금·가수금 확인) */
export function transferInfo(from: BankAccountRow | undefined, to: BankAccountRow | undefined): { interCompany: boolean; hint: string } {
  if (!from || !to) return { interCompany: false, hint: "" };
  if (from.company_id === to.company_id) return { interCompany: false, hint: "같은 사업자 통장끼리 옮긴 돈이라 매출·비용에 넣지 않아요." };
  const mixed = from.entity_type && to.entity_type && from.entity_type !== to.entity_type;
  return {
    interCompany: true,
    hint: mixed
      ? "법인과 개인사업자 사이 이체예요. 매출·비용에는 넣지 않고, 가지급금·가수금이 될 수 있어 세무사 확인이 필요해요."
      : "사업자간 이체로 따로 표시해요. 매출·비용에는 넣지 않아요.",
  };
}

export interface OutflowLoan { id: string; name: string; lender: string; balance: number; pay_account_id: string | null; interest_day: number | null; monthly: number | null }
/** 같은 상대를 전에 어떻게 정리했는지 */
export interface PartyHabit { n: string; kind: string; label: string | null; ref: string | null; branch?: string | null; hits: number }
export interface OutflowOptions {
  vendors: { id: string; name: string; balance: number; holders: string[] }[];
  cards: { id: string; name: string; issuer: string | null; last4: string | null }[];
  aliases: { alias_norm: string; vendor_id: string; hits: number }[];
  rules: { id: string; keyword: string; category: string }[];
  loans?: OutflowLoan[];
  habits?: PartyHabit[];
  can?: { payroll: boolean; bills: boolean };
}
/** 한 달 안의 같은 거래처 매입·지출 (새 지출을 만들기 전에 묻는다) */
export interface NearRecord { type: "purchase" | "expense"; id: string; vendor_id?: string | null; vendor: string | null; date: string; amount: number; method: string | null; same: boolean; expense_ids: string[]; category?: string | null }
export interface OutflowCandidates {
  payments: { id: string; vendor_id: string; vendor: string; date: string; method: string | null }[];
  expenses: { ids: string[]; vendor: string | null; description: string | null; category: string | null; date: string }[];
  transfers: { id: string; account_id: string; counterparty: string | null; occurred_at: string }[];
  bills?: { id: string; branch: string; due_on: string }[];
  loan_events?: { id: string; loan_id: string; loan: string; lender: string; kind: string; date: string }[];
  targets?: { source: string; ref: string; kind: "payroll" | "tax"; title: string; due_on: string | null }[];
  near?: NearRecord[];
  /** 받는 사람 이름으로 맡아 둔 계약금 (refund: 손으로 적어 둔 「돌려줌」 기록) */
  advances?: { id: string; customer: string; purpose: string; same: boolean; refund: string | null }[];
  /** 받는 사람이 우리 사업자의 대표 이름과 같다 */
  owner?: boolean;
  /** 받는 사람이 직원 이름과 같다 */
  staff?: boolean;
}

export type OutflowKind = "vendor" | "expense" | "card_settlement" | "internal_transfer" | "payroll" | "tax" | "loan" | "bill" | "owner" | "deposit" | "advance" | "other";
export interface OutflowSuggestion {
  kind: OutflowKind;
  score: number;
  title: string;
  reason: string;
  vendorId?: string;
  paymentId?: string;
  expenseIds?: string[];
  category?: string;
  cardId?: string;
  advanceId?: string;
  refundId?: string;
  pairTxId?: string;
  toAccountId?: string;
  /** 세금·보험료 이름 */
  label?: string;
  /** 몇 월분 (YYYY-MM) */
  period?: string;
  loanId?: string;
  loanEvents?: { id: string; kind: string; amount: number }[];
  /** 이자로 볼 금액. 비어 있으면 이자가 얼마인지 사람이 적어야 한다 */
  interest?: number;
  billId?: string;
  target?: { source: string; ref: string; title: string };
}

/** 적요에 이 말이 있으면 지출 분류를 추천한다 (지출 관리의 분류 이름). 직원이 넣은 규칙이 먼저고, 세금·4대보험은 아래 TAX_WORDS 로 간다 */
export const KEYWORD_CATEGORIES: [RegExp, string][] = [
  [/한국전력|한전|전기요금|전기료|상수도|수도요금|도시가스|수도사업/, "전기·수도·가스"],
  [/케이티|^kt|kt\d|sk텔레콤|skt|엘지유플러스|lgu|유플러스|통신|인터넷요금/i, "통신비"],
  [/수수료|등기/, "수수료"],
  [/과태료|범칙금|협회비/, "세금·공과금"],
  [/교육비/, "교육"],
  [/축의|조의금|부의금|화환/, "경조사"],
  [/보험|손해|화재|생명/, "보험료"],
  [/임대료|월세|임차/, "임대료"],
  [/주유|오일|석유|유류/, "유류비"],
  [/택배|화물|운송|통운|로지스/, "운송·택배"],
  [/광고|인쇄|현수막/, "광고·인쇄"],
];
/** 이 분류는 이름만으로 거의 틀리지 않는다 */
const SURE_CATEGORIES = ["전기·수도·가스", "통신비", "보험료", "임대료", "운송·택배", "수수료", "세금·공과금"];
/** 계산서가 따로 오지 않는 지출 (「계산서 없음」을 붙이지 않는다) */
const NO_BILL_CATEGORIES = ["보험료", "수수료", "세금·공과금", "경조사", "이자"];
/** 이 추천이면 계산서를 견줘 볼 만한 돈인지. 월급·세금·대출·보험료처럼 계산서가 안 오는 돈이면 아니다 */
export const wantsBill = (s: OutflowSuggestion | undefined) => !s || s.kind === "vendor" || (s.kind === "expense" && !NO_BILL_CATEGORIES.includes(s.category ?? ""));

export const TAX_LABELS = ["국민연금", "건강보험", "고용·산재보험", "4대보험", "원천세", "지방소득세", "부가세", "법인세·종합소득세", "지방세", "그 밖 세금"] as const;
/** 은행이 찍은 글자 → 무슨 세금·보험료인지 */
export const TAX_WORDS: [RegExp, (typeof TAX_LABELS)[number]][] = [
  [/국민연금|연금공단/, "국민연금"], [/건강보험|건보/, "건강보험"], [/고용보험|산재|근로복지/, "고용·산재보험"], [/4대\s*보험|사회보험/, "4대보험"],
  [/지방소득세/, "지방소득세"], [/원천세|원천징수|갑근세/, "원천세"], [/부가세|부가가치세/, "부가세"], [/법인세|종합소득세|종소세/, "법인세·종합소득세"],
  [/지방세|재산세|자동차세|취득세|주민세|면허세|위택스/, "지방세"],
];
const NATIONAL = /국세|세무서|홈택스/, LOCAL = /군청|시청|구청|도청/;
const PAY_WORDS = /급여|월급|상여|봉급|임금/, LOAN_WORDS = /이자|대출|여신|원리금|원금/, BILL_WORDS = /어음/;

const nameFit = (a: string, b: string) => (a.length < 2 || b.length < 2 ? 0 : a === b ? 3 : (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b)) ? 2 : 0);

export const moveMonth = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
export const periodText = (ym: string | null | undefined) => (ym ? `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월분` : "");
const dayText = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

/** 처음 고를 달: 세금·4대보험은 지난달 것, 월급은 15일까지면 지난달·뒤면 이번 달 */
export function defaultPeriod(kind: "payroll" | "tax", on: string, label?: string | null): string {
  const ym = on.slice(0, 7);
  if (kind === "payroll") return Number(on.slice(8, 10)) <= 15 ? moveMonth(ym, -1) : ym;
  return label === "지방세" ? ym : moveMonth(ym, -1);
}

/** 기억을 찾는 이름: DB _bank_party_norm 과 같은 순서 (받는 곳 → 내용 → 메모) */
export const partyKey = (t: Pick<BankTxRow, "counterparty" | "description" | "memo">) => normalizeParty([t.counterparty, t.description, t.memo].find((x) => x?.trim()) ?? "").slice(0, 80);

/** 이 값 이상이면 줄에서 바로 「이대로 정리」, 묶어서 한꺼번에 보여 줄 때는 더 확실한 것만 */
export const ONE_TAP = 70, BATCH = 80, PRESELECT = 58;

/** 더 적을 것 없이 바로 저장할 수 있는 추천인지 */
export function suggestionReady(s: OutflowSuggestion): boolean {
  switch (s.kind) {
    case "vendor": return !!(s.paymentId || s.vendorId);
    case "expense": return !!(s.expenseIds?.length || s.category);
    case "card_settlement": return !!s.cardId;
    case "internal_transfer": return !!s.toAccountId;
    case "payroll": return true;
    case "tax": return !!(s.label || s.target);
    case "loan": return !!s.loanEvents?.length || (!!s.loanId && s.interest != null);
    case "bill": return !!s.billId;
    case "advance": return !!(s.advanceId || s.refundId);
    default: return false;
  }
}

type SuggestTx = Pick<BankTxRow, "amount" | "counterparty" | "description" | "memo" | "bank_account_id"> & { tx_date?: string };

/** 출금 한 건 → 어디로 정리할지 추천 (점수 높은 순). 확실한 근거가 없으면 빈 목록 */
export function suggestOutflow(tx: SuggestTx, opts: OutflowOptions, cand: OutflowCandidates | undefined, accounts: BankAccountRow[], limit = 4): OutflowSuggestion[] {
  const out: OutflowSuggestion[] = [];
  const name = normalizeParty(tx.counterparty), key = partyKey(tx), on = tx.tx_date ?? "";
  const words = [tx.counterparty, tx.description, tx.memo].filter(Boolean).join(" "), tight = words.replace(/\s/g, "");
  const acc = new Map(accounts.map((a) => [a.id, a]));
  const near = (cand?.near ?? []).filter((n) => n.same);
  const tax = taxLabelOf(words, on);

  for (const t of cand?.transfers ?? []) {
    const to = acc.get(t.account_id);
    if (!to) continue;
    // 우연히 같은 금액이 들어온 손님 돈일 수 있어, 이름까지 우리 사업자일 때만 확실
    const ours = accounts.some((a) => nameFit(name, normalizeParty(a.company_name)) > 0 || nameFit(normalizeParty(t.counterparty), normalizeParty(a.company_name)) > 0);
    out.push({
      kind: "internal_transfer", score: ours ? 95 : 55, title: `${to.nickname}(으)로 옮긴 돈`, pairTxId: t.id, toAccountId: to.id,
      reason: ours ? "같은 금액이 우리 통장에 들어왔어요" : "같은 금액이 우리 다른 통장에 들어왔어요 · 손님 입금이 아닌지 확인",
    });
  }
  for (const p of cand?.payments ?? []) {
    const fit = nameFit(name, normalizeParty(p.vendor)) || (opts.aliases.some((a) => a.alias_norm === name && a.vendor_id === p.vendor_id) ? 3 : 0);
    out.push({ kind: "vendor", score: fit ? 92 : 65, title: `${p.vendor} 출금 기록과 잇기`, reason: `${dayText(p.date)}에 같은 금액을 이미 적어 뒀어요`, vendorId: p.vendor_id, paymentId: p.id });
  }
  for (const e of cand?.expenses ?? []) {
    const fit = nameFit(name, normalizeParty(e.vendor));
    out.push({ kind: "expense", score: fit ? 90 : 60, title: `${e.vendor || e.category || "지출"} 지출과 잇기`, reason: `${dayText(e.date)}에 같은 금액 지출이 이미 있어요`, expenseIds: e.ids });
  }
  // 한 달 안의 같은 거래처 지출·계좌이체 매입 (위 7일 안의 것은 빼고)
  const seenExpense = new Set((cand?.expenses ?? []).flatMap((e) => e.ids));
  for (const n of near) {
    if (!n.expense_ids.length || n.expense_ids.some((id) => seenExpense.has(id)) || (n.type === "purchase" && n.method !== "계좌이체")) continue;
    out.push({ kind: "expense", score: 84, title: `${n.vendor ?? "지출"} ${n.type === "purchase" ? "매입" : "지출"}과 잇기`, reason: `${dayText(n.date)}에 같은 금액을 계좌이체로 적어 뒀어요`, expenseIds: n.expense_ids });
  }

  // 급여·세금 쪽의 「낼 것」과 금액이 같다
  for (const g of cand?.targets ?? []) {
    const fit = g.kind === "payroll" ? cand?.staff || PAY_WORDS.test(words) : !!tax;
    out.push({
      kind: g.kind, score: fit ? 94 : 66, title: g.title, reason: `낼 금액과 같아요${g.due_on ? ` · ${dayText(g.due_on)}까지` : ""}${fit ? "" : " · 받는 곳이 맞는지 확인"}`, target: { source: g.source, ref: g.ref, title: g.title },
      label: g.kind === "tax" ? tax?.label : undefined, period: on ? defaultPeriod(g.kind, on, tax?.label) : undefined,
    });
  }
  for (const b of cand?.bills ?? []) {
    const fit = BILL_WORDS.test(words) || /얀마/.test(words);
    out.push({ kind: "bill", score: fit ? 91 : 66, title: `${b.branch} 어음 갚은 돈`, reason: `${dayText(b.due_on)} 만기 어음에 남은 돈과 같아요${fit ? "" : " · 맞는지 확인"}`, billId: b.id });
  }
  for (const e of cand?.loan_events ?? []) {
    const fit = LOAN_WORDS.test(words) || nameFit(name, normalizeParty(e.lender)) > 0;
    out.push({ kind: "loan", score: fit ? 91 : 66, title: `${e.lender} ${e.loan} ${e.kind} 기록과 잇기`, reason: `${dayText(e.date)}에 같은 금액을 대출에 적어 뒀어요`, loanId: e.loan_id, loanEvents: [{ id: e.id, kind: e.kind, amount: tx.amount }] });
  }

  for (const a of (cand?.advances ?? []).slice(0, 2)) {
    out.push({
      kind: "advance", score: a.refund ? 91 : a.same ? 78 : 63, title: `${a.customer}님 계약금 돌려준 돈`, ...(a.refund ? { refundId: a.refund } : { advanceId: a.id }),
      reason: a.refund ? "「돌려줌」으로 이미 적어 둔 돈과 같아요" : `맡아 둔 「${a.purpose}」${a.same ? "과 금액이 같아요" : "의 일부일 수 있어요 · 맞는지 확인"}`,
    });
  }
  if (cand?.owner) out.push({ kind: "owner", score: 73, title: OUT_LABEL.owner, reason: "대표님 이름으로 나간 돈이에요 · 무엇 때문인지만 골라 주세요" });
  if (/보증금/.test(words)) out.push({ kind: "deposit", score: 64, title: OUT_LABEL.deposit, reason: "적요에 「보증금」이 있어요 · 무슨 보증금인지 적어 주세요" });

  // 전에 같은 상대를 이렇게 정리했다
  const habits = key.length >= 2 ? (opts.habits ?? []).filter((h) => h.n === key) : [];
  const habitScore = (h: PartyHabit) => Math.min(h.hits, 5);
  for (const h of habits) {
    const reason = `전에 ${h.hits}번 이렇게 정리했어요`;
    if (h.kind === "payroll" && on) out.push({ kind: "payroll", score: 84 + habitScore(h), title: `월급 · ${periodText(defaultPeriod("payroll", on))}`, reason, period: defaultPeriod("payroll", on) });
    if (h.kind === "tax" && h.label) {
      const period = on ? defaultPeriod("tax", on, h.label) : undefined;
      out.push({ kind: "tax", score: 84 + habitScore(h), title: `${h.label}${period ? ` · ${periodText(period)}` : ""}`, reason, label: h.label, period });
    }
    if (h.kind === "card_settlement" && h.ref) {
      const c = opts.cards.find((x) => x.id === h.ref);
      if (c) out.push({ kind: "card_settlement", score: 82 + habitScore(h), title: `${c.name} 카드대금`, reason, cardId: c.id });
    }
    if (h.kind === "internal_transfer" && h.ref && acc.get(h.ref) && !(cand?.transfers ?? []).length) {
      out.push({ kind: "internal_transfer", score: 72, title: `${acc.get(h.ref)!.nickname}(으)로 옮긴 돈`, reason: `${reason} · 받은 쪽 입금은 아직 없어요`, toAccountId: h.ref });
    }
    if (h.kind === "expense" && h.label && h.label !== OLD_CATEGORY) out.push({ kind: "expense", score: near.length ? 57 : 76 + habitScore(h), title: `${h.label} 지출`, reason, category: h.label });
    if (["owner", "deposit", "other"].includes(h.kind) && !out.some((s) => s.kind === h.kind)) out.push({ kind: h.kind as OutflowKind, score: 62, title: OUT_LABEL[h.kind as OutflowKind], reason: `${reason} · 메모만 적어 주세요` });
  }
  const loan = loanSuggestion(tx, words, name, opts.loans ?? [], habits, on);
  if (loan && !out.some((s) => s.kind === "loan" && s.score >= 90)) out.push(loan);

  if (cand?.staff || PAY_WORDS.test(words)) {
    if (!out.some((s) => s.kind === "payroll" && s.score >= 80)) {
      const word = PAY_WORDS.test(words), period = on ? defaultPeriod("payroll", on) : undefined;
      out.push({ kind: "payroll", score: cand?.staff && word ? 88 : word ? 78 : 72, title: `월급${period ? ` · ${periodText(period)}` : ""}`, reason: word ? "적요에 「급여」가 있어요" : "직원 이름으로 나간 돈이에요", period });
    }
  }
  if (tax && !out.some((s) => s.kind === "tax" && s.score >= 80)) {
    const period = on ? defaultPeriod("tax", on, tax.label) : undefined;
    out.push({ kind: "tax", score: tax.sure ? 86 : 60, title: `${tax.label}${period ? ` · ${periodText(period)}` : ""}`, reason: tax.why, label: tax.label, period });
  }

  const vendorSeen = new Set((cand?.payments ?? []).map((p) => p.vendor_id));
  for (const v of opts.vendors) {
    if (vendorSeen.has(v.id)) continue;
    const alias = opts.aliases.find((a) => a.vendor_id === v.id && a.alias_norm === name);
    const holder = v.holders.some((h) => nameFit(name, normalizeParty(h)) === 3);
    const fit = nameFit(name, normalizeParty(v.name));
    let score = fit === 3 ? 79 : holder ? 78 : alias ? 72 + Math.min(alias.hits, 5) : fit === 2 ? 50 : 0;
    if (!score) continue;
    // 이름만 같으면 줄에서 고를 수는 있어도 「한꺼번에 정리」(BATCH)에는 미리 넣지 않는다: 금액까지 맞아야 한다
    const full = Number(v.balance) > 0 && Number(v.balance) === Number(tx.amount);
    const buy = near.find((n) => n.type === "purchase" && n.vendor_id === v.id && n.method !== "계좌이체");
    if (full || buy) score += fit === 3 ? 11 : 10;
    const why = fit === 3 ? "이름이 같아요" : holder ? "예금주가 같아요" : alias ? "전에 이 이름을 이 거래처로 정리했어요" : "이름이 비슷해요";
    out.push({ kind: "vendor", score, title: `${v.name} 대금`, reason: `${why}${full ? " · 미지급과 금액이 같아요" : buy ? ` · ${dayText(buy.date)} 매입과 금액이 같아요` : ""}`, vendorId: v.id });
  }
  // 체크카드는 쓴 그날 통장에서 바로 나간 돈이라 카드대금이 아니라 지출이다
  const check = /체크\s*카드|체크\s*승인/.test(words);
  if (/카드/.test(words) && !check && !/카드\s*수수료/.test(words) && !out.some((s) => s.kind === "card_settlement")) {
    const card = opts.cards.find((c) => c.last4 && words.includes(c.last4))
      ?? only(opts.cards.filter((c) => c.issuer && tight.includes(c.issuer.replace(/\s|카드/g, ""))));
    out.push({ kind: "card_settlement", score: card ? 75 : 45, title: card ? `${card.name} 카드대금` : "카드대금", reason: "적요에 「카드」가 있어요", cardId: card?.id });
  }
  const rule = [...opts.rules].sort((a, b) => b.keyword.length - a.keyword.length).find((r) => words.toLowerCase().includes(r.keyword.trim().toLowerCase()));
  const category = (rule?.category !== OLD_CATEGORY ? rule?.category : undefined) ?? (tax || /보증금/.test(words) ? undefined : KEYWORD_CATEGORIES.find(([re]) => re.test(words) || re.test(name))?.[1]);
  if (category && !out.some((s) => s.kind === "expense" && s.category === category)) {
    out.push({ kind: "expense", score: near.length ? 56 : rule ? 74 : SURE_CATEGORIES.includes(category) ? 72 : 58, title: `${category} 지출`, reason: rule ? `「${rule.keyword}」 규칙` : "적요로 보면", category });
  }
  if (check && !out.some((s) => s.kind === "expense")) out.push({ kind: "expense", score: near.length ? 56 : 60, title: "체크카드로 쓴 지출", reason: "쓴 날 바로 빠진 돈이에요 · 무엇에 썼는지만 골라 주세요" });
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

function taxLabelOf(words: string, on: string): { label: string; sure: boolean; why: string } | null {
  const hit = TAX_WORDS.find(([re]) => re.test(words));
  if (hit) return { label: hit[1], sure: true, why: `적요에 「${hit[0].exec(words)![0]}」 표시가 있어요` };
  if (NATIONAL.test(words)) {
    const m = Number(on.slice(5, 7)), d = Number(on.slice(8, 10));
    if (d >= 20 && [1, 4, 7, 10].includes(m)) return { label: "부가세", sure: false, why: `${m}월 하순에 나간 국세라 부가세로 보여요 · 맞는지 확인` };
    if (d >= 5 && d <= 15) return { label: "원천세", sure: false, why: "10일쯤 나간 국세라 원천세로 보여요 · 맞는지 확인" };
    return { label: "그 밖 세금", sure: false, why: "국세예요. 무슨 세금인지 골라 주세요" };
  }
  return LOCAL.test(words) ? { label: "지방세", sure: false, why: "관청으로 나간 돈이에요 · 맞는지 확인" } : null;
}

/** 대출 이자·원금으로 보이는지. 이자만 낸 금액이면 바로, 원금이 섞였으면 이자를 사람이 적는다 */
function loanSuggestion(tx: SuggestTx, words: string, name: string, loans: OutflowLoan[], habits: PartyHabit[], on: string): OutflowSuggestion | null {
  if (!loans.length) return null;
  const word = LOAN_WORDS.test(words), habit = habits.find((h) => ["loan", "loan_interest", "loan_principal"].includes(h.kind) && h.ref);
  const bank = loans.filter((l) => { const n = normalizeParty(l.lender); return n.length >= 2 && (nameFit(name, n) > 0 || normalizeParty(words).includes(n)); });
  const like = (l: OutflowLoan) => { const m = Number(l.monthly ?? 0); return m > 0 && tx.amount >= m * 0.7 && tx.amount <= m * 1.4; };
  const day = (l: OutflowLoan) => { if (!l.interest_day || !on) return false; const d = Math.abs(Number(on.slice(8, 10)) - l.interest_day); return Math.min(d, 30 - d) <= 5; };
  const mine = loans.filter((l) => l.pay_account_id === tx.bank_account_id);
  const loan = loans.find((l) => l.id === habit?.ref)
    ?? (word || bank.length ? only(bank) ?? only((bank.length ? bank : mine.length ? mine : loans).filter(like)) ?? only((bank.length ? bank : mine).filter(day)) ?? only(bank.length ? bank : mine) : only(mine.filter((l) => like(l) && day(l))));
  if (!loan) return word ? { kind: "loan", score: 58, title: "대출 갚은 돈", reason: "적요에 대출·이자가 있어요 · 어느 대출인지 골라 주세요" } : null;
  const interestOnly = like(loan) && !/원금|원리금/.test(words) && habit?.kind !== "loan" && habit?.kind !== "loan_principal";
  const onlyPrincipal = habit?.kind === "loan_principal";
  const base = habit ? 84 : word && (like(loan) || day(loan)) ? 82 : word || bank.length ? 72 : 68;
  return {
    kind: "loan", loanId: loan.id, interest: onlyPrincipal ? 0 : interestOnly ? tx.amount : undefined,
    score: onlyPrincipal || interestOnly ? base : Math.min(base, 66), title: `${loan.lender} ${loan.name} ${interestOnly ? "이자" : "갚은 돈"}`,
    reason: [habit ? `전에 ${habit.hits}번 이렇게 정리했어요` : interestOnly ? "한 달 이자와 비슷해요" : "은행·이자 날로 보면", onlyPrincipal || interestOnly ? "" : "이자가 얼마인지 적어 주세요"].filter(Boolean).join(" · "),
  };
}

const only = <T,>(xs: T[]): T | undefined => (xs.length === 1 ? xs[0] : undefined);

export const OUT_LABEL: Record<OutflowKind, string> = {
  vendor: "거래처에 줌", expense: "지출", card_settlement: "카드대금", internal_transfer: "내 통장끼리", payroll: "월급", tax: "세금·4대보험", loan: "대출 갚음", bill: "어음 갚음",
  owner: "대표가 가져감", deposit: "보증금", advance: "돌려준 계약금", other: "그 밖",
};
export const MATCH_LABEL: Record<BankMatchType, string> = {
  customer: "고객 입금", vendor: "거래처 출금", expense: "지출", card_settlement: "카드대금", internal_transfer: "통장 간 이체", pre_switch: "장부 전환 전", none: "장부에 안 넣음", other_out: "나눠 정리함", other_in: "나눠 정리함",
};
export const ALLOC_LABEL: Record<"in" | "out", Partial<Record<AllocKind, string>>> = {
  out: { vendor: "거래처 출금", expense: "지출", card_settlement: "카드대금", payroll: "월급", tax: "세금·4대보험", loan_principal: "대출 원금", loan_interest: "대출 이자", bill: "어음 갚음", owner: "대표가 가져감", deposit: "보증금", advance: "계약금 돌려줌", other: "그 밖" },
  in: { customer: "고객 입금", advance: "맡아 둔 계약금", loan_in: "대출금", vendor_refund: "거래처 환불", card_payout: "카드사 입금", insurance: "보험금", interest_income: "예금 이자", subsidy: "보조금", owner: "대표가 넣음", tax_refund: "세금 환급", deposit: "보증금 돌려받음", other: "그 밖" },
};

export function matchLabel(t: Pick<BankTxRow, "match_status" | "match_type" | "inter_company" | "direction" | "match_kinds">): string {
  if (t.match_status === "pending" || !t.match_type) return t.direction === "in" ? "입금 확인 전" : "정리 전";
  if (t.match_type === "internal_transfer") return t.inter_company ? "사업자간 이체" : "통장 간 이체";
  if (t.match_type === "other_out" || t.match_type === "other_in") {
    const names = [...new Set((t.match_kinds ?? []).map((k) => ALLOC_LABEL[t.direction][k] ?? k))];
    if (names.length === 2 && names.every((n) => n.startsWith("대출"))) return "대출 원금·이자";
    return names.length === 0 ? MATCH_LABEL[t.match_type] : names.length === 1 ? names[0] : `${names[0]} 외 ${names.length - 1}`;
  }
  return MATCH_LABEL[t.match_type];
}

/** 나눠 넣은 금액이 출금액과 맞는지 (저장 단추 아래 안내) */
export function splitProblem(total: number, parts: number[]): string | null {
  if (parts.length === 0) return "하나 이상 골라 주세요";
  if (parts.some((p) => !(p > 0))) return "금액을 적어 주세요";
  const sum = parts.reduce((s, p) => s + p, 0);
  if (sum === total) return null;
  const d = Math.abs(total - sum).toLocaleString("ko-KR");
  return sum < total ? `${d}원이 남았어요` : `출금액보다 ${d}원 많아요`;
}
