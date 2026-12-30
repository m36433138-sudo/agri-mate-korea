import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { FinanceRecord } from "@/types/workspace";

const DEP = {
  id: "d1", source: "excel", bank: "농협", depositor_name: "마바군", amount: 3_000_000, deposited_at: "2026-12-14T00:07:00Z", raw_text: "보조금", status: "pending", customer_id: null, allocations: [], others: [], unallocated_amount: 0,
  note: null, bank_account_id: "a1", bank_transaction_id: "t1", decided_at: null, created_at: "2026-12-14T00:07:00Z",
};
const { rpc, state } = vi.hoisted(() => ({ rpc: vi.fn(), state: { deposits: [] as Record<string, unknown>[], cand: {} as Record<string, unknown>, switchDate: "2026-12-01" } }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "or", "in", "gte", "lte", "not", "order", "range", "limit", "maybeSingle"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "bank_deposits" ? state.deposits : table === "ledger_settings" ? { switch_date: state.switchDate, closed_through: null } : [], error: null }).then(ok);
    return b;
  };
  return { supabase: { from, rpc } };
});
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: false, hasPermission: () => true }) }));

import { DepositInbox } from "./DepositInbox";

const owing = (id: string, name: string, amount: number) => ({ id: `f-${id}`, customer_id: id, record_type: "receivable", source_type: "ledger", amount, paid_amount: 0, is_paid: false, customers: { name }, created_at: "2026-12-01", finance_payments: [] }) as unknown as FinanceRecord;
const open = (finance: FinanceRecord[] = []) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DepositInbox finance={finance} canManage isAdmin={false} /></MemoryRouter></QueryClientProvider>);
const called = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  state.deposits = [DEP]; state.cand = {}; rpc.mockReset();
  rpc.mockImplementation(async (name: string) => {
    if (name === "bank_deposit_options") return { data: { can: { bank: true, loan: true }, loans: [], vendors: [], habits: [] }, error: null };
    if (name === "bank_deposit_candidates") return { data: state.cand, error: null };
    if (name === "bank_deposit_payments_of") return { data: [], error: null };
    return { data: null, error: null };
  });
});

describe("입금 확인", () => {
  it("적요로 아는 돈은 한 번에 정리한다", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "이대로 정리: 보조금" }));
    await waitFor(() => expect(called("settle_bank_deposit")[0]).toMatchObject({ p: { deposit_id: "d1", rows: [{ kind: "subsidy", amount: 3_000_000 }] } }));
  });

  it("이미 적은 입금이면 새 입금 대신 그 기록과 잇는다", async () => {
    state.cand = { d1: { payments: [{ ids: ["p1"], customer_id: "c1", customer: "고객가", date: "2026-12-14", amount: 3_000_000, method: "계좌이체", account: null }], advances: [] } };
    open();
    fireEvent.click(await screen.findByRole("button", { name: /이미 적은 입금이에요/ }));
    await waitFor(() => expect(called("settle_bank_deposit")[0]).toMatchObject({ p: { rows: [{ kind: "customer", payment_ids: ["p1"] }] } }));
    expect(called("approve_bank_deposit")).toHaveLength(0);
  });

  it("미수금보다 더 들어온 돈은 남는 돈까지 나눠 넣는다", async () => {
    state.deposits = [{ ...DEP, depositor_name: "고객바", raw_text: "인터넷", amount: 1_500_000 }];
    open([owing("c2", "고객바", 1_200_000)]);
    fireEvent.click(await screen.findByRole("button", { name: /고객바 나눠서 넣기/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "정리하기" }));
    await waitFor(() => expect(called("settle_bank_deposit")[0]).toMatchObject({ p: { rows: [{ kind: "customer", finance_id: "f-c2", amount: 1_200_000 }, { kind: "advance", customer_id: "c2", amount: 300_000, purpose: "더 보낸 돈" }] } }));
  });

  it("받고도 남는 미수는 할인을 골라 입금과 같이 승인한다", async () => {
    state.deposits = [{ ...DEP, depositor_name: "고객바", raw_text: "인터넷", amount: 12_000_000 }];
    open([owing("c2", "고객바", 12_231_600)]);
    const box = within(await screen.findByRole("group", { name: "남는 미수" }));
    expect(box.getByRole("button", { name: /끝전 할인 1,600/ })).toBeTruthy();
    fireEvent.click(box.getByRole("button", { name: /전부 할인 231,600/ }));
    fireEvent.click(screen.getByRole("button", { name: /고객바 입금 승인 · 할인/ }));
    await waitFor(() => expect(called("approve_bank_deposit")[0]).toEqual({ _deposit_id: "d1", _allocations: [{ finance_id: "f-c2", amount: 12_000_000, discount: 231_600 }] }));
  });

  it("장부에 안 넣는 돈은 이유를 적어야 넘어간다", async () => {
    state.deposits = [{ ...DEP, depositor_name: "모르는이", raw_text: "인터넷" }];
    open();
    fireEvent.click(await screen.findByRole("button", { name: /미수금 아님/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "장부에 안 넣음" }));
    fireEvent.click(dlg.getByRole("button", { name: "정리하기" }));
    expect(called("ignore_bank_deposit")).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: "잘못 들어와서 돌려준 돈" }));
    fireEvent.click(dlg.getByRole("button", { name: "정리하기" }));
    await waitFor(() => expect(called("ignore_bank_deposit")[0]).toEqual({ p_deposit: "d1", p_note: "잘못 들어와서 돌려준 돈" }));
  });
});
