import { useQuery, type QueryClient } from "@tanstack/react-query";
import { db, invalidatePurchases } from "@/components/purchases/purchaseData";
import { fetchAllRows } from "@/lib/pagination";
import type { ExistingInvoice, TaxCompany } from "@/lib/hometaxExcel";
import type { CustomerHint } from "@/lib/taxCustomers";
import { expenseLeft, type CompareRow, type ExpenseCand, type TaxInvoice } from "@/lib/taxReconcile";

/** DB가 돌려준 말과 힌트(tax_party_mismatch · tax_duplicate · accounting_closed)를 그대로 화면으로 */
export class TaxError extends Error {
  hint: string | null;
  constructor(e: { message: string; hint?: string | null }) { super(e.message); this.hint = e.hint ?? null; }
}
export async function taxRpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new TaxError(error);
  return data as T;
}

export function useTaxCompanies() {
  return useQuery({
    queryKey: ["tax-companies"], staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("companies").select("id, company_name, business_number, sub_business_no, ceo_name, address, biz_type, biz_class, tax_email, entity_type").order("sort_order");
      if (error) throw new TaxError(error);
      return (data ?? []) as TaxCompany[];
    },
  });
}

const SELECT = "id, company_id, doc_kind, direction, tax_type, nts_confirm_num, write_date, issue_date, nts_send_date, purpose_type, counterparty_id_type, counterparty_biz_no, counterparty_name, counterparty_ceo, counterparty_email, "
  + "customer_id, vendor_id, supply_amount, vat_amount, total_amount, is_modified, reconcile_status, ignore_reason, raw_summary, "
  + "customers(name), tax_invoice_links(id, target_type, target_id, allocated_amount, created_expense), tax_invoice_items(line_no, name, supply_amount)";
export function useTaxInvoices(from: string, to: string) {
  return useQuery({
    queryKey: ["tax-invoices", from, to], staleTime: 15_000,
    queryFn: async () => {
      const rows = await fetchAllRows<TaxInvoice>((a, b) => db.from("tax_invoices").select(SELECT).gte("write_date", from).lte("write_date", to)
        .order("write_date", { ascending: false }).order("id").range(a, b));
      return rows.map((r) => ({
        ...r, supply_amount: Number(r.supply_amount), vat_amount: Number(r.vat_amount), total_amount: Number(r.total_amount),
        tax_invoice_links: (r.tax_invoice_links ?? []).map((l) => ({ ...l, allocated_amount: Number(l.allocated_amount) })),
        tax_invoice_items: [...(r.tax_invoice_items ?? [])].sort((a, b) => a.line_no - b.line_no),
      }));
    },
  });
}

/** 매입마다 이미 이은 금액 (보고 있는 기간 밖의 계산서까지) */
export function usePurchaseLinks(enabled: boolean) {
  return useQuery({
    queryKey: ["tax-invoices", "purchase-links"], enabled, staleTime: 15_000,
    queryFn: async () => (await fetchAllRows<{ id: string; target_id: string; allocated_amount: number }>((a, b) => db.from("tax_invoice_links").select("id, target_id, allocated_amount").eq("target_type", "purchase").order("id").range(a, b)))
      .map((l) => ({ ...l, target_type: "purchase", created_expense: false, allocated_amount: Number(l.allocated_amount) })),
  });
}

/** 계산서와 금액이 같고 아직 연결할 금액이 남은 지출 (이미 카드·통장으로 적어 둔 것을 두 번 넣지 않게) */
export type SameExpense = ExpenseCand & { expense_date: string; category: string; description: string; receipt_group: string | null };
export function useSameExpenses(date: string, amount: number, enabled: boolean) {
  const shift = (n: number) => new Date(Date.parse(date) + n * 86400_000).toISOString().slice(0, 10);
  return useQuery({
    queryKey: ["tax-invoices", "same-expenses", date, amount], enabled,
    queryFn: async () => {
      const { data, error } = await db.from("expenses").select("id, expense_date, vendor, business_number, amount, category, description, receipt_group").eq("amount", amount)
        .gte("expense_date", shift(-31)).lte("expense_date", shift(31)).order("expense_date", { ascending: false }).limit(50);
      if (error) throw new TaxError(error);
      const rows = (data ?? []) as Omit<SameExpense, "allocated">[];
      if (!rows.length) return [];
      const links = await db.from("tax_invoice_links").select("target_id, allocated_amount").eq("target_type", "expense").in("target_id", rows.map((e) => e.id));
      if (links.error) throw new TaxError(links.error);
      const used = new Map<string, number>();
      for (const l of (links.data ?? []) as { target_id: string; allocated_amount: number }[]) used.set(l.target_id, (used.get(l.target_id) ?? 0) + Number(l.allocated_amount));
      return rows.map((e): SameExpense => ({ ...e, amount: Number(e.amount), allocated: used.get(e.id) ?? 0 })).filter((e) => expenseLeft(e) !== 0);
    },
  });
}

export function useSalesCompare(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["tax-invoices", "compare", from, to], enabled, staleTime: 15_000,
    queryFn: () => taxRpc<CompareRow[]>("tax_sales_compare", { p_from: from, p_to: to }),
  });
}

/** 고객을 아직 안 정한 매출 계산서와 추천 (0121) */
export function useCustomerHints(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ["tax-invoices", "customer-hints", from, to], enabled, staleTime: 15_000,
    queryFn: async () => ((await taxRpc<CustomerHint[]>("tax_customer_hints", { p_from: from, p_to: to })) ?? []).map((h) => ({ ...h, total: Number(h.total), invoices: h.invoices.map((i) => ({ ...i, total: Number(i.total) })) })),
  });
}

/** 엑셀 미리보기: 그 기간에 이미 있는 승인번호. 우리 사업장끼리 주고받은 계산서는 번호 하나에 매출·매입 두 줄이 있다 */
export async function fetchExistingNums(from: string, to: string) {
  const rows = await fetchAllRows<ExistingInvoice>((a, b) => db.from("tax_invoices").select("nts_confirm_num, direction, company_id")
    .not("nts_confirm_num", "is", null).gte("write_date", from).lte("write_date", to).order("id").range(a, b));
  const m = new Map<string, ExistingInvoice[]>();
  for (const r of rows) m.set(r.nts_confirm_num, [...(m.get(r.nts_confirm_num) ?? []), r]);
  return m;
}

export function invalidateTax(qc: QueryClient) {
  for (const k of ["tax-invoices", "tax-cash", "vat-summary", "accounting-export", "accounting-close-preview"]) qc.invalidateQueries({ queryKey: [k] });
  invalidatePurchases(qc);
}
