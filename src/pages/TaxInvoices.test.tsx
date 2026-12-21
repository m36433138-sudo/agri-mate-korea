import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const { rpc, state, tables } = vi.hoisted(() => ({
  rpc: vi.fn(), tables: {} as Record<string, unknown[]>,
  state: { manage: true, fail: null as null | { message: string; hint: string } },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "or", "in", "is", "not", "ilike", "gte", "lte", "order", "range", "limit", "maybeSingle"]) b[m] = () => b;
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "ledger_settings" ? { switch_date: "2026-12-01", closed_through: null } : tables[table] ?? [], error: null }).then(ok);
      return b;
    },
  },
}));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: state.manage, hasPermission: (k: string) => k === "view_accounting" || state.manage }) }));

import AccountingPage from "./AccountingPage";

const inv = (o: Record<string, unknown>) => ({
  id: "i1", company_id: "A", doc_kind: "세금계산서", direction: "purchase", tax_type: "과세", nts_confirm_num: "1", write_date: "2026-12-10", purpose_type: "청구", counterparty_id_type: "biz_no", counterparty_biz_no: "0000000031",
  counterparty_name: "업체A", customer_id: null, vendor_id: null, supply_amount: 100000, vat_amount: 10000, total_amount: 110000, is_modified: false, reconcile_status: "unmatched", ignore_reason: null, raw_summary: {}, tax_invoice_links: [], tax_invoice_items: [], ...o,
});
const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/accounting?tab=invoice"]}><AccountingPage /></MemoryRouter></QueryClientProvider>);
const called = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  state.manage = true; state.fail = null;
  tables.companies = [{ id: "A", company_name: "사업장A", business_number: "000-00-00001", ceo_name: "대표가", address: "주소" }, { id: "B", company_name: "사업장B", business_number: "000-00-00002" }];
  tables.tax_invoices = [inv({}), inv({ id: "i2", company_id: "B", counterparty_name: "업체B", counterparty_biz_no: "0000000032", total_amount: 220000, supply_amount: 200000, vat_amount: 20000 })];
  tables.purchases = [{ id: "p1", purchase_date: "2026-12-09", vendor_id: null, vendor_name: "업체A", business_number: "0000000031", total_amount: 110000, tax_invoice: false, is_return: false, photo_paths: [], purchase_items: [] }];
  tables.expenses = [];
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) => {
    if (name === "tax_sales_compare") return { data: [{ customer_id: "c1", customer: "고객가", biz_no: null, tax_type: "과세", ledger_total: 110000, invoice_total: 0, invoice_n: 0 }], error: null };
    return state.fail ? { data: null, error: state.fail } : { data: null, error: null };
  });
});

describe("세무·마감 → 세금계산서", () => {
  it("처음에는 전체 통합, 사업장을 고르면 그 계산서만", async () => {
    open();
    expect(await screen.findByRole("button", { name: /업체A.*110,000원/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /업체B/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "사업장B" }));
    expect(screen.queryByRole("button", { name: /업체A/ })).not.toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("추천은 고르기만 하고, 번호가 다르다고 하면 확인해야 다시 보낸다", async () => {
    state.fail = { message: "사업자번호가 달라요", hint: "tax_party_mismatch" };
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(await dlg.findByRole("button", { name: /거래처와 금액이 같고/ }));
    expect(called("link_tax_invoice_to_purchases")).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: "매입 1건과 연결" }));
    expect(await dlg.findByText("사업자번호가 달라요")).toBeInTheDocument();
    expect(dlg.getByRole("button", { name: "매입 1건과 연결" })).toBeDisabled();
    state.fail = null;
    fireEvent.click(dlg.getByRole("checkbox", { name: /같은 거래가 맞아요/ }));
    fireEvent.click(dlg.getByRole("button", { name: "매입 1건과 연결" }));
    await waitFor(() => expect(called("link_tax_invoice_to_purchases")[1]).toEqual({ p_invoice: "i1", p_purchases: ["p1"], p_force: true }));
  });

  it("지출로 등록은 분류를 고르고 눌러야 한다", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체B/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "지출로 등록" }));
    expect(dlg.getByRole("button", { name: "분류를 골라 주세요" })).toBeDisabled();
    fireEvent.click(dlg.getByRole("button", { name: "통신비" }));
    fireEvent.click(dlg.getAllByRole("button", { name: "지출로 등록" })[1]);
    await waitFor(() => expect(called("create_expense_from_tax_invoice")[0]).toMatchObject({ p: { invoice_id: "i2", category: "통신비", force: false } }));
  });

  it("매출은 원장과 비교하고, 번호 없는 고객은 빈칸이라고 알려 준다", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "매출 (끊은 것)" }));
    expect(await screen.findByText("고객가")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /일괄발급 엑셀 받기/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "모두 고르기" }));
    expect(dlg.getByText(/CSGM은 주민등록번호를 엑셀에 넣지 않아요/)).toBeInTheDocument();
    expect(dlg.getByText(/올린 홈택스 매출 계산서가 하나도 없어요/)).toBeInTheDocument();
  });

  it("조회만 하는 직원에게는 올리기·연결이 없다", async () => {
    state.manage = false;
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    expect(within(await screen.findByRole("dialog")).queryByRole("button", { name: "매입과 연결" })).not.toBeInTheDocument();
    expect(screen.queryByText("홈택스 엑셀 올리기")).not.toBeInTheDocument();
  });
});
