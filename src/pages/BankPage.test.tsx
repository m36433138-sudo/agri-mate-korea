import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const acc = (o: Record<string, unknown>) => ({
  id: "a1", company_id: "A", company_name: "사업장A", entity_type: "corp", branch: "장흥", nickname: "본점 통장", bank_code: "0011", bank_name: "NH농협은행", account_number_masked: "301-****-0000-00",
  is_active: true, sort_order: 0, opening_balance: 0, opening_date: "2026-12-01", balance: 1000000, book_balance: 1000000, bank_balance: 1000000, bank_balance_at: null, diff: 0, gap_count: 0, first_gap_on: null,
  day_in: 0, day_out: 0, pending_in_count: 0, pending_in_amount: 0, pending_out_count: 1, pending_out_amount: 110000, last_tx_at: null, last_synced_at: null, ...o,
});
const OUT = {
  id: "t1", bank_account_id: "a1", direction: "out", amount: 110000, occurred_at: "2026-12-10T02:00:00Z", tx_date: "2026-12-10", time_known: true, balance_after: 1000000, counterparty: "업체A", description: null, memo: null,
  source: "sms", match_status: "pending", match_type: null, pair_tx_id: null, to_account_id: null, inter_company: false, cross_company: false, card_id: null, note: null, decided_by_name: null, decided_at: null,
};
const { rpc, state } = vi.hoisted(() => ({ rpc: vi.fn(), state: { manage: true, fail: null as null | { message: string; hint: string } } }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "in", "gte", "lte", "order", "range", "limit", "maybeSingle"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "bank_transactions" ? [OUT] : table === "ledger_settings" ? null : [], error: null }).then(ok);
    return b;
  };
  return { supabase: { from: builder, rpc } };
});
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: state.manage, hasPermission: (k: string) => k === "view_bank" || state.manage }) }));

import BankPage from "./BankPage";

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><BankPage /></MemoryRouter></QueryClientProvider>,
);
const called = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  state.manage = true; state.fail = null; rpc.mockReset();
  rpc.mockImplementation(async (name: string) => {
    if (name === "bank_account_balances") return { data: [acc({}), acc({ id: "b1", company_id: "B", company_name: "사업장B", nickname: "지점 통장", balance: 2000000, pending_out_count: 0 })], error: null };
    if (name === "bank_outflow_options") return { data: { vendors: [{ id: "v1", name: "(주)업체A", balance: 110000, holders: [] }], cards: [], aliases: [], rules: [] }, error: null };
    if (name === "bank_outflow_candidates") return { data: { t1: { payments: [], expenses: [], transfers: [] } }, error: null };
    if (name === "bank_party_companies") return { data: [{ party_id: "v1", company_ids: ["B"] }], error: null };
    if (name.startsWith("approve_") && state.fail) return { data: null, error: state.fail };
    return { data: null, error: null };
  });
});

describe("통장·자금", () => {
  it("처음에는 전체 통합 잔액, 사업장을 고르면 그 통장만", async () => {
    open();
    expect(await screen.findByTestId("bank-total")).toHaveTextContent("3,000,000원");
    fireEvent.click(screen.getByRole("button", { name: "사업장B" }));
    expect(screen.getByTestId("bank-total")).toHaveTextContent("2,000,000원");
    expect(screen.queryByText("본점 통장")).not.toBeInTheDocument();
  });

  it("추천은 채우기만 하고, 정리하기를 눌러야 거래처 출금으로 보낸다", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(await dlg.findByRole("button", { name: /\(주\)업체A 대금/ }));
    expect(await dlg.findByText("타 사업자 교차")).toBeInTheDocument();
    expect(called("approve_bank_outflow_vendor")).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: /정리하기/ }));
    await waitFor(() => expect(called("approve_bank_outflow_vendor")).toEqual([{ p: { tx_id: "t1", note: null, force: false, allocations: [{ vendor_id: "v1", amount: 110000 }] } }]));
  });

  it("이미 적은 기록이 있다고 하면 「다른 거래예요」에 표시해야 다시 보낸다", async () => {
    state.fail = { message: "이미 적어 둔 출금이 있어요", hint: "bank_duplicate" };
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(await dlg.findByRole("button", { name: /\(주\)업체A 대금/ }));
    fireEvent.click(dlg.getByRole("button", { name: /정리하기/ }));
    expect(await dlg.findByText("이미 적어 둔 출금이 있어요")).toBeInTheDocument();
    fireEvent.click(dlg.getByRole("button", { name: /정리하기/ }));
    expect(called("approve_bank_outflow_vendor")).toHaveLength(1);
    state.fail = null;
    fireEvent.click(dlg.getByRole("checkbox"));
    fireEvent.click(dlg.getByRole("button", { name: /정리하기/ }));
    await waitFor(() => expect(called("approve_bank_outflow_vendor")[1]).toMatchObject({ p: { force: true } }));
  });

  it("조회만 하는 직원에게는 올리기·설정·정리가 없다", async () => {
    state.manage = false;
    open();
    expect(await screen.findByRole("button", { name: /업체A.*110,000원/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /엑셀 올리기/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /통장 설정/ })).not.toBeInTheDocument();
  });
});
