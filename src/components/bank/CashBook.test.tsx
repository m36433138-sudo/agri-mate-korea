import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { rpc, invoke, writes, state } = vi.hoisted(() => ({
  rpc: vi.fn(), invoke: vi.fn(), writes: [] as [string, string, unknown][],
  state: { entries: [] as Record<string, unknown>[], closed: null as null | Record<string, unknown>, summary: [] as Record<string, unknown>[] },
}));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    let wrote = false;
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "gte", "lte", "order", "range", "maybeSingle"]) b[m] = () => b;
    for (const m of ["insert", "update", "delete"]) b[m] = (v: unknown) => { wrote = true; writes.push([table, m, v]); return b; };
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: wrote ? [{ id: "x" }] : table === "cash_book_entries" ? state.entries : table === "ledger_settings" ? state.closed : [], error: null }).then(ok);
    return b;
  };
  return { supabase: { from: builder, rpc, functions: { invoke } } };
});

import { CashBook } from "./CashBook";
import { kstToday } from "@/components/purchases/purchaseData";

const today = kstToday();
const sum = (branch: string, o = {}) => ({ branch, opening_balance: 10000, opening_date: "2020-01-01", imported_at: null, imported_tab: null, imported_count: 0, balance: 12000, before_balance: 10000, period_in: 3000, period_out: 1000, ...o });
const entry = (o = {}) => ({ id: "e1", branch: "장흥", entry_date: today, seq_no: 1, direction: "in", amount: 3000, category: null, description: "부품 대금", counterparty: "고객가", memo: null, sheet_balance: null, source: "app", created_by_name: "직원A", created_at: "2026-12-01T00:00:00Z", source_key: null, ...o });
const open = (o = {}) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CashBook canManage isAdmin {...o} /></QueryClientProvider>);

beforeEach(() => {
  writes.length = 0; rpc.mockReset(); invoke.mockReset(); state.closed = null;
  state.entries = [entry(), entry({ id: "e2", seq_no: 2, direction: "out", amount: 1000, description: "점심", counterparty: "업체A" }), entry({ id: "e3", branch: "강진", amount: 500, description: "판매" })];
  state.summary = [sum("장흥"), sum("강진", { balance: 1234567890, before_balance: 0, period_in: 500, period_out: 0 })];
  rpc.mockImplementation(async (name: string) => ({ data: name === "cash_book_summary" ? state.summary : { total: 2, inserted: 2, skipped: 0, balance: 100 }, error: null }));
});

describe("현금 출납부 화면", () => {
  it("전체 잔액을 줄이지 않고 보여 주고, 지점을 고르면 그 지점만", async () => {
    open();
    const total = await screen.findByTestId("cash-total");
    expect(total).toHaveTextContent("1,234,579,890원");
    expect(total.className).not.toContain("truncate");
    fireEvent.click(screen.getByRole("button", { name: "장흥" }));
    expect(screen.getByTestId("cash-total")).toHaveTextContent("12,000원");
    expect([screen.getByTestId("cash-in").textContent, screen.getByTestId("cash-out").textContent]).toEqual(["3,000원", "1,000원"]);
    expect(await screen.findByRole("button", { name: /점심.*1,000원.*잔액 12,000원/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /판매/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/적요/), { target: { value: "고객가" } });
    expect(screen.queryByRole("button", { name: /점심/ })).not.toBeInTheDocument();
  });

  it("현금 적기: 빠진 것이 있으면 저장하지 않고, 다 적으면 저장한다", async () => {
    open();
    await screen.findByTestId("cash-total");
    fireEvent.click(screen.getByRole("button", { name: "현금 적기" }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: /저장/ }));
    expect(writes).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: "강진" }));
    fireEvent.change(dlg.getByLabelText("금액"), { target: { value: "15000" } });
    fireEvent.change(dlg.getByLabelText("적요"), { target: { value: "문구" } });
    fireEvent.click(dlg.getByRole("button", { name: /저장/ }));
    await waitFor(() => expect(writes).toEqual([["cash_book_entries", "insert", { branch: "강진", entry_date: today, direction: "out", amount: 15000, category: null, description: "문구", counterparty: null, memo: null }]]));
  });

  it("마감한 날짜의 거래는 금액을 못 고치고 지울 수 없다", async () => {
    state.closed = { switch_date: "2020-01-01", closed_through: today, closed_at: null, closed_by: null };
    open();
    fireEvent.click(await screen.findByRole("button", { name: /점심/ }));
    const dlg = within(await screen.findByRole("dialog"));
    expect(await dlg.findByText(/월마감한 기간이라/)).toBeInTheDocument();
    expect(dlg.getByLabelText("금액")).toBeDisabled();
    expect(dlg.queryByRole("button", { name: /지우기/ })).not.toBeInTheDocument();
    fireEvent.change(dlg.getByLabelText("비고 (선택)"), { target: { value: "영수증 있음" } });
    fireEvent.click(dlg.getByRole("button", { name: /저장/ }));
    await waitFor(() => expect(writes).toEqual([["cash_book_entries", "update", { description: "점심", counterparty: "업체A", memo: "영수증 있음" }]]));
  });

  it("시트 가져오기: 미리보기를 보고 읽지 못한 줄을 확인해야 넣는다", async () => {
    state.entries = [];
    state.summary = [sum("장흥", { opening_date: null, opening_balance: 0 }), sum("강진")];
    invoke.mockResolvedValue({ data: { values: [["날짜", "적요", "입금", "출금", "잔액"], ["2026-12-01", "전기이월", "", "", "10,000"], ["2026-12-01", "판매", "1,000", "", "11,000"], ["2026-12-02", "점심", "", "500", "9,000"], ["2026-13-01", "?", "1", "", ""]] }, error: null });
    open();
    await screen.findByTestId("cash-total");
    fireEvent.click(screen.getByRole("button", { name: /구글시트에서 가져오기/ }));
    const dlg = within(await screen.findByRole("dialog"));
    expect(dlg.getByLabelText("구글 시트 탭 이름")).toHaveValue("현금출납부(장흥)");
    fireEvent.click(dlg.getByRole("button", { name: /시트 읽기/ }));
    expect(await dlg.findByText(/새로 2 · 이미 있음 0/)).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("google-sheets", { body: { tab: "현금출납부(장흥)" } });
    expect(dlg.getByText("1건")).toBeInTheDocument();
    expect(dlg.getByText(/읽지 못한 줄이 1개/)).toBeInTheDocument();
    fireEvent.click(dlg.getByRole("button", { name: /^가져오기/ }));
    expect(rpc.mock.calls.some((c) => c[0] === "import_cash_book_entries")).toBe(false);
    fireEvent.click(dlg.getByRole("checkbox"));
    fireEvent.click(dlg.getByRole("button", { name: /^가져오기/ }));
    await waitFor(() => expect(rpc.mock.calls.filter((c) => c[0] === "import_cash_book_entries").map((c) => c[1])).toMatchObject([
      { p_branch: "장흥", p_tab: "현금출납부(장흥)", p_opening_balance: 10000, p_opening_date: "2026-12-01", p_rows: [{ amount: 1000, direction: "in", source: "sheet_import" }, { amount: 500, direction: "out" }] },
    ]));
  });

  it("이미 가져온 지점은 배지를 보여 주고 다시 확인을 받는다", async () => {
    state.entries = [];
    state.summary = [sum("장흥", { imported_at: "2026-12-20T16:00:00Z", imported_tab: "현금출납부(장흥)", imported_count: 3 }), sum("강진")];
    invoke.mockResolvedValue({ data: { values: [["날짜", "적요", "입금", "출금"], ["2026-12-01", "판매", "1,000", ""]] }, error: null });
    open();
    await screen.findByText("장흥 · 2026-12-21 가져옴");
    fireEvent.click(screen.getByRole("button", { name: /구글시트에서 가져오기/ }));
    const dlg = within(await screen.findByRole("dialog"));
    expect(dlg.getByText("2026-12-21 가져옴")).toBeInTheDocument();
    fireEvent.click(dlg.getByRole("button", { name: /시트 읽기/ }));
    await dlg.findByText(/새로 1 · 이미 있음 0/);
    fireEvent.click(dlg.getByRole("button", { name: /^가져오기/ }));
    expect(rpc.mock.calls.some((c) => c[0] === "import_cash_book_entries")).toBe(false);
  });

  it("조회만 하는 직원은 보기만 한다", async () => {
    open({ canManage: false, isAdmin: false });
    fireEvent.click(await screen.findByRole("button", { name: /점심/ }));
    expect(within(await screen.findByRole("dialog")).queryByRole("button", { name: /저장|지우기/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /현금 적기|가져오기|기초 잔액/, hidden: true })).not.toBeInTheDocument();
  });
});
