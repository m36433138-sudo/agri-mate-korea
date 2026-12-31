import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as XLSX from "xlsx";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const { rpc, state, tables } = vi.hoisted(() => ({
  rpc: vi.fn(), tables: {} as Record<string, unknown[]>,
  state: { manage: true, fail: null as null | { message: string; hint: string }, down: null as null | string },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "or", "in", "is", "not", "ilike", "gte", "lte", "order", "range", "limit", "maybeSingle"]) b[m] = () => b;
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(state.down === table ? { data: null, error: { message: "연결 실패" } } : { data: table === "ledger_settings" ? { switch_date: "2026-12-01", closed_through: null } : tables[table] ?? [], error: null }).then(ok);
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
/** 읽기만 하는 조회(통장 비교)를 뺀 모든 호출. 누르기 전에는 하나도 없어야 한다 */
const saves = () => rpc.mock.calls.filter((c) => c[0] !== "tax_cash_match");

// 자료 날짜가 2026년 12월이라 화면의 「올해」도 그때로 고정한다
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T03:00:00Z") }); });
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(() => {
  state.manage = true; state.fail = null; state.down = null;
  tables.tax_invoice_links = [];
  tables.companies = [{ id: "A", company_name: "사업장A", business_number: "000-00-00001", ceo_name: "대표가", address: "주소" }, { id: "B", company_name: "사업장B", business_number: "000-00-00002" }];
  tables.tax_invoices = [inv({}), inv({ id: "i2", company_id: "B", counterparty_name: "업체B", counterparty_biz_no: "0000000032", total_amount: 220000, supply_amount: 200000, vat_amount: 20000 })];
  tables.purchases = [{ id: "p1", purchase_date: "2026-12-09", vendor_id: null, vendor_name: "업체A", business_number: "0000000031", total_amount: 110000, tax_invoice: false, is_return: false, photo_paths: [], purchase_items: [] }];
  tables.expenses = [];
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) => {
    if (name === "tax_sales_compare") return { data: [{ customer_id: "c1", customer: "고객가", biz_no: null, tax_type: "과세", ledger_supply: 100000, ledger_vat: 10000, ledger_total: 110000, invoice_supply: 0, invoice_vat: 0, invoice_total: 0, invoice_n: 0 }], error: null };
    return state.fail ? { data: null, error: state.fail } : { data: null, error: null };
  });
});

// 화면을 통째로 여러 번 그리는 시험이라 컴퓨터가 바쁘면 5초를 넘긴다
vi.setConfig({ testTimeout: 20_000 });

describe("세무·마감 → 세금계산서", () => {
  it("처음에는 전체 통합, 사업장을 고르면 그 계산서만", async () => {
    open();
    expect(await screen.findByRole("button", { name: /업체A.*110,000원/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /업체B/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "사업장B" }));
    expect(screen.queryByRole("button", { name: /업체A/ })).not.toBeInTheDocument();
    expect(saves()).toEqual([]);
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
    expect(await dlg.findByRole("button", { name: "분류를 골라 주세요" })).toBeDisabled();
    fireEvent.click(dlg.getByRole("button", { name: "통신비" }));
    await waitFor(() => expect(dlg.getAllByRole("button", { name: "지출로 등록" })[1]).toBeEnabled());
    fireEvent.click(dlg.getAllByRole("button", { name: "지출로 등록" })[1]);
    await waitFor(() => expect(called("create_expense_from_tax_invoice")[0]).toMatchObject({ p: { invoice_id: "i2", category: "통신비", force: false } }));
  });

  const openExpense = async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "지출로 등록" }));
    return dlg;
  };
  const spent = (o: Record<string, unknown> = {}) => ({ id: "e1", expense_date: "2026-12-10", vendor: "업체A", business_number: null, amount: 110000, category: "통신비", description: "요금", receipt_group: null, ...o });

  it("기존 지출을 확인하지 못하면 없다고 하지 않고, 새 지출 등록을 막는다", async () => {
    for (const table of ["expenses", "tax_invoice_links", "purchases"]) {
      tables.expenses = [spent()]; // 지출이 있어야 연결 조회까지 간다
      state.down = table;
      const dlg = await openExpense();
      expect(await dlg.findByText(/기존 지출을 확인하지 못했어요/), table).toBeInTheDocument();
      expect(dlg.queryByText("같은 금액의 지출이 없어요.")).not.toBeInTheDocument();
      fireEvent.click(dlg.getByRole("button", { name: "통신비" }));
      expect(dlg.getByRole("button", { name: "기존 지출을 먼저 확인해야 해요" })).toBeDisabled();
      state.down = null;
      fireEvent.click(dlg.getByRole("button", { name: /다시 시도/ }));
      expect(await dlg.findByRole("button", { name: "이 지출과 연결" }), table).toBeEnabled();
      cleanup();
    }
  });

  it("거래처가 다른 지출은 확인해야 연결하고, 다 연결된 지출은 보여 주지 않는다", async () => {
    tables.expenses = [spent({ vendor: "업체C" }), spent({ id: "e2", vendor: "업체D" })];
    tables.tax_invoice_links = [{ id: "l1", target_id: "e2", allocated_amount: 110000 }, { id: "l2", target_id: "e1", allocated_amount: 60000 }];
    const dlg = await openExpense();
    expect(await dlg.findByText("업체C")).toBeInTheDocument();
    expect(dlg.queryByText("업체D")).not.toBeInTheDocument();
    expect(dlg.getByText(/60,000원 연결됨 · 50,000원 남음/)).toBeInTheDocument();
    expect(dlg.getByText(/거래처 이름이 달라요/)).toBeInTheDocument();
    expect(dlg.getByRole("button", { name: "이 지출과 연결" })).toBeDisabled();
    fireEvent.click(dlg.getByRole("checkbox", { name: /같은 거래가 맞아요/ }));
    fireEvent.click(dlg.getByRole("button", { name: "이 지출과 연결" }));
    await waitFor(() => expect(called("link_tax_invoice_to_expense")[0]).toEqual({ p_invoice: "i1", p_expense: "e1", p_force: true }));
  });

  it("여기서 만든 지출은 한 번 더 물은 뒤 지우고 연결을 해제한다", async () => {
    tables.tax_invoices = [inv({ reconcile_status: "matched", tax_invoice_links: [{ id: "l1", target_type: "expense", target_id: "e1", allocated_amount: 110000, created_expense: true }] })];
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "연결 해제" }));
    expect(saves()).toEqual([]);
    fireEvent.click(dlg.getByRole("button", { name: "지출 삭제 후 연결 해제" }));
    await waitFor(() => expect(called("unlink_tax_invoice_link")).toEqual([{ p_link: "l1" }]));
  });

  it("엑셀 올리기: 주민번호·파일 이름은 보내지 않고, 등록 안 된 사업자번호면 넣지 못한다", async () => {
    const head = ["작성일자", "승인번호", "공급자사업자등록번호", "상호", "공급받는자사업자등록번호", "상호", "합계금액", "공급가액", "세액", "전자세금계산서분류", "비고"];
    const drop = async (own: string) => {
      const ws = XLSX.utils.aoa_to_sheet([head, ["2026-12-10", "20261201-00000000-00000009", own, "사업장A", "900101-1234567", "고객가 9001011234567", 110000, 100000, 10000, "세금계산서", "900101 1234567"]]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "매출");
      const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
      fireEvent.change(await screen.findByLabelText("홈택스 엑셀 파일"), { target: { files: [Object.assign(new File([], "매출_900101-1234567.xlsx"), { arrayBuffer: async () => buf })] } });
    };
    open();
    await screen.findByRole("button", { name: "사업장A" }); // 사업장을 불러와야 올리기가 켜진다
    fireEvent.click(screen.getByRole("button", { name: "홈택스 엑셀 올리기" }));
    await drop("000-00-00009");
    expect(await screen.findByText("맞는 사업장이 없어요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    expect(called("upsert_hometax_invoices")).toHaveLength(0);
    await drop("000-00-00001");
    expect(await screen.findByText(/1건을 가렸어요/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "넣기" })).not.toHaveAttribute("aria-disabled", "true"));
    rpc.mockResolvedValueOnce({ data: { inserted: 1, duplicate: 0, internal: 0, conflict: 0, changed: 0 }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    await waitFor(() => expect(called("upsert_hometax_invoices")).toHaveLength(1));
    const sent = called("upsert_hometax_invoices")[0];
    expect(Object.keys(sent)).toEqual(["p_rows"]);
    expect(sent.p_rows[0]).toMatchObject({ company_id: "A", own_biz_no: "0000000001", counterparty_biz_no: "900101-1******" });
    expect(JSON.stringify(sent)).not.toMatch(/234567|\.xlsx/);
  });

  it("매입 엑셀: 매출로 잘못 고르면 막고 바꿔 주고, 넣기 전에 업체관리를 맞춘다", async () => {
    tables.vendors = [{ id: "v1", name: "업체A", business_number: "000-00-00031" }, { id: "v2", name: "업체B", business_number: null }];
    const HEAD = ["작성일자", "승인번호", "공급자사업자등록번호", "상호", "대표자명", "공급받는자사업자등록번호", "상호", "대표자명", "합계금액", "공급가액", "세액", "전자세금계산서분류", "전자세금계산서종류"];
    const line = (n: number, no: string, name: string) => ["2026-12-10", `20261201-00000000-0000000${n}`, no, name, "대표가", "000-00-00001", "사업장A", "대표나", 110000, 100000, 10000, "세금계산서", "일반"];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD, line(1, "000-00-00031", "업체A"), line(2, "000-00-00032", "(주)업체B"), line(3, "000-00-00033", "새업체"), line(4, "000-00-00002", "사업장B")]), "목록");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    open();
    await screen.findByRole("button", { name: "사업장A" });
    fireEvent.click(screen.getByRole("button", { name: "홈택스 엑셀 올리기" }));
    fireEvent.change(await screen.findByLabelText("홈택스 엑셀 파일"), { target: { files: [Object.assign(new File([], "a.xlsx"), { arrayBuffer: async () => buf })] } });
    fireEvent.click(await screen.findByRole("button", { name: "매출 (우리가 발급)" }));
    expect(await screen.findByText(/「매출」로 골랐는데/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    expect(saves()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "매입으로 바꾸기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "넣기" })).not.toHaveAttribute("aria-disabled", "true"));
    rpc.mockImplementation(async (name: string) => ({ data: name === "sync_tax_vendors" ? { filled: 1, created: 1, skipped: 0, linked: 0 } : { inserted: 4, duplicate: 0, internal: 1, conflict: 0, changed: 0 }, error: null }));
    fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    await waitFor(() => expect(called("upsert_hometax_invoices")).toHaveLength(1));
    expect(called("sync_tax_vendors")).toEqual([{ p_rows: expect.arrayContaining([{ biz_no: "0000000032", name: "(주)업체B", ceo: "대표가", vendor_id: "v2" }, { biz_no: "0000000033", name: "새업체", ceo: "대표가" }]) }]);
    expect(called("sync_tax_vendors")[0].p_rows).toHaveLength(2); // 이어진 업체A 와 우리 사업장B 는 보내지 않는다
    expect(rpc.mock.calls.map((c) => c[0]).filter((n) => /sync_tax|upsert_home/.test(n))).toEqual(["sync_tax_vendors", "upsert_hometax_invoices"]);
  });

  it("매출은 원장과 비교하고, 번호 없는 고객은 빈칸이라고 알려 준다", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "매출 (발급한 것)" }));
    expect(await screen.findByText("고객가")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "일괄발급 초안 엑셀 받기" }));
    const dlg = within(await screen.findByRole("dialog"));
    fireEvent.click(dlg.getByRole("button", { name: "모두 고르기" }));
    expect(dlg.getByText(/CSGM은 주민등록번호를 엑셀에 넣지 않아요/)).toBeInTheDocument();
    expect(dlg.getByText(/올린 홈택스 매출 계산서가 하나도 없어요/)).toBeInTheDocument();
  });

  const cand = (id: string, name: string) => ({ id, name, address: null, via: ["name"], active: 1, same: 0, deposits: 0, deposit_on: null, sale_on: null, pay_on: null });
  const hint = (name: string, level: string, pick: string | null, cands: unknown[], ids: string[]) => ({ name, no: null, ceo: null, n: ids.length, total: 110000, pick, level, cands, invoices: ids.map((id) => ({ id, on: "2026-12-10", total: 110000, modified: false })) });

  it("고객 맞추기: 확실한 곳만 한꺼번에, 나머지는 고른 것만 저장한다", async () => {
    const base = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (name: string) => name === "tax_customer_hints" ? { data: [hint("상호가", "sure", "c1", [cand("c1", "고객가")], ["s1", "s2"]), hint("상호나", "check", null, [cand("c2", "고객나(가)"), cand("c3", "고객나(나)")], ["s3"])], error: null } : name === "set_tax_invoice_customers" ? { data: 1, error: null } : base(name));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "매출 (발급한 것)" }));
    fireEvent.click(await screen.findByRole("button", { name: "고객 맞추기" }));
    const all = await screen.findByRole("button", { name: /확실한 1곳 한꺼번에 확인/ });
    expect(called("set_tax_invoice_customers")).toHaveLength(0);
    fireEvent.click(all);
    await waitFor(() => expect(called("set_tax_invoice_customers")).toEqual([{ p_rows: [{ invoice: "s1", customer: "c1" }, { invoice: "s2", customer: "c1" }] }]));
    fireEvent.click(screen.getByRole("button", { name: "골라 주세요 1" }));
    const second = () => screen.getByRole("button", { name: "상호나 계산서를 고객나(나) 고객으로 정하기" });
    await waitFor(() => expect(second()).toBeEnabled());
    fireEvent.click(second());
    await waitFor(() => expect(called("set_tax_invoice_customers")[1]).toEqual({ p_rows: [{ invoice: "s3", customer: "c3" }] }));
  });

  it("출금과 비교: 계산서 있는 돈과 없는 돈을 나누고, 세금은 세지 않는다", async () => {
    const tx = (id: string, amount: number, name: string, key: string, how: string) => ({ id, side: "out", on: "2026-12-11", amount, name, desc: "인터넷당행", key, how, many: false, staff: false, own: false });
    rpc.mockImplementation(async (name: string) => ({ data: name === "tax_cash_match" ? { parties: [{ key: "v:1", side: "out", name: "업체A", customer_id: null, vendor_id: "v1", invoices: [{ id: "i1", on: "2026-12-10", total: 110000, type: "과세", name: "업체A" }] }], txs: [tx("t1", 110000, "업체A", "v:1", "name"), tx("t2", 770000, "업체다", "n:업체다", "none"), tx("t3", 330000, "국세", "n:국세", "none")] } : null, error: null }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "출금과 비교" }));
    expect(await screen.findByText("업체다")).toBeInTheDocument();
    expect(screen.getAllByText("770,000원").length).toBeGreaterThan(0); // 계산서 없는 출금 칸
    expect(screen.queryByText("업체A")).not.toBeInTheDocument(); // 맞는 곳은 「확인할 것」에 안 나온다
    expect(screen.queryByText("국세")).not.toBeInTheDocument();
    expect(saves()).toEqual([]);
  });

  it("통장을 볼 수 없는 직원에게는 통장 비교가 없고 부르지도 않는다", async () => {
    state.manage = false;
    open();
    await screen.findByRole("button", { name: /업체A.*110,000원/ });
    expect(screen.queryByRole("button", { name: "출금과 비교" })).not.toBeInTheDocument();
    expect(called("tax_cash_match")).toHaveLength(0);
  });

  it("조회만 하는 직원에게는 올리기·연결이 없다", async () => {
    state.manage = false;
    open();
    fireEvent.click(await screen.findByRole("button", { name: /업체A.*110,000원/ }));
    expect(within(await screen.findByRole("dialog")).queryByRole("button", { name: "매입과 연결" })).not.toBeInTheDocument();
    expect(screen.queryByText("홈택스 엑셀 올리기")).not.toBeInTheDocument();
  });
});
