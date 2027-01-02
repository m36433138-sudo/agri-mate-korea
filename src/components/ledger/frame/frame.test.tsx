import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useState } from "react";

const { rpc, state } = vi.hoisted(() => ({ rpc: vi.fn(), state: { customers: [] as { id: string; name: string }[], vendors: [] as { id: string; name: string }[] } }));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "ilike", "order", "limit", "eq"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "customers" ? state.customers : table === "vendors" ? state.vendors : [], error: null }).then(ok);
    return b;
  };
  return { supabase: { from: builder, rpc } };
});

vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ userId: "u1", hasPermission: () => true, isAdmin: true, isCustomer: false }) }));
vi.mock("@/components/payroll/payrollData", () => ({ usePayrollAccess: () => ({ data: false }) }));

import { buildChart } from "@/lib/chart";
import { todayKst } from "@/lib/kstDate";
import { AccountPick, BookBar, BookTable, PartnerPick, bookHtml, bookSheet, needsLandscape, printSection, useBalances, useBookKeys, useBookPick, useChart, type BookCol } from ".";
import BooksPage from "@/pages/BooksPage";

type Row = { id: string; name: string; dr: number; cr: number; kind?: "group" | "sub"; depth?: number };
const rows: Row[] = [
  { id: "g1", name: "자산", dr: 0, cr: 0, kind: "group" },
  { id: "101", name: "101 현금", dr: 50000, cr: 20000, depth: 1 },
  { id: "108", name: "108 외상매출금", dr: 300000, cr: 0, depth: 1 },
  { id: "s1", name: "자산 소계", dr: 350000, cr: 20000, kind: "sub" },
];
const cols: BookCol<Row>[] = [
  { key: "name", head: "계정과목", value: (r) => r.name, grow: true },
  { key: "dr", head: "합계", group: "차변", value: (r) => (r.kind === "group" ? null : r.dr), num: true, foot: 350000 },
  { key: "cr", head: "합계", group: "대변", value: (r) => (r.kind === "group" ? null : r.cr), num: true, foot: 20000 },
];
const wrap = (ui: React.ReactNode, at = "/books") => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{ui}<Where /></MemoryRouter></QueryClientProvider>);
function Where() { const l = useLocation(); return <output data-testid="url">{l.pathname + l.search}</output>; }
const url = () => decodeURIComponent(screen.getByTestId("url").textContent ?? "");
const phone = (on: boolean) => { window.matchMedia = ((q: string) => ({ matches: on, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never; Object.defineProperty(window, "innerWidth", { value: on ? 390 : 1280, configurable: true }); };

beforeEach(() => {
  phone(false); sessionStorage.clear(); rpc.mockReset(); state.customers = []; state.vendors = [];
  rpc.mockImplementation(async (name: string) => ({ data: name === "gl_status" ? { start_on: "2026-12-01", closed_through: null, companies: [{ id: "c1", name: "법인가(주)", type: "corp" }, { id: "c2", name: "개인가", type: "sole" }] } : name === "gl_account_list" ? { can_write: true, rows: [{ code: "139", name: "선급공사비", grp: null, is_active: true }] } : { rows: [], openings: [] }, error: null }));
});

describe("BookTable", () => {
  it("묶음·소계·합계줄을 그리고, 화살표로 옮겨 Enter 로 연다", () => {
    const open = vi.fn();
    render(<BookTable label="시산표" cols={cols} rows={rows} rowKey={(r) => r.id} kind={(r) => r.kind} indent={(r) => r.depth ?? 0} onOpen={open} />);
    const table = screen.getByRole("table", { name: "시산표" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["", "차변", "대변", "계정과목", "합계", "합계"]);
    const body = within(table).getAllByRole("row");
    expect(body[body.length - 1]).toHaveTextContent("합계350,00020,000");
    expect(within(table).getByText("108 외상매출금").closest("tr")).toHaveTextContent("300,000-");
    const box = table.parentElement!;
    fireEvent.focus(box);
    fireEvent.keyDown(box, { key: "ArrowDown" }); fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(within(table).getByText("108 외상매출금").closest("tr")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(open).toHaveBeenCalledWith(rows[2]);
    fireEvent.keyDown(box, { key: "End" }); fireEvent.keyDown(box, { key: "Enter" });
    expect(open).toHaveBeenCalledTimes(1); // 소계는 열지 않는다
    fireEvent.click(within(table).getByText("101 현금"));
    expect(open).toHaveBeenLastCalledWith(rows[1]);
  });
  it("읽는 중, 실패, 빈 표를 따로 보인다", () => {
    const retry = vi.fn();
    const { rerender } = render(<BookTable label="원장" cols={cols} rows={undefined} rowKey={(r) => r.id} />);
    expect(screen.getByRole("table").parentElement).toHaveAttribute("aria-busy", "true");
    rerender(<BookTable label="원장" cols={cols} rows={[]} rowKey={(r) => r.id} empty="기초 잔액을 넣으면 여기에 보여요." />);
    expect(screen.getByText("기초 잔액을 넣으면 여기에 보여요.")).toBeInTheDocument();
    expect(document.querySelector("tfoot")).toBeNull();
    rerender(<BookTable label="원장" cols={cols} rows={[]} rowKey={(r) => r.id} error={new Error("권한이 없어요")} onRetry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.getByRole("alert")).toHaveTextContent("권한이 없어요");
    expect(retry).toHaveBeenCalled();
  });
  it("100줄씩 그리고, 서버에서 나눠 읽을 때는 onMore 를 부른다", () => {
    const many = Array.from({ length: 230 }, (_, i) => ({ id: `r${i}`, name: `줄 ${i}`, dr: i, cr: 0 }));
    const { rerender } = render(<BookTable label="원장" cols={cols} rows={many} rowKey={(r) => r.id} />);
    expect(screen.getAllByRole("row")).toHaveLength(2 + 100 + 1);
    fireEvent.click(screen.getByRole("button", { name: /더 보기 \(100 \/ 230\)/ }));
    expect(screen.getAllByRole("row")).toHaveLength(2 + 200 + 1);
    const more = vi.fn();
    rerender(<BookTable label="원장" cols={cols} rows={many.slice(0, 100)} rowKey={(r) => r.id} total={5000} onMore={more} />);
    fireEvent.click(screen.getByRole("button", { name: /더 보기 \(100 \/ 5,000\)/ }));
    expect(more).toHaveBeenCalled();
  });
  it("휴대폰에서는 같은 정의로 카드 목록과 합계 카드", () => {
    phone(true);
    const open = vi.fn();
    render(<BookTable label="시산표" cols={cols} rows={rows} rowKey={(r) => r.id} kind={(r) => r.kind} onOpen={open} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const list = screen.getByRole("list", { name: "시산표" });
    fireEvent.click(within(list).getByRole("button", { name: /108 외상매출금/ }));
    expect(open).toHaveBeenCalledWith(rows[2]);
    expect(within(list).getByRole("button", { name: /101 현금/ })).toHaveTextContent("차변 합계 50,000");
    expect(within(list).queryByRole("button", { name: /자산 소계/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("시산표 합계")).toHaveTextContent("차변 합계350,000대변 합계20,000");
  });
});

describe("인쇄와 엑셀", () => {
  it("인쇄 문서: 제목·사업자·기간이 머리글 안에 있고 값은 글로 안전하게", () => {
    const html = bookHtml({ title: "합계잔액시산표", company: "법인가(주)", period: "2026년 12월", cols, rows: [...rows, { id: "x", name: "<b>나쁜 글</b>", dr: -5, cr: 0 }], kind: (r) => r.kind, indent: (r) => r.depth ?? 0, notes: ["기초 잔액을 아직 넣지 않았어요."], printedAt: new Date("2026-12-30T03:00:00Z") },
      [printSection({ heading: "부채", cols, rows: [] })]);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("thead .title")?.textContent).toBe("합계잔액시산표");
    expect(doc.querySelector("thead .meta")?.textContent).toBe("법인가(주)2026년 12월");
    expect(html).toContain("size: A4 portrait");
    const wide = [...cols, ...["a", "b", "c", "d", "e"].map((key) => ({ ...cols[1], key }))];
    expect([needsLandscape(cols), needsLandscape(wide)]).toEqual([false, true]);
    expect(bookHtml({ title: "넓은 표", cols: wide, rows: [] })).toContain("size: A4 landscape");
    expect(bookHtml({ title: "넓은 표", cols: wide, rows: [], landscape: false })).toContain("size: A4 portrait");
    expect(html).toContain("2026. 12. 30. 12:00 뽑음");
    expect(html).toContain("&lt;b&gt;나쁜 글&lt;/b&gt;");
    expect(doc.querySelector("tr.sub")?.textContent).toBe("자산 소계350,00020,000");
    expect(doc.querySelector("tr.foot")?.textContent).toBe("합계350,00020,000");
    expect([...doc.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("나쁜"))?.textContent).toContain("−5");
    expect(doc.querySelector("h2")?.textContent).toBe("부채");
    expect(doc.querySelector(".notes")?.textContent).toContain("기초 잔액");
  });
  it("엑셀 시트: 숫자는 숫자로, 들여쓰기와 합계줄", () => {
    const s = bookSheet("시산표", { cols, rows, kind: (r) => r.kind, indent: (r) => r.depth ?? 0 }, { title: "합계잔액시산표", company: "법인가(주)", period: "2026년 12월" });
    expect(s.cells.slice(0, 4)).toEqual([["합계잔액시산표"], ["법인가(주)  2026년 12월"], [], ["계정과목", "차변 합계", "대변 합계"]]);
    expect(s.cells[4]).toEqual(["자산", null, null]);
    expect(s.cells[5]).toEqual(["  101 현금", 50000, 20000]);
    expect(s.cells[s.cells.length - 1]).toEqual(["합계", 350000, 20000]);
    expect([s.headRow, s.numCols]).toEqual([3, [1, 2]]);
  });
});

describe("고르기", () => {
  const chart = buildChart({});
  function Acc({ onEnter }: { onEnter?: () => void }) { const [v, setV] = useState(""); return <><AccountPick chart={chart} value={v} onChange={setV} onEnter={onEnter} /><output data-testid="v">{v}</output></>; }
  it("계정: 이름을 치고 ↓ Enter, 번호를 치고 나가도 골라지고, 틀린 글은 되돌린다", async () => {
    const next = vi.fn();
    render(<Acc onEnter={next} />);
    const box = screen.getByRole("combobox", { name: "계정과목" });
    fireEvent.change(box, { target: { value: "외상" } });
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option").map((o) => o.textContent?.slice(0, 3))).toEqual(["108", "251"]);
    fireEvent.keyDown(box, { key: "ArrowDown" }); fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByTestId("v")).toHaveTextContent("251");
    expect(box).toHaveValue("251 외상매입금");
    expect(next).toHaveBeenCalledTimes(1);
    fireEvent.change(box, { target: { value: "103" } }); fireEvent.blur(box);
    expect(screen.getByTestId("v")).toHaveTextContent("103");
    fireEvent.change(box, { target: { value: "없는계정" } });
    expect(await screen.findByText(/맞는 계정이 없어요/)).toBeInTheDocument();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(next).toHaveBeenCalledTimes(1);
    fireEvent.blur(box);
    expect(box).toHaveValue("103 보통예금");
    fireEvent.change(box, { target: { value: "" } }); fireEvent.blur(box);
    expect(screen.getByTestId("v")).toHaveTextContent("");
  });
  it("거래처: 목록에서 고르거나 친 글 그대로", async () => {
    state.customers = [{ id: "k1", name: "고객가" }]; state.vendors = [{ id: "v1", name: "업체가(주)" }];
    const got = vi.fn();
    function P() { const [v, setV] = useState(""); return <PartnerPick value={v} onChange={(n, h) => { setV(n); got(n, h); }} />; }
    wrap(<P />);
    const box = screen.getByRole("combobox", { name: "거래처" });
    fireEvent.change(box, { target: { value: "가" } });
    expect(await screen.findByRole("option", { name: /업체가\(주\).*업체/ })).toBeInTheDocument();
    fireEvent.keyDown(box, { key: "ArrowDown" }); fireEvent.keyDown(box, { key: "ArrowDown" }); fireEvent.keyDown(box, { key: "Enter" });
    expect(got).toHaveBeenLastCalledWith("고객가", { kind: "customer", id: "k1", name: "고객가" });
    fireEvent.change(box, { target: { value: "세무서 " } }); fireEvent.keyDown(box, { key: "Enter" });
    expect(got).toHaveBeenLastCalledWith("세무서", undefined);
    expect(box).toHaveValue("세무서");
  });
  it("useChart: 더한 계정이 들어가고, 못 읽어도 표준 계정으로 열린다", async () => {
    function C() { const c = useChart(); return <output data-testid="c">{c.chart ? `${c.chart.byCode.get("139")?.name ?? "없음"} ${c.canWrite} ${c.customError?.message ?? ""}` : "읽는 중"}</output>; }
    const a = wrap(<C />);
    await waitFor(() => expect(screen.getByTestId("c")).toHaveTextContent("선급공사비 true"));
    a.unmount();
    rpc.mockImplementation(async (name: string) => (name === "gl_account_list" ? { data: null, error: { message: "함수가 없어요" } } : { data: {}, error: null }));
    wrap(<C />);
    await waitFor(() => expect(screen.getByTestId("c")).toHaveTextContent("없음 false 함수가 없어요"));
  });
});

describe("조회 조건", () => {
  function Screen({ first }: { first?: "year" }) {
    const pick = useBookPick(first), [q, setQ] = useState("");
    useBalances({ ...pick.args, by: "account" });
    return <><BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: "거래처·적요" }} onExcel={() => undefined} onPrint={() => undefined} /><output data-testid="pick">{pick.companyName} {pick.periodText} {pick.link("account", { acc: "108" })}</output><BookTable label="표" cols={cols} rows={rows} rowKey={(r) => r.id} /></>;
  }
  const month = todayKst().slice(0, 7), text = `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
  it("처음은 이번 달, 바꾸면 주소와 이 기기에 남고 RPC 인자로 간다", async () => {
    wrap(<Screen />);
    expect(screen.getByTestId("pick")).toHaveTextContent(`모든 사업자 ${text} /books?tab=account&acc=108`);
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2025-03-01" } });
    fireEvent.change(screen.getByLabelText("끝일"), { target: { value: "2025-03-31" } });
    expect(url()).toBe("/books?from=2025-03-01&to=2025-03-31");
    expect(screen.getByTestId("pick")).toHaveTextContent("2025년 3월 /books?tab=account&from=2025-03-01&to=2025-03-31&acc=108");
    fireEvent.click(screen.getByRole("button", { name: "다음 기간" }));
    expect(url()).toBe("/books?from=2025-04-01&to=2025-04-30");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("gl_balances", { p: { from: "2025-04-01", to: "2025-04-30", by: "account" } }));
    expect(JSON.parse(sessionStorage.getItem("gl.period")!)).toEqual({ kind: "custom", from: "2025-04-01", to: "2025-04-30" });
    expect(screen.getByLabelText("기간")).toHaveTextContent("직접");
  });
  it("주소의 사업자를 읽고, 지난번 조건을 다른 화면이 이어받는다", async () => {
    sessionStorage.setItem("gl.pick", JSON.stringify({ company: "c2", branch: "강진" }));
    sessionStorage.setItem("gl.period", JSON.stringify({ kind: "last" }));
    wrap(<Screen first="year" />, "/books?tab=is&co=c1");
    await waitFor(() => expect(screen.getByTestId("pick")).toHaveTextContent("법인가(주)"));
    expect(screen.getByTestId("pick").textContent).toContain("br=");
    expect(screen.getByLabelText("지점")).toHaveTextContent("강진");
    expect(screen.getByLabelText("기간")).toHaveTextContent("지난달");
  });
  it("단축키: F2 와 / 로 찾기, 찾기에서 ↓ 로 표, 적는 중에는 글자 키를 듣지 않는다", () => {
    const save = vi.fn();
    function K() { useBookKeys({ "Ctrl+S": save, "[": save }); return null; }
    wrap(<><Screen /><K /></>);
    const find = screen.getByRole("searchbox", { name: "찾기" });
    fireEvent.keyDown(document.body, { key: "F2" });
    expect(find).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "/" });
    expect(find).toHaveFocus();
    fireEvent.keyDown(find, { key: "[" });
    expect(save).not.toHaveBeenCalled();
    expect(url()).toBe("/books");
    fireEvent.keyDown(find, { key: "s", ctrlKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(find, { key: "ArrowDown" });
    expect(screen.getByRole("table").parentElement).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "[" });
    expect(url()).toContain("from=");
    expect(screen.getByRole("list", { name: "단축키" })).toHaveTextContent("F2/찾기[]앞뒤 기간F4엑셀F9인쇄");
  });
  it("휴대폰: 조건을 한 줄로 줄이고 누르면 펼친다", async () => {
    phone(true);
    wrap(<Screen />, "/books?co=c1&br=장흥");
    const sum = await screen.findByRole("button", { name: new RegExp(`법인가\\(주\\) · 장흥 · ${text}`) });
    expect(screen.queryByLabelText("시작일")).not.toBeInTheDocument();
    fireEvent.click(sum);
    expect(screen.getByLabelText("시작일")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "엑셀" })).toBeInTheDocument();
  });
  it("기준일 하나만 고르는 화면과 사업자를 꼭 골라야 하는 화면", async () => {
    function Day() { const pick = useBookPick("year"); return <><BookBar pick={pick} period="day" needCompany /><output data-testid="pick">{pick.from} {pick.to}</output></>; }
    wrap(<Day />);
    expect(screen.queryByLabelText("시작일")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "사업자 고르기" })).toHaveAttribute("aria-invalid", "true");
    // 빈칸이 아니라 무엇을 하라는지 보인다. 사업자가 둘이라 저절로 고르지는 않는다
    expect(screen.getByRole("combobox", { name: "사업자 고르기" })).toHaveTextContent("사업자를 골라 주세요");
    fireEvent.change(screen.getByLabelText("기준일"), { target: { value: "2025-06-30" } });
    expect(screen.getByTestId("pick")).toHaveTextContent("2025-01-01 2025-06-30");
    expect(screen.queryByRole("list", { name: "단축키" })).not.toBeInTheDocument();
  });
  it("사업자가 하나뿐이면 꼭 골라야 하는 화면에서 저절로 고른다", async () => {
    rpc.mockImplementation(async () => ({ data: { start_on: "2026-12-01", closed_through: null, companies: [{ id: "c9", name: "법인가(주)", type: "corp" }] }, error: null }));
    function One() { const pick = useBookPick(); return <><BookBar pick={pick} period="none" needCompany /><output data-testid="co">{pick.company || "없음"}</output></>; }
    wrap(<One />);
    await waitFor(() => expect(screen.getByTestId("co")).toHaveTextContent("c9"));
    expect(screen.getByRole("combobox", { name: "사업자 고르기" })).not.toHaveAttribute("aria-invalid");
  });
  it("전체메뉴는 업무 네 가지를 먼저 보여 주고, 장부를 접어도 검색 결과로 이동한다", async () => {
    phone(true);
    wrap(<BooksPage />, "/books?tab=slips&co=c1&br=none&from=2026-11-01&to=2026-11-30&acc=108");
    await act(async () => { fireEvent.keyDown(window, { key: "m" }); });
    const menu = within(screen.getByRole("dialog", { name: "전체메뉴" }));
    expect(menu.getByRole("button", { name: "전문가용 장부" })).toHaveAttribute("aria-expanded", "false");
    expect(menu.getAllByRole("link")).toHaveLength(4);
    for (const [id, name] of [["fund", "일일자금명세"], ["is", "손익계산서"], ["vatform", "부가세신고서"], ["partner", "거래처원장"]]) {
      expect(menu.getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", `/books?tab=${id}&co=c1&br=none&from=2026-11-01&to=2026-11-30`);
    }
    const search = menu.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "분개장" } });
    await act(async () => { fireEvent.keyDown(search, { key: "Enter" }); });
    await waitFor(() => expect(url()).toBe("/books?tab=journal&co=c1&br=none&from=2026-11-01&to=2026-11-30"));
  });
  it("회계 장부: 전체메뉴로 화면을 바꿔도 조회 조건은 남고 화면만의 값은 지운다. 열어 둔 화면 줄에 이름표가 남는다", async () => {
    wrap(<BooksPage />, "/books?tab=slips&co=c1&from=2026-11-01&to=2026-11-30&acc=108");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("전표출력");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전체메뉴" })); });
    fireEvent.click(screen.getByRole("button", { name: "전문가용 장부" }));
    expect(screen.getByRole("tab", { name: "통장·자금" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "급여" })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "주요장부" })); });
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "분개장" })); });
    await waitFor(() => expect(url()).toBe("/books?tab=journal&co=c1&from=2026-11-01&to=2026-11-30")); // 새 화면은 열 때 받는다
    const open = screen.getByRole("navigation", { name: "열어 둔 화면" });
    expect(within(open).getAllByRole("link").map((a) => a.textContent)).toEqual(["전표출력", "분개장"]);
    await act(async () => { fireEvent.click(within(open).getByRole("button", { name: "분개장 닫기" })); });
    expect(url()).toBe("/books?tab=slips&co=c1&from=2026-11-01&to=2026-11-30");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전체메뉴" })); });
    await act(async () => { fireEvent.change(screen.getByRole("searchbox", { name: "메뉴 찾기" }), { target: { value: "일반전표" } }); });
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: /일반전표입력/ })); });
    expect(url()).toBe("/books?co=c1&from=2026-11-01&to=2026-11-30");
  });
});
