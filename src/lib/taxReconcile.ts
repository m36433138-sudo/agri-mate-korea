/**
 * 세금계산서 대사 (migration 0111): 매입은 매입관리 전표 추천, 매출은 거래 원장과 비교.
 * 여기서는 추천만 하고, 잇기·지출 등록은 직원이 눌러야 RPC 가 한다.
 */
import { normalizeParty } from "./bankReconcile";
import { bizDigits, type Direction, type IssueDraft } from "./hometaxExcel";
import { asTaxType, taxSplit, TAX_TYPES, type TaxType } from "./taxType";

export type ReconcileStatus = "unmatched" | "partial" | "matched" | "ignored";
export type TaxLink = { id: string; target_type: string; target_id: string; allocated_amount: number; created_expense: boolean };
export type TaxInvoice = {
  id: string; company_id: string; doc_kind: string; direction: Direction; tax_type: TaxType; nts_confirm_num: string | null;
  write_date: string; issue_date: string | null; nts_send_date: string | null; purpose_type: string | null;
  counterparty_id_type: string; counterparty_biz_no: string | null; counterparty_name: string; counterparty_ceo: string | null; counterparty_email: string | null;
  customer_id: string | null; vendor_id: string | null; supply_amount: number; vat_amount: number; total_amount: number;
  is_modified: boolean; reconcile_status: ReconcileStatus; ignore_reason: string | null; raw_summary: Record<string, string> | null;
  tax_invoice_links: TaxLink[]; tax_invoice_items: { line_no: number; name: string | null; supply_amount: number | null }[];
};

export const STATUS_LABEL: Record<Direction, Record<ReconcileStatus, string>> = {
  purchase: { unmatched: "대사 전", partial: "일부 연결", matched: "대사 완료", ignored: "제외" },
  sales: { unmatched: "고객 모름", partial: "일부", matched: "고객 확인", ignored: "제외" },
};
export const isOpen = (r: Pick<TaxInvoice, "reconcile_status">) => r.reconcile_status === "unmatched" || r.reconcile_status === "partial";
/** 아직 잇지 않은 금액 (음수 계산서는 음수) */
export const leftOf = (r: Pick<TaxInvoice, "total_amount" | "tax_invoice_links">) => r.total_amount - r.tax_invoice_links.reduce((s, l) => s + l.allocated_amount, 0);

export type InvoiceSum = { n: number; supply: number; vat: number; total: number };
export function summarizeInvoices(rows: TaxInvoice[]) {
  const zero = (): InvoiceSum => ({ n: 0, supply: 0, vat: 0, total: 0 });
  const byType = Object.fromEntries(TAX_TYPES.map((t) => [t, zero()])) as Record<TaxType, InvoiceSum>;
  const all = zero(), open = { n: 0, total: 0 };
  for (const r of rows) {
    if (r.reconcile_status === "ignored") continue;
    for (const a of [byType[asTaxType(r.tax_type)], all]) { a.n++; a.supply += r.supply_amount; a.vat += r.vat_amount; a.total += r.total_amount; }
    if (isOpen(r)) { open.n++; open.total += r.direction === "purchase" ? leftOf(r) : r.total_amount; }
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
  if (!out.length) for (const p of mine) { const d = days(p.purchase_date, inv.write_date); if (d <= 7) add([p], 30 - d / 10, Math.abs(left(p)) > Math.abs(need) ? "매입의 일부만 끊은 계산서일 수 있어요" : "거래처는 같지만 금액이 모자라요"); }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

/** 매입이 없는 일반 경비일 때 고를 지출 분류 (고르기만 도와준다) */
export function suggestCategory(name: string, items: string): string | null {
  const s = `${name} ${items}`;
  const rules: [RegExp, string][] = [[/전력|전기|수도|가스|도시가스/, "전기·수도·가스"], [/통신|텔레콤|인터넷|전화/, "통신비"], [/임대|임차|월세/, "임대료"], [/보험/, "보험료"], [/주유|유류|경유|휘발유|석유/, "유류비"],
    [/택배|운송|화물|물류/, "운송·택배"], [/수수료|세무|회계|법무|공과/, "세금·수수료"], [/광고|인쇄|현수막/, "광고·인쇄"], [/공구/, "공구·장비"], [/정비|타이어|검사/, "차량 유지"], [/문구|사무용품|소모품/, "소모품"]];
  return rules.find(([re]) => re.test(s))?.[1] ?? null;
}

/* ── 매출: 원장 vs 계산서 ─────────────────────────────────────── */

export type CompareRow = {
  customer_id: string | null; customer: string | null; biz_no: string | null; address: string | null; email: string | null; tax_type: string;
  ledger_supply: number; ledger_vat: number; ledger_total: number; invoice_n: number; invoice_supply: number; invoice_vat: number; invoice_total: number;
};
export type CompareState = "ok" | "rounding" | "missing" | "over";
export type CompareLine = CompareRow & { type: TaxType; diff: number; state: CompareState };
export type CompareCustomer = { id: string | null; name: string; bizNo: string | null; lines: CompareLine[]; diff: number; state: CompareState };

/** 공급가·부가세를 나누며 생기는 몇 원 차이는 끝수로 본다 */
export const ROUNDING = 10;
const stateOf = (diff: number): CompareState => (diff === 0 ? "ok" : Math.abs(diff) <= ROUNDING ? "rounding" : diff > 0 ? "missing" : "over");
export const COMPARE_LABEL: Record<CompareState, string> = { ok: "맞음", rounding: "끝수 차이", missing: "덜 끊음", over: "더 끊음" };

export function compareSales(raw: CompareRow[] | null | undefined): CompareCustomer[] {
  const m = new Map<string, CompareCustomer>();
  for (const r0 of raw ?? []) {
    const r = { ...r0 };
    for (const k of ["ledger_supply", "ledger_vat", "ledger_total", "invoice_n", "invoice_supply", "invoice_vat", "invoice_total"] as const) r[k] = Number(r[k]) || 0;
    const diff = r.ledger_total - r.invoice_total, k = r.customer_id ?? "";
    const c = m.get(k) ?? { id: r.customer_id, name: r.customer ?? "고객을 모르는 계산서·매출", bizNo: r.biz_no, lines: [], diff: 0, state: "ok" as CompareState };
    c.lines.push({ ...r, type: asTaxType(r.tax_type), diff, state: stateOf(diff) });
    c.diff += diff;
    m.set(k, c);
  }
  // 과세는 덜, 영세는 더 끊어 합계만 맞는 고객을 「맞음」이라고 하지 않게 줄 상태로 정한다
  const rank: CompareState[] = ["missing", "over", "rounding", "ok"];
  for (const c of m.values()) {
    c.lines.sort((a, b) => TAX_TYPES.indexOf(a.type) - TAX_TYPES.indexOf(b.type));
    c.state = rank.find((s) => c.lines.some((l) => l.state === s)) ?? "ok";
  }
  const weight = (c: CompareCustomer) => c.lines.reduce((s, l) => s + Math.abs(l.diff), 0);
  return [...m.values()].sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name, "ko"));
}

export function compareTotals(cs: CompareCustomer[]) {
  const t = Object.fromEntries(TAX_TYPES.map((k) => [k, { ledger: 0, invoice: 0, diff: 0 }])) as Record<TaxType, { ledger: number; invoice: number; diff: number }>;
  for (const c of cs) for (const l of c.lines) { t[l.type].ledger += l.ledger_total; t[l.type].invoice += l.invoice_total; t[l.type].diff += l.diff; }
  return t;
}

/** 덜 끊은 금액 → 일괄발급 줄. 면세는 계산서 양식이 달라 빼고 몇 명인지만 알려 준다 */
export function issueDrafts(cs: CompareCustomer[]): { drafts: IssueDraft[]; exempt: number } {
  const drafts: IssueDraft[] = [];
  let exempt = 0;
  for (const c of cs) for (const l of c.lines) {
    if (!c.id || l.state !== "missing") continue;
    if (l.type === "면세") { exempt++; continue; }
    const { supply, vat } = taxSplit(l.diff, l.type);
    drafts.push({ customerId: c.id, name: c.name, bizNo: bizDigits(l.biz_no), address: l.address, email: l.email, taxType: l.type, supply, vat });
  }
  return { drafts, exempt };
}
