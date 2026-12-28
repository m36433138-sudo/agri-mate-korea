import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const { rpc, state } = vi.hoisted(() => ({ rpc: vi.fn(), state: { fail: null as null | { message: string; hint: string }, owe: 320_000 } }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit", "maybeSingle"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "finance_records" ? [{ amount: state.owe, paid_amount: 0, is_paid: false, merged_into: null }] : table === "customers" ? { bill_to: null } : [], error: null }).then(ok);
    return b;
  };
  return { supabase: { from, rpc } };
});
import { AdvanceDialog } from "./AdvanceDialog";
import type { Advance } from "./advanceData";

const ADV: Advance = { id: "v1", customer_id: "c1", customer: "고객가", received_on: "2026-12-01", amount: 1_000_000, left: 1_000_000, method: "현금", purpose: "이앙기 계약금", machine_id: null, machine: null, note: null, bank: false, by: null, moves: [] };
const open = (mode: "add" | "use" | "refund") => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
  <AdvanceDialog mode={mode} customer={{ id: "c1", name: "고객가" }} advances={mode === "add" ? undefined : [ADV]} onClose={() => {}} /></MemoryRouter></QueryClientProvider>);
const called = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  state.fail = null; state.owe = 320_000; rpc.mockReset();
  rpc.mockImplementation(async (name: string) => (name === "customer_advance_list" ? { data: [ADV], error: null } : state.fail ? { data: null, error: state.fail } : { data: { used: 320_000, left: 680_000, remaining: 0 }, error: null }));
});

describe("맡아 둔 계약금", () => {
  it("쓰기: 미수금만큼 채워 두고, 화면에서 본 남은 돈을 같이 보낸다", async () => {
    open("use");
    const dlg = within(await screen.findByRole("dialog"));
    await waitFor(() => expect(dlg.getByDisplayValue("320,000")).toBeInTheDocument());
    fireEvent.click(dlg.getByRole("button", { name: "미수금 갚기" }));
    await waitFor(() => expect(called("use_customer_advance")[0]).toMatchObject({ p: { amount: 320_000, expect_left: 1_000_000 } }));
  });

  it("받기: 같은 돈을 이미 적었다고 하면 「다른 돈이에요」에 표시해야 다시 보낸다", async () => {
    state.fail = { message: "같은 금액을 이미 적어 뒀어요", hint: "bank_duplicate" };
    open("add");
    const dlg = within(await screen.findByRole("dialog"));
    const save = dlg.getByRole("button", { name: "맡아 두기" });
    fireEvent.click(save);
    expect(called("add_customer_advance")).toHaveLength(0);
    fireEvent.change(dlg.getAllByRole("textbox")[0], { target: { value: "500000" } });
    fireEvent.click(dlg.getByRole("button", { name: "이앙기 계약금" }));
    fireEvent.click(dlg.getByRole("button", { name: "현금" }));
    fireEvent.click(save);
    expect(await dlg.findByText(/같은 금액을 이미 적어 뒀어요/)).toBeInTheDocument();
    state.fail = null;
    fireEvent.click(dlg.getByRole("checkbox"));
    fireEvent.click(dlg.getByRole("button", { name: "맡아 두기" }));
    await waitFor(() => expect(called("add_customer_advance")[1]).toMatchObject({ p: { customer_id: "c1", amount: 500_000, method: "현금", force: true } }));
  });
});
