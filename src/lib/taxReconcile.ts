/**
 * 세금계산서 대사 (migration 0114): 매입은 매입관리 전표 추천, 매출은 거래 원장과 비교.
 * 여기서는 추천만 하고, 연결·지출 등록은 직원이 눌러야 RPC 가 한다.
 */
import { normalizeParty } from "./bankReconcile";
import { bizDigits, type Direction, type IssueDraft } from "./hometaxExcel";
import { asTaxType, TAX_TYPES, type TaxType } from "./taxType";

export type ReconcileStatus = "unmatched" | "partial" | "matched" | "ignored";
export type TaxLink = { id: string; target_type: string; target_id: string; allocated_amount: number; created_expense: boolean };
export type TaxInvoice = {
  id: string; company_id: string; doc_kind: string; direction: Direction; tax_type: TaxType; nts_confirm_num: string | null;
  write_date: string; issue_date: string | null; nts_send_date: string | null; purpose_type: string | null;
  counterparty_id_type: string; counterparty_biz_no: string | null; counterparty_name: string; counterparty_ceo: string | null; counterparty_email: string | null;
  customer_id: string | null; vendor_id: string | null; customers?: { name: string } | null; supply_amount: number; vat_amount: number; total_amount: number;
  is_modified: boolean; reconcile_status: ReconcileStatus; ignore_reason: string | null; raw_summary: Record<string, string> | null;
  tax_invoice_links: TaxLink[]; tax_invoice_items: { line_no: number; name: string | null; supply_amount: number | null }[];
};

export const STATUS_LABEL: Record<Direction, Record<ReconcileStatus, string>> = {
  purchase: { unmatched: "대사 전", partial: "일부 연결", matched: "대사 완료", ignored: "제외" },
  sales: { unmatched: "고객 미확인", partial: "일부", matched: "고객 확인", ignored: "제외" },
};
/** 본점 ↔ 지점 계산서: 고객·매입과 맞출 것이 없다 */
export const OWN_LABEL = "우리 사업장끼리";
export const isOpen = (r: Pick<TaxInvoice, "reconcile_status">) => r.reconcile_status === "unmatched" || r.reconcile_status === "partial";
/** 아직 잇지 않은 금액 (음수 계산서는 음수) */
export const leftOf = (r: Pick<TaxInvoice, "total_amount" | "tax_invoice_links">) => r.total_amount - r.tax_invoice_links.reduce((s, l) => s + l.allocated_amount, 0);

export type InvoiceSum = { n: number; supply: number; vat: number; total: number };
/** own = 우리 사업장끼리 주고받은 계산서인지 (정리할 것에 세지 않는다) */
export function summarizeInvoices(rows: TaxInvoice[], own: (r: TaxInvoice) => boolean = () => false) {
  const zero = (): InvoiceSum => ({ n: 0, supply: 0, vat: 0, total: 0 });
  const byType = Object.fromEntries(TAX_TYPES.map((t) => [t, zero()])) as Record<TaxType, InvoiceSum>;
  const all = zero(), open = { n: 0, total: 0 };
  for (const r of rows) {
    if (r.reconcile_status === "ignored") continue;
    for (const a of [byType[asTaxType(r.tax_type)], all]) { a.n++; a.supply += r.supply_amount; a.vat += r.vat_amount; a.total += r.total_amount; }
    if (isOpen(r) && !own(r)) { open.n++; open.total += r.direction === "purchase" ? leftOf(r) : r.total_amount; }
  }
  return { byType, all, open, ignored: rows.filter((r) => r.reconcile_status === "ignored").length };
}

/* ── 매입 추천 ────────────────────────────────────────────────── */

export type PurchaseCand = { id: string; purchase_date: string; vendor_id: string | null; vendor_name: string; business_number?: string | null; total_amount: number; is_return?: boolean | null; tax_invoice: boolean };
export type PurchaseSuggestion = { ids: string[]; score: number; reason: string; total: number };

export const signedPurchase = (p: Pick<PurchaseCand, "total_amount" | "is_return">) => (p.is_return ? -p.total_amount : p.total_amount);
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400_000;

/** 같은 거래처인지: 둘 다 사업자번호가 있으면 번호로만, 아니면 정리한 상호로 */
export function sameParty(inv: Pick<TaxInvoice, "counterparty_biz_no" | "counterparty_id_type" | "counterparty_name" | "vendor_id">, p: Pick<PurchaseCand, "business_number" | "vendor_name" | "vendor_id">): boolean {
  if (inv.vendor_id && inv.vendor_id === p.vendor_id) return true;
  const a = inv.counterparty_id_type === "biz_no" ? bizDigits(inv.counterparty_biz_no) : null, b = bizDigits(p.business_number);
  if (a && b) return a === b;
  const n = normalizeParty(inv.counterparty_name);
  return n.length >= 2 && n === normalizeParty(p.vendor_name);
}

/** 이미 이은 금액을 뺀 매입의 남은 금액 */
export function purchaseLeft(rows: Pick<TaxInvoice, "tax_invoice_links">[]): (p: Pick<PurchaseCand, "id" | "total_amount" | "is_return">) => number {
  const used = new Map<string, number>();
  for (const r of rows) for (const l of r.tax_invoice_links) if (l.target_type === "purchase") used.set(l.target_id, (used.get(l.target_id) ?? 0) + l.allocated_amount);
  return (p) => signedPurchase(p) - (used.get(p.id) ?? 0);
}

/**
 * 「계산서 받음」이 아직 없는 매입에서 추천: 같은 거래처·같은 금액 ±7일 → 그 달 매입 합계(월합산) → 같은 금액 한 달 안 → 이름은 다르지만 금액·날짜가 맞음.
 * 근거가 없으면 비운다. 자동으로 잇지 않는다.
 */
export function suggestPurchases(inv: TaxInvoice, purchases: PurchaseCand[], left: (p: PurchaseCand) => number = signedPurchase): PurchaseSuggestion[] {
  const need = leftOf(inv);
  if (!need || inv.direction !== "purchase") return [];
  const pool = purchases.filter((p) => !p.tax_invoice && Math.sign(left(p)) === Math.sign(need) && days(p.purchase_date, inv.write_date) <= 62);
  const out: PurchaseSuggestion[] = [];
  const add = (ps: PurchaseCand[], score: number, reason: string) => {
    const ids = ps.map((p) => p.id).sort();
    if (!out.some((s) => s.ids.join() === ids.join())) out.push({ ids, score, reason, total: ps.reduce((s, p) => s + left(p), 0) });
  };
  const mine = pool.filter((p) => sameParty(inv, p));
  const month = mine.filter((p) => p.purchase_date.slice(0, 7) === inv.write_date.slice(0, 7));
  if (month.length > 1 && month.reduce((s, p) => s + left(p), 0) === need) add(month, 90, `${Number(inv.write_date.slice(5, 7))}월 매입 ${month.length}건 합계와 같아요`);
  for (const p of pool) {
    const d = days(p.purchase_date, inv.write_date), party = sameParty(inv, p);
    if (left(p) !== need) continue;
    if (party && d <= 7) add([p], 95 - d / 10, "거래처와 금액이 같고 날짜가 가까워요");
    else if (party && d <= 31) add([p], 80 - d / 10, "거래처와 금액이 같아요 (날짜 확인)");
    else if (!party && d <= 7) add([p], 50 - d / 10, "금액과 날짜는 맞지만 거래처 이름이 달라요");
  }
  // 정확히 같은 것이 없을 때만: 같은 거래처의 가까운 매입 (나눠 끊었거나 금액이 다른 것)
  if (!out.length) for (const p of mine) { const d = days(p.purchase_date, inv.write_date); if (d <= 7) add([p], 30 - d / 10, Math.abs(left(p)) > Math.abs(need) ? "매입의 일부만 발급한 계산서일 수 있어요" : "거래처는 같지만 금액이 모자라요"); }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

/** 매입이 없는 일반 경비일 때 고를 지출 분류 (고르기만 도와준다) */
export function suggestCategory(name: string, items: string): string | null {
  const s = `${name} ${items}`;
  const rules: [RegExp, string][] = [[/전력|전기|수도|가스|도시가스/, "전기·수도·가스"], [/통신|텔레콤|인터넷|전화/, "통신비"], [/임대|임차|월세/, "임대료"], [/보험/, "보험료"], [/주유|유류|경유|휘발유|석유/, "유류비"],
    [/택배|운송|화물|물류/, "운송·택배"], [/수수료|세무사|회계|법무/, "수수료"], [/세금|공과|협회/, "세금·공과금"], [/교육/, "교육"], [/광고|인쇄|현수막/, "광고·인쇄"], [/공구/, "공구·장비"], [/정비|타이어|검사/, "차량 유지"], [/문구|사무용품|소모품/, "소모품"]];
  return rules.find(([re]) => re.test(s))?.[1] ?? null;
}

/* ── 매출: 원장 vs 계산서 ─────────────────────────────────────── */

export type CompareRow = {
  customer_id: string | null; customer: string | null; biz_no: string | null; address: string | null; email: string | null; tax_type: string;
  ledger_supply: number; ledger_vat: number; ledger_total: number; invoice_n: number; invoice_supply: number; invoice_vat: number; invoice_total: number;
  /** 현장 손님 계정: 누구인지 몰라 세금계산서를 끊을 수 없다 (0145) */
  walkin?: boolean;
};
export type CompareState = "ok" | "rounding" | "walkin" | "vat" | "missing" | "over";
/** diff = 원장 − 계산서 (합계), diffSupply·diffVat 는 공급가액·세액 */
export type CompareLine = CompareRow & { type: TaxType; diff: number; diffSupply: number; diffVat: number; state: CompareState };
export type CompareCustomer = { id: string | null; name: string; bizNo: string | null; lines: CompareLine[]; diff: number; state: CompareState };

/** 공급가·부가세를 나누며 생기는 몇 원 차이는 끝수로 본다 */
export const ROUNDING = 10;
/** 합계만 맞고 공급가액·세액이 다르면 「세액 불일치」 */
const stateOf = (diff: number, supply: number, vat: number): CompareState => {
  if (!diff && !supply && !vat) return "ok";
  if (Math.abs(diff) > ROUNDING) return diff > 0 ? "missing" : "over";
  return Math.max(Math.abs(supply), Math.abs(vat)) > ROUNDING ? "vat" : "rounding";
};
export const COMPARE_LABEL: Record<CompareState, string> = { ok: "맞음", rounding: "끝수 차이", walkin: "현장 손님", vat: "세액 불일치", missing: "발급 부족", over: "초과 발급" };
/** 직원이 확인해야 하는 차이 */
export const needsCheck = (s: CompareState) => s === "missing" || s === "over" || s === "vat";

export function compareSales(raw: CompareRow[] | null | undefined): CompareCustomer[] {
  const m = new Map<string, CompareCustomer>();
  for (const r0 of raw ?? []) {
    const r = { ...r0 };
    for (const k of ["ledger_supply", "ledger_vat", "ledger_total", "invoice_n", "invoice_supply", "invoice_vat", "invoice_total"] as const) r[k] = Number(r[k]) || 0;
    const diff = r.ledger_total - r.invoice_total, diffSupply = r.ledger_supply - r.invoice_supply, diffVat = r.ledger_vat - r.invoice_vat, k = r.customer_id ?? "";
    const c = m.get(k) ?? { id: r.customer_id, name: r.customer ?? "고객 미확인 계산서·매출", bizNo: r.biz_no, lines: [], diff: 0, state: "ok" as CompareState };
    c.lines.push({ ...r, type: asTaxType(r.tax_type), diff, diffSupply, diffVat, state: r.walkin ? "walkin" : stateOf(diff, diffSupply, diffVat) });
    c.diff += diff;
    m.set(k, c);
  }
  // 과세는 부족, 영세는 초과라 합계만 맞는 고객을 「맞음」이라고 하지 않게 줄 상태로 정한다
  const rank: CompareState[] = ["missing", "over", "vat", "walkin", "rounding", "ok"];
  for (const c of m.values()) {
    c.lines.sort((a, b) => TAX_TYPES.indexOf(a.type) - TAX_TYPES.indexOf(b.type));
    c.state = rank.find((s) => c.lines.some((l) => l.state === s)) ?? "ok";
  }
  const weight = (c: CompareCustomer) => c.lines.reduce((s, l) => s + Math.max(Math.abs(l.diff), Math.abs(l.diffVat)), 0);
  return [...m.values()].sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name, "ko"));
}

type CompareSum = { ledger: number; invoice: number; diff: number; diffVat: number };
export function compareTotals(cs: CompareCustomer[]) {
  const t = Object.fromEntries(TAX_TYPES.map((k) => [k, { ledger: 0, invoice: 0, diff: 0, diffVat: 0 }])) as Record<TaxType, CompareSum>;
  for (const c of cs) for (const l of c.lines) { const a = t[l.type]; a.ledger += l.ledger_total; a.invoice += l.invoice_total; a.diff += l.diff; a.diffVat += l.diffVat; }
  return t;
}

export type IssueReview = { name: string; taxType: TaxType; reason: string };
/**
 * 발급이 부족한 금액 → 일괄발급 초안. 원장과 계산서의 공급가액·세액 차이를 그대로 쓰고 합계에서 다시 나누지 않는다.
 * 그 차이가 정상 계산서 한 장의 모양이 아니거나, 같은 고객의 다른 과세 구분에 초과 발급이 있으면(과세 구분이 바뀐 것일 수 있음) 초안에서 빼고 검토로 넘긴다.
 * 면세는 계산서 양식이 달라 빼고 몇 건인지만 알려 준다.
 */
export function issueDrafts(cs: CompareCustomer[]): { drafts: IssueDraft[]; exempt: number; review: IssueReview[] } {
  const drafts: IssueDraft[] = [], review: IssueReview[] = [];
  let exempt = 0;
  for (const c of cs) for (const l of c.lines) {
    if (!c.id || l.state !== "missing") continue;
    if (l.type === "면세") { exempt++; continue; }
    const supply = l.diffSupply, vat = l.diffVat;
    const fits = supply > 0 && vat >= 0 && supply + vat === l.diff && (l.type === "영세" ? vat === 0 : Math.abs(vat - supply / 10) <= ROUNDING);
    const reason = !fits ? "공급가액과 세액 차이가 맞지 않아요" : c.lines.some((x) => x.state === "over") ? "다른 과세 구분에 초과 발급이 있어요" : null;
    if (reason) review.push({ name: c.name, taxType: l.type, reason });
    else drafts.push({ customerId: c.id, name: c.name, bizNo: bizDigits(l.biz_no), address: l.address, email: l.email, taxType: l.type, supply, vat });
  }
  return { drafts, exempt, review };
}

/* ── 이미 적어 둔 지출 ────────────────────────────────────────── */

export type ExpenseCand = { id: string; vendor: string | null; business_number: string | null; amount: number; allocated: number };
/** 아직 계산서와 연결하지 않은 지출 금액 */
export const expenseLeft = (e: Pick<ExpenseCand, "amount" | "allocated">) => e.amount - e.allocated;
/** 계산서와 지출의 거래처가 다르면 이유 (서버 link_tax_invoice_to_expense 와 같은 규칙: 번호가 둘 다 있으면 번호로, 아니면 정리한 상호로) */
export function expenseMismatch(inv: Pick<TaxInvoice, "counterparty_biz_no" | "counterparty_id_type" | "counterparty_name">, e: Pick<ExpenseCand, "vendor" | "business_number">): string | null {
  const a = inv.counterparty_id_type === "biz_no" ? bizDigits(inv.counterparty_biz_no) : null, b = bizDigits(e.business_number);
  if (a && b) return a === b ? null : "사업자번호가 달라요";
  if (!normalizeParty(e.vendor)) return "지출에 거래처가 없어요";
  return normalizeParty(inv.counterparty_name) === normalizeParty(e.vendor) ? null : "거래처 이름이 달라요";
}
