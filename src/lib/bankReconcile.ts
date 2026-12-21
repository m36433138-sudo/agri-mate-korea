/** 통장·자금: 사업자 필터, 다른 사업자 통장, 사업자간 이체, 출금 추천. 추천만 하고 돈은 사람이 승인할 때만 움직인다. */

export interface BankAccountRow {
  id: string; company_id: string; company_name: string; entity_type: "corp" | "sole" | null; branch: string | null; nickname: string;
  bank_code: string; bank_name: string; account_number_masked: string; is_active: boolean; sort_order: number;
  opening_balance: number; opening_date: string; balance: number; book_balance: number; bank_balance: number | null; bank_balance_at: string | null;
  diff: number | null; gap_count: number; first_gap_on: string | null; day_in: number; day_out: number;
  pending_in_count: number; pending_in_amount: number; pending_out_count: number; pending_out_amount: number;
  last_tx_at: string | null; last_synced_at: string | null;
}

export type BankMatchType = "customer" | "vendor" | "expense" | "card_settlement" | "internal_transfer" | "pre_switch" | "none";

export interface BankTxRow {
  id: string; bank_account_id: string; direction: "in" | "out"; amount: number; occurred_at: string; tx_date: string; time_known: boolean;
  balance_after: number | null; counterparty: string | null; description: string | null; memo: string | null; source: "sms" | "excel" | "api" | "manual";
  match_status: "pending" | "matched" | "ignored"; match_type: BankMatchType | null; pair_tx_id: string | null; to_account_id: string | null;
  inter_company: boolean; cross_company: boolean; card_id: string | null; note: string | null; decided_by_name: string | null; decided_at: string | null;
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

export interface OutflowOptions {
  vendors: { id: string; name: string; balance: number; holders: string[] }[];
  cards: { id: string; name: string; issuer: string | null; last4: string | null }[];
  aliases: { alias_norm: string; vendor_id: string; hits: number }[];
  rules: { id: string; keyword: string; category: string }[];
}
export interface OutflowCandidates {
  payments: { id: string; vendor_id: string; vendor: string; date: string; method: string | null }[];
  expenses: { ids: string[]; vendor: string | null; description: string | null; category: string | null; date: string }[];
  transfers: { id: string; account_id: string; counterparty: string | null; occurred_at: string }[];
}

export type OutflowKind = "vendor" | "expense" | "card_settlement" | "internal_transfer";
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
  pairTxId?: string;
  toAccountId?: string;
}

/** 적요에 이 말이 있으면 지출 분류를 추천한다 (지출 관리의 분류 이름). 직원이 넣은 규칙이 먼저다 */
export const KEYWORD_CATEGORIES: [RegExp, string][] = [
  [/한국전력|한전|전기요금|전기료|상수도|수도요금|도시가스|수도사업/, "전기·수도·가스"],
  [/케이티|^kt|kt\d|sk텔레콤|skt|엘지유플러스|lgu|유플러스|통신|인터넷요금/i, "통신비"],
  [/국세|세무서|지방세|군청|시청|부가세|원천세|수수료|등기|면허세/, "세금·수수료"],
  [/보험|손해|화재|생명|건강보험|국민연금|고용보험|산재/, "보험료"],
  [/임대료|월세|임차/, "임대료"],
  [/주유|오일|석유|유류/, "유류비"],
  [/택배|화물|운송|통운|로지스/, "운송·택배"],
  [/광고|인쇄|현수막/, "광고·인쇄"],
];

const nameFit = (a: string, b: string) => (a.length < 2 || b.length < 2 ? 0 : a === b ? 3 : (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b)) ? 2 : 0);

/** 출금 한 건 → 어디로 정리할지 추천 (점수 높은 순). 확실한 근거가 없으면 빈 목록 */
export function suggestOutflow(tx: Pick<BankTxRow, "amount" | "counterparty" | "description" | "memo" | "bank_account_id">,
  opts: OutflowOptions, cand: OutflowCandidates | undefined, accounts: BankAccountRow[], limit = 4): OutflowSuggestion[] {
  const out: OutflowSuggestion[] = [];
  const name = normalizeParty(tx.counterparty);
  const words = [tx.counterparty, tx.description, tx.memo].filter(Boolean).join(" ");
  const acc = new Map(accounts.map((a) => [a.id, a]));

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
    out.push({ kind: "vendor", score: fit ? 92 : 65, title: `${p.vendor} 출금 기록과 잇기`, reason: `${p.date} 에 같은 금액을 이미 적어 뒀어요`, vendorId: p.vendor_id, paymentId: p.id });
  }
  for (const e of cand?.expenses ?? []) {
    const fit = nameFit(name, normalizeParty(e.vendor));
    out.push({ kind: "expense", score: fit ? 90 : 60, title: `${e.vendor || e.category || "지출"} 지출과 잇기`, reason: `${e.date} 에 같은 금액 지출이 이미 있어요`, expenseIds: e.ids });
  }
  const vendorSeen = new Set((cand?.payments ?? []).map((p) => p.vendor_id));
  for (const v of opts.vendors) {
    if (vendorSeen.has(v.id)) continue;
    const alias = opts.aliases.find((a) => a.vendor_id === v.id && a.alias_norm === name);
    const holder = v.holders.some((h) => nameFit(name, normalizeParty(h)) === 3);
    const fit = nameFit(name, normalizeParty(v.name));
    let score = fit === 3 ? 80 : holder ? 78 : alias ? 72 + Math.min(alias.hits, 5) : fit === 2 ? 50 : 0;
    if (!score) continue;
    const full = Number(v.balance) > 0 && Number(v.balance) === Number(tx.amount);
    if (full) score += 10;
    const why = fit === 3 ? "이름이 같아요" : holder ? "예금주가 같아요" : alias ? "전에 이 이름을 이 거래처로 정리했어요" : "이름이 비슷해요";
    out.push({ kind: "vendor", score, title: `${v.name} 대금`, reason: `${why}${full ? " · 미지급과 금액이 같아요" : ""}`, vendorId: v.id });
  }
  if (/카드/.test(words) && !/카드\s*수수료/.test(words)) {
    const card = opts.cards.find((c) => c.last4 && words.includes(c.last4))
      ?? only(opts.cards.filter((c) => c.issuer && words.replace(/\s/g, "").includes(c.issuer.replace(/\s|카드/g, ""))));
    out.push({ kind: "card_settlement", score: card ? 75 : 45, title: card ? `${card.name} 카드대금` : "카드대금", reason: "적요에 「카드」가 있어요", cardId: card?.id });
  }
  const rule = [...opts.rules].sort((a, b) => b.keyword.length - a.keyword.length).find((r) => words.toLowerCase().includes(r.keyword.trim().toLowerCase()));
  const category = rule?.category ?? KEYWORD_CATEGORIES.find(([re]) => re.test(words) || re.test(name))?.[1];
  if (category) out.push({ kind: "expense", score: rule ? 74 : 58, title: `${category} 지출`, reason: rule ? `「${rule.keyword}」 규칙` : "적요로 보면", category });
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

const only = <T,>(xs: T[]): T | undefined => (xs.length === 1 ? xs[0] : undefined);

export const MATCH_LABEL: Record<BankMatchType, string> = {
  customer: "고객 입금", vendor: "거래처 출금", expense: "지출", card_settlement: "카드대금", internal_transfer: "통장 간 이체", pre_switch: "장부 전환 전", none: "장부에 안 넣음",
};

export function matchLabel(t: Pick<BankTxRow, "match_status" | "match_type" | "inter_company" | "direction">): string {
  if (t.match_status === "pending" || !t.match_type) return t.direction === "in" ? "입금 확인 전" : "정리 전";
  if (t.match_type === "internal_transfer") return t.inter_company ? "사업자간 이체" : "통장 간 이체";
  if (t.match_type === "none" && t.direction === "in") return "미수금 아님";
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
