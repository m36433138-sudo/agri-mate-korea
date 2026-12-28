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
const { rpc, state } = vi.hoisted(() => ({ rpc: vi.fn(), state: { manage: true, fail: null as null | { message: string; hint: string }, noCandidates: false, txs: null as null | Record<string, unknown>[], closed: null as null | Record<string, unknown> } }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "in", "gte", "lte", "order", "range", "limit", "maybeSingle"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "bank_transactions" ? (state.txs ?? [OUT]) : table === "ledger_settings" ? state.closed : table === "companies" ? [{ id: "A", company_name: "사업장A" }, { id: "B", company_name: "사업장B" }] : [], error: null }).then(ok);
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
  state.manage = true; state.fail = null; state.noCandidates = false; state.txs = null; state.closed = null; rpc.mockReset();
  rpc.mockImplementation(async (name: string) => {
    if (name === "bank_account_balances") return { data: [acc({}), acc({ id: "b1", company_id: "B", company_name: "사업장B", nickname: "지점 통장", balance: 2000000, pending_out_count: 0 })], error: null };
    if (name === "bank_outflow_options") return { data: { vendors: [{ id: "v1", name: "(주)업체A", balance: 110000, holders: [] }], cards: [], aliases: [], rules: [] }, error: null };
    if (name === "bank_outflow_candidates" && state.noCandidates) return { data: null, error: { message: "끊김" } };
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
    expect(await dlg.findByText("다른 사업자 통장")).toBeInTheDocument();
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

  it("뚜렷한 추천은 줄에서 한 번에, 여러 건은 목록을 보고 한꺼번에 정리한다", async () => {
    const row = (id: string, party: string, amount: number) => ({ ...OUT, id, counterparty: party, amount });
    state.txs = [row("t1", "업체A", 110000), row("t2", "국민연금공단", 270000), row("t3", "국민건강보험", 231400), row("t4", "모르는곳", 5000)];
    open();
    fireEvent.click(await screen.findByRole("button", { name: /이대로 정리: 국민연금/ }));
    await waitFor(() => expect(called("approve_bank_outflow_mix")[0]).toMatchObject({ p: { tx_id: "t2", rows: [{ kind: "tax", label: "국민연금", period: "2026-11", amount: 270000 }] } }));
    fireEvent.click(await screen.findByRole("button", { name: /뚜렷한 \d+건 한꺼번에/ }));
    const dlg = within(await screen.findByRole("dialog"));
    expect(dlg.queryByText("모르는곳")).not.toBeInTheDocument();
    fireEvent.click(dlg.getByText("업체A"));
    fireEvent.click(dlg.getByRole("button", { name: /1건 정리/ }));
    await waitFor(() => expect(called("approve_bank_outflow_mix").map((c) => c.p.tx_id)).toEqual(["t2", "t3"]));
    expect(called("approve_bank_outflow_vendor")).toHaveLength(0);
  });

  it("한 출금을 나누면 합계가 맞아야 저장된다", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(await dlg.findByRole("button", { name: /\(주\)업체A 대금/ }));
    fireEvent.click(dlg.getByRole("button", { name: /나누기/ }));
    fireEvent.change(dlg.getByRole("textbox", { name: "1번째 금액" }), { target: { value: "100000" } });
    fireEvent.click(within(dlg.getByRole("group", { name: /2번째/ })).getByRole("button", { name: "대표가 가져감" }));
    fireEvent.click(dlg.getByRole("button", { name: "대표님 개인 사용" }));
    fireEvent.change(dlg.getByRole("textbox", { name: "2번째 금액" }), { target: { value: "9000" } });
    fireEvent.click(dlg.getByRole("button", { name: "정리하기" }));
    expect(called("approve_bank_outflow_mix")).toHaveLength(0);
    fireEvent.change(dlg.getByRole("textbox", { name: "2번째 금액" }), { target: { value: "10000" } });
    fireEvent.click(dlg.getByRole("button", { name: "정리하기" }));
    await waitFor(() => expect(called("approve_bank_outflow_mix")[0]).toMatchObject({ p: { tx_id: "t1", rows: [{ kind: "vendor", vendor_id: "v1", amount: 100000 }, { kind: "owner", amount: 10000, note: "대표님 개인 사용" }] } }));
  });

  it("추천을 못 불러오면 추천이 없는 것과 구분해 알린다", async () => {
    state.noCandidates = true;
    open();
    expect(await screen.findByText(/추천을 불러오지 못했어요/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    expect(await within(await screen.findByRole("dialog")).findByText(/이미 적어 둔 출금·지출이 있는지 확인/)).toBeInTheDocument();
  });

  it("확인하라고 적힌 메모와 받는 통장 입금을 기다리는 이체를 보여 준다", async () => {
    state.txs = [{ ...OUT, note: "같은 거래인지 확인해 주세요" }, { ...OUT, id: "t2", amount: 5000, match_status: "matched", match_type: "internal_transfer", to_account_id: "b1" }];
    open();
    expect(await screen.findByText("같은 거래인지 확인해 주세요")).toBeInTheDocument();
    expect(screen.getByText("받는 통장 입금 확인 중")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /이체 입금 연결하기/ })).not.toBeInTheDocument();
  });

  it("비슷한 문자가 둘이면 고르기 전에는 엑셀을 넣지 못한다", async () => {
    const sms = { ...OUT, amount: 1000, balance_after: null, tx_fingerprint: "x" };
    state.txs = [sms, { ...sms, id: "t9", occurred_at: "2026-12-10T02:01:00Z", tx_fingerprint: "y" }];
    open();
    await screen.findByTestId("bank-total");
    fireEvent.click(screen.getByRole("button", { name: /엑셀 올리기/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "본점 통장" }));
    const csv = new TextEncoder().encode("거래일시,출금금액,입금금액,거래기록사항\n2026-12-10 11:00,1000,0,업체A\n");
    const file = Object.assign(new File([csv], "거래.csv"), { arrayBuffer: async () => csv.slice().buffer });
    fireEvent.change(dlg.getByLabelText("거래내역 엑셀 파일"), { target: { files: [file] } });
    expect(await dlg.findByText("같은 거래인지 확인해 주세요")).toBeInTheDocument();
    fireEvent.click(dlg.getByRole("button", { name: /^넣기/ }));
    expect(called("upsert_bank_transactions")).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: /11:01.*같은 거래/ }));
    fireEvent.click(dlg.getByRole("button", { name: /^넣기/ }));
    await waitFor(() => expect(called("upsert_bank_transactions")).toHaveLength(1));
    expect(called("upsert_bank_transactions")[0].p_rows).toMatchObject([{ amount: 1000, merge_with: "t9" }]);
  });

  it("거래가 있는 통장은 사업자를, 마감한 기간이 걸리면 기초 잔액을 못 바꾼다", async () => {
    state.closed = { switch_date: "2026-12-01", closed_through: "2026-12-15", closed_at: null, closed_by: null };
    const base = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (name: string) => name === "bank_account_balances" ? { data: [acc({ last_tx_at: "2026-12-10T02:00:00Z" })], error: null } : base(name));
    open();
    fireEvent.click(await screen.findByRole("button", { name: /통장 설정/ }));
    fireEvent.click(await screen.findByRole("button", { name: "본점 통장 고치기" }));
    expect(await screen.findByText(/사업자를 바꿀 수 없어요/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "사업장B" })).toBeDisabled();
    await waitFor(() => expect(screen.getByLabelText("기초 잔액")).toBeDisabled());
  });

  it("등록한 통장이 없어도 현금 출납부 탭은 열린다", async () => {
    const base = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (name: string) => name === "bank_account_balances" ? { data: [], error: null } : base(name));
    open();
    expect(await screen.findByText("등록한 통장이 없어요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "현금" }));
    expect(await screen.findByRole("button", { name: "현금 적기" })).toBeInTheDocument();
    expect(screen.queryByText("등록한 통장이 없어요")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /엑셀 올리기/ })).not.toBeInTheDocument();
  });

  it("조회만 하는 직원에게는 올리기·설정·정리가 없다", async () => {
    state.manage = false;
    open();
    expect(await screen.findByRole("button", { name: /업체A.*110,000원/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /엑셀 올리기/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /통장 설정/ })).not.toBeInTheDocument();
  });
});
