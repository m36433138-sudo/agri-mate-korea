import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "ilike", "order", "limit", "eq"]) b[m] = () => b;
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
  return { supabase: { from: () => b, rpc } };
});

import { buildChart } from "@/lib/chart";
import type { VoucherOne } from "@/lib/ledgerBooks";
import { ActionBar, AccountPick, BookShell, BookTable, CodeHelp, CodeRangeBox, GuidePanel, MiniCalendar, MoneyBox, SplitLines, accountsInRange, codeRangeText, inCodeRange, parseCodeRange, plusZeros, splitSums, splitToLines, useRowSelect, type BookCol, type CodeRange } from ".";

type Row = { id: string; name: string; amt: number; kind?: "sub" };
const rows: Row[] = [{ id: "a", name: "가", amt: 1 }, { id: "b", name: "나", amt: 2 }, { id: "c", name: "다", amt: 3 }, { id: "s", name: "소계", amt: 6, kind: "sub" }, { id: "d", name: "라", amt: 4 }];
const cols: BookCol<Row>[] = [{ key: "name", head: "이름", value: (r) => r.name, grow: true }, { key: "amt", head: "금액", value: (r) => r.amt, num: true }];
const chart = buildChart({});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const wide = (on: boolean) => { window.matchMedia = ((q: string) => ({ matches: q.includes("min-width") ? on : false, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never; Object.defineProperty(window, "innerWidth", { value: on ? 1440 : 1100, configurable: true }); };
const voucher = (over: Partial<VoucherOne> = {}): VoucherOne => ({
  id: "v1", key: "manual|m1", kind: "manual", source: "직접 입력", d: "2026-12-10", company_id: "c1", company: "법인가(주)", branch: "장흥", partner: null, pc: null, bizno: null, memo: "임차료", vat: null, flags: [], total: 550000,
  lines: [{ k: "acc:819", s: "D", a: 550000, p: "업체가(주)", m: "12월분" }, { k: "acc:103", s: "C", a: 550000 }], origin_type: "gl_manual", origin_id: "m1", frozen: false, closed: false, hidden: false,
  manual: { id: "m1", rev: 3, no: 7, status: "draft", reason: null, mine: true, created_by_name: "직원A", created_at: "", updated_at: "", decided_by_name: null, decided_at: null, can_edit: true, can_delete: true, can_approve: false }, ...over,
});

beforeEach(() => { wide(true); localStorage.clear(); rpc.mockReset(); rpc.mockImplementation(async () => ({ data: { rows: [] }, error: null })); });

function Picker({ onAct }: { onAct: (ids: string[]) => void }) {
  const sel = useRowSelect(rows, (r) => r.id);
  const [at, setAt] = useState<Row | null>(null);
  return (
    <BookShell select={{ count: sel.count, onClear: sel.clear, actions: [{ key: "del", label: "삭제", tone: "danger", onClick: () => onAct(sel.picked.map((r) => r.id)) }] }}>
      <BookTable label="표" cols={cols} rows={rows} rowKey={(r) => r.id} kind={(r) => r.kind} select={sel.select} onCursor={setAt} />
      <output data-testid="at">{at?.id ?? "없음"}</output>
    </BookShell>
  );
}

describe("체크 선택과 액션바", () => {
  it("줄을 체크하면 액션바가 뜨고, Shift 로 구간, 머리글 상자로 모두, × 로 푼다. 소계 줄에는 상자가 없다", () => {
    const onAct = vi.fn();
    wrap(<Picker onAct={onAct} />);
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
    const boxes = () => screen.getAllByRole("checkbox", { name: "이 줄 고르기" });
    expect(boxes()).toHaveLength(4);
    fireEvent.click(boxes()[0]);
    expect(screen.getByRole("toolbar", { name: "고른 줄로 할 일" })).toHaveTextContent("1건 고름");
    fireEvent.click(boxes()[3], { shiftKey: true });
    expect(screen.getByRole("toolbar")).toHaveTextContent("4건 고름");
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(onAct).toHaveBeenCalledWith(["a", "b", "c", "d"]);
    fireEvent.click(screen.getByRole("button", { name: "고른 것 풀기" }));
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "보이는 줄 모두 고르기" }));
    expect(screen.getByRole("toolbar")).toHaveTextContent("4건 고름");
    fireEvent.click(screen.getByRole("checkbox", { name: "보이는 줄 모두 고르기" }));
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });
  it("자판: ↓ 로 옮기면 onCursor 가 따라오고, Space 로 체크, Esc 로 모두 푼다", () => {
    wrap(<Picker onAct={() => {}} />);
    const box = screen.getByRole("table", { name: "표" }).parentElement!;
    fireEvent.focus(box);
    expect(screen.getByTestId("at")).toHaveTextContent("a");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(screen.getByTestId("at")).toHaveTextContent("b");
    fireEvent.keyDown(box, { key: " " });
    expect(screen.getByRole("toolbar")).toHaveTextContent("1건 고름");
    expect(screen.getByText("나").closest("tr")).toHaveAttribute("data-picked", "true");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });
  it("액션바: 0건이면 없고, 못 누르는 일은 잠긴다", () => {
    const { rerender } = render(<ActionBar count={0} onClear={() => {}} actions={[]} />);
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
    rerender(<ActionBar count={2} unit="장" onClear={() => {}} actions={[{ key: "a", label: "승인", onClick: () => {}, disabled: true, why: "관리자만 해요" }]} />);
    expect(screen.getByRole("toolbar")).toHaveTextContent("2장 고름");
    expect(screen.getByRole("button", { name: "승인" })).toBeDisabled();
  });
});

describe("BookShell", () => {
  it("기능 단추와 기능모음, 가이드 칸을 그리고 가이드는 접었다 편다 (이 기기에 기억)", () => {
    const add = vi.fn();
    wrap(<BookShell actions={[{ key: "new", label: "새 전표", onClick: add, tone: "primary" }]} more={[{ key: "dup", label: "중복전표 찾기", onClick: () => {} }]} bar={<p>조회</p>} guide={<GuidePanel field={{ name: "구분", help: "번호로 넣어요", codes: [{ code: "1", label: "출금" }, { code: "2", label: "입금" }] }} />}><p>본문</p></BookShell>);
    fireEvent.click(screen.getByRole("button", { name: "새 전표" }));
    expect(add).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "기능모음" })).toBeInTheDocument();
    const guide = screen.getByRole("complementary", { name: "가이드" });
    expect(guide).toHaveTextContent("구분번호로 넣어요1출금2입금");
    fireEvent.click(within(guide).getByRole("button", { name: "가이드 접기" }));
    expect(guide).not.toHaveTextContent("출금");
    expect(localStorage.getItem("books.guide")).toBe("0");
    fireEvent.click(within(guide).getByRole("button", { name: "가이드 펴기" }));
    expect(guide).toHaveTextContent("출금");
  });
  it("가이드 칸은 표의 열이 다 보일 때만 펴 둔다. 사람이 편 것은 기억한다", () => {
    // 표가 옆으로 밀리는 것처럼: 구르는 칸의 scrollWidth 가 clientWidth 보다 크다
    const narrow = (on: boolean) => { for (const k of ["scrollWidth", "clientWidth"] as const) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { return this.hasAttribute("data-book-table") ? (k === "scrollWidth" && on ? 900 : 700) : 0; } }); };
    narrow(true);
    const shell = <BookShell guide={<GuidePanel field={{ name: "구분", help: "번호로 넣어요" }} />}><BookTable label="표" cols={cols} rows={rows} rowKey={(r) => r.id} /></BookShell>;
    const first = wrap(shell);
    const guide = screen.getByRole("complementary", { name: "가이드" });
    expect(guide).not.toHaveTextContent("번호로 넣어요");
    expect(localStorage.getItem("books.guide")).toBeNull();
    fireEvent.click(within(guide).getByRole("button", { name: "가이드 펴기" }));
    expect(guide).toHaveTextContent("번호로 넣어요");
    expect(localStorage.getItem("books.guide")).toBe("1");
    first.unmount();
    wrap(shell);
    expect(screen.getByRole("complementary", { name: "가이드" })).toHaveTextContent("번호로 넣어요");
    cleanup(); localStorage.clear(); narrow(false);
    wrap(shell);
    expect(screen.getByRole("complementary", { name: "가이드" })).toHaveTextContent("번호로 넣어요");
    for (const k of ["scrollWidth", "clientWidth"] as const) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  });
  it("좁은 화면: 가이드는 「안내」 단추로 여는 창", () => {
    wide(false);
    wrap(<BookShell guide={<GuidePanel field={{ name: "구분" }} memo={{ value: "메모 글" }} />}><p>본문</p></BookShell>);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "안내" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("메모 글");
  });
});

describe("가이드 칸", () => {
  it("거래처 정보: 코드·사업자번호·남은 잔액·자주 쓴 분개·최근 거래. 자주 쓴 분개를 누르면 넘겨준다", async () => {
    const card = { partner: { code: 103, kind: "vendor", ref: null, name: "업체가(주)", bizno: "000-00-00000", is_active: true, memo: null }, name: "업체가(주)", bizno: "000-00-00000", hidden: 0, balances: [{ k: "acc:251", bal: -1320000 }, { k: "acc:108", bal: 0 }],
      recent: [{ id: "v9", d: "2026-12-28", source: "매입", kind: "auto", memo: "부품 대금", total: 660000, dr: [], cr: [] }], habits: [{ dr: ["acc:146"], cr: ["acc:251"], n: 12, last: "2026-12-28", lines: [] }] };
    rpc.mockImplementation(async (name: string) => ({ data: name === "gl_partner_card" ? card : {}, error: null }));
    const onCombo = vi.fn(), onVoucher = vi.fn();
    wrap(<GuidePanel partner="업체가(주)" chart={chart} scope={{ company: "c1" }} onCombo={onCombo} onVoucher={onVoucher} />);
    await screen.findByText("000-00-00000");
    expect(rpc).toHaveBeenCalledWith("gl_partner_card", { p: { name: "업체가(주)", company: "c1" } });
    const box = screen.getByText("거래처 정보").closest("section")!;
    expect(box).toHaveTextContent("코드103");
    expect(box).toHaveTextContent("구분업체");
    expect(box).toHaveTextContent("외상매입금−1,320,000");
    expect(box).not.toHaveTextContent("외상매출금");
    fireEvent.click(within(box).getByRole("button", { name: /상품.*외상매입금.*12번/ }));
    expect(onCombo).toHaveBeenCalledWith(card.habits[0]);
    fireEvent.click(within(box).getByRole("button", { name: /부품 대금/ }));
    expect(onVoucher).toHaveBeenCalledWith("v9");
  });
  it("거래처가 비었으면 읽지 않고 안내만, null 이면 묶음이 없다", () => {
    const { rerender } = wrap(<GuidePanel partner="" />);
    expect(screen.getByText(/거래처 칸에 이름이나 코드를 넣으면/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
    rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GuidePanel partner={null} /></MemoryRouter></QueryClientProvider>);
    expect(screen.queryByText("거래처 정보")).not.toBeInTheDocument();
  });
  it("작은 달력: 날을 누르면 알려 주고, 달을 넘긴다", () => {
    const onDate = vi.fn();
    render(<MiniCalendar date="2026-12-10" onDate={onDate} marks={new Set(["2026-12-03"])} />);
    expect(screen.getByRole("grid", { name: "2026년 12월" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "10일" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "24일" }));
    expect(onDate).toHaveBeenCalledWith("2026-12-24");
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    expect(screen.getByRole("grid", { name: "2027년 1월" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^\d+일$/ })).toHaveLength(31);
  });
});

describe("아래 분개 칸", () => {
  it("고른 전표가 없으면 안내만", () => {
    wrap(<SplitLines id={null} />);
    expect(screen.getByText(/줄을 고르면 그 전표의 분개가/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith("gl_voucher", expect.anything());
  });
  it("id 로 전표를 읽어 차변·대변 줄과 합계를 보인다. 저절로 만든 전표는 「원본 열기」뿐", async () => {
    rpc.mockImplementation(async (name: string) => ({ data: name === "gl_voucher" ? voucher({ kind: "auto", source: "매입", manual: null, origin_type: "purchase", origin_id: "p1", partner: "업체가(주)" }) : { rows: [] }, error: null }));
    wrap(<SplitLines id="v1" />);
    const table = await screen.findByRole("table", { name: "분개" });
    expect(rpc).toHaveBeenCalledWith("gl_voucher", { p: { id: "v1" } });
    const body = within(table).getAllByRole("row");
    expect(body[1]).toHaveTextContent("차변819지급임차료업체가(주)12월분550,000");
    expect(body[2]).toHaveTextContent("대변103보통예금");
    expect(body[3]).toHaveTextContent("합계550,000550,000");
    expect(screen.getByRole("link", { name: "원본 열기" })).toHaveAttribute("href", "/purchases?purchase=p1");
    expect(screen.queryByRole("button", { name: "고치기" })).not.toBeInTheDocument();
  });
  it("손 전표: 그 자리에서 고쳐 저장한다 (rev, 쓰는 중이면 submit false, 바꾸지 않은 줄의 열쇠는 그대로)", async () => {
    const saved: unknown[] = [];
    rpc.mockImplementation(async (name: string, args: unknown) => { if (name === "gl_manual_save") saved.push(args); return { data: name === "gl_manual_save" ? {} : { rows: [] }, error: null }; });
    const onChanged = vi.fn();
    wrap(<SplitLines voucher={voucher()} onChanged={onChanged} />);
    expect(screen.getByText("쓰는 중")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "고치기" }));
    const dr = screen.getByRole("textbox", { name: "1째 줄 차변" });
    fireEvent.change(dr, { target: { value: "600000" } });
    expect(screen.getByText("차액")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "2째 줄 대변" }), { target: { value: "600" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "2째 줄 대변" }), { key: "+" });
    expect(screen.queryByText("차액")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "1째 줄 적요" }), { target: { value: "1월분" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "저장" })); });
    expect(saved).toEqual([{ p: { id: "m1", rev: 3, d: "2026-12-10", company_id: "c1", branch: "장흥", memo: "임차료", submit: false, lines: [{ k: "acc:819", s: "D", a: 600000, p: "업체가(주)", m: "1월분" }, { k: "acc:103", s: "C", a: 600000 }] } }]);
    expect(onChanged).toHaveBeenCalledWith("saved");
  });
  it("손 전표 지우기는 한 번 더 묻는다. 고칠 수 없는 전표는 까닭을 적는다", async () => {
    const onChanged = vi.fn(), onClose = vi.fn();
    const { unmount } = wrap(<SplitLines voucher={voucher()} onChanged={onChanged} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(rpc).not.toHaveBeenCalledWith("gl_manual_delete", expect.anything());
    await act(async () => { fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "지우기" })); });
    expect(rpc).toHaveBeenCalledWith("gl_manual_delete", { p: { id: "m1", rev: 3 } });
    expect(onChanged).toHaveBeenCalledWith("deleted");
    expect(onClose).toHaveBeenCalled();
    unmount();
    const v = voucher(); v.manual = { ...v.manual!, status: "approved", can_edit: false, can_delete: false };
    wrap(<SplitLines voucher={v} />);
    expect(screen.getByText("승인된 전표라 고칠 수 없어요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "고치기" })).not.toBeInTheDocument();
  });
  it("고치는 중: Ctrl+Insert 로 줄을 넣으면 차액만큼 채워지고, Ctrl+Delete 로 커서 줄을 지운다", () => {
    wrap(<SplitLines voucher={voucher()} />);
    fireEvent.click(screen.getByRole("button", { name: "고치기" }));
    fireEvent.change(screen.getByRole("textbox", { name: "1째 줄 차변" }), { target: { value: "700000" } });
    const memo = screen.getByRole("textbox", { name: "2째 줄 적요" });
    memo.focus();
    fireEvent.keyDown(memo, { key: "Insert", ctrlKey: true });
    expect(screen.getByRole("textbox", { name: "3째 줄 대변" })).toHaveValue("150,000");
    expect(screen.queryByText("차액")).not.toBeInTheDocument();
    screen.getByRole("textbox", { name: "2째 줄 적요" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "Delete", ctrlKey: true });
    expect(screen.queryByRole("textbox", { name: "3째 줄 적요" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "2째 줄 대변" })).toHaveValue("150,000");
  });
  it("줄 바꾸기 규칙", () => {
    const code = (k: string) => chart.accountOf(k).code;
    expect(splitToLines([{ s: "D", code: "813", k: "acc:819", p: " 고객가 ", m: "", a: 1000 }, { s: "C", code: "101", k: "cash", p: "", m: "", a: 1000 }, { s: "C", code: "", k: "", p: "", m: "", a: 5 }, { s: "C", code: "103", k: "", p: "", m: "", a: null }], code))
      .toEqual([{ k: "acc:813", s: "D", a: 1000, p: "고객가" }, { k: code("cash") === "101" ? "cash" : "acc:101", s: "C", a: 1000 }]);
    expect(splitSums([{ s: "D", a: 700 }, { s: "C", a: 500 }, { s: "C", a: null }])).toEqual({ dr: 700, cr: 500, gap: 200 });
  });
});

describe("코드도움", () => {
  it("계정 칸에서 F2 를 누르면 창이 뜨고, 이름을 쳐서 Enter 로 고르면 칸에 들어가고 다음 칸으로 간다", async () => {
    const onChange = vi.fn(), onEnter = vi.fn();
    wrap(<AccountPick chart={chart} value="" onChange={onChange} onEnter={onEnter} />);
    const box = screen.getByRole("combobox", { name: "계정과목" });
    fireEvent.keyDown(box, { key: "F2" });
    const dialog = screen.getByRole("dialog", { name: "계정과목 코드도움" });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "계정과목 찾기" }), { target: { value: "외상매출" } });
    expect(within(dialog).getAllByRole("option")[0]).toHaveTextContent("108외상매출금");
    fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "계정과목 찾기" }), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("108", expect.objectContaining({ code: "108" }));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("두 번 눌러도 뜨고, noHelp 면 뜨지 않는다", () => {
    const { unmount } = wrap(<AccountPick chart={chart} value="" onChange={() => {}} />);
    fireEvent.doubleClick(screen.getByRole("combobox", { name: "계정과목" }));
    expect(screen.getByRole("dialog", { name: "계정과목 코드도움" })).toBeInTheDocument();
    unmount();
    wrap(<AccountPick chart={chart} value="" onChange={() => {}} noHelp />);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "계정과목" }), { key: "F2" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("구간: Shift 로 처음과 끝을 고르거나 「101~108」 을 쳐서 넣는다", () => {
    const onRange = vi.fn();
    const { rerender } = wrap(<CodeHelp kind="account" chart={chart} open onOpenChange={() => {}} onRange={onRange} />);
    const opts = screen.getAllByRole("option");
    fireEvent.click(opts[1]);
    fireEvent.click(opts[3], { shiftKey: true });
    const first = opts[1].textContent!.slice(0, 3), last = opts[3].textContent!.slice(0, 3);
    fireEvent.click(screen.getByRole("button", { name: `${first}~${last} 넣기` }));
    expect(onRange).toHaveBeenLastCalledWith({ from: first, to: last }, expect.any(Array));
    expect(onRange.mock.calls[0][1]).toHaveLength(3);
    rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CodeHelp kind="account" chart={chart} open onOpenChange={() => {}} onRange={onRange} query="" /></MemoryRouter></QueryClientProvider>);
    const find = screen.getByRole("combobox", { name: "계정과목 찾기" });
    fireEvent.change(find, { target: { value: "101~108" } });
    expect(screen.getAllByRole("option").every((o) => { const n = Number(o.textContent!.slice(0, 3)); return n >= 101 && n <= 108; })).toBe(true);
    fireEvent.keyDown(find, { key: "Enter" });
    expect(onRange).toHaveBeenLastCalledWith({ from: "101", to: "108" }, expect.any(Array));
  });
  it("거래처: gl_partner_list 로 찾고, 목록에 없으면 Enter 로 친 이름 그대로", async () => {
    rpc.mockImplementation(async (name: string, args: { p?: { q?: string } }) => ({ data: name === "gl_partner_list" ? { n: 1, can_write: true, missing: 0, rows: args.p?.q === "고객" ? [{ code: 101, kind: "customer", ref: "x", name: "고객가", bizno: null, is_active: true, memo: null }] : [] } : {}, error: null }));
    const onPick = vi.fn();
    wrap(<CodeHelp kind="partner" open onOpenChange={() => {}} onPick={onPick} />);
    const find = screen.getByRole("combobox", { name: "거래처 찾기" });
    fireEvent.change(find, { target: { value: "고객" } });
    const opt = await screen.findByRole("option");
    expect(opt).toHaveTextContent("101고객가고객");
    fireEvent.keyDown(find, { key: "Enter" });
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ code: "101", name: "고객가" }));
    fireEvent.change(find, { target: { value: "세무서" } });
    await screen.findByText(/맞는 거래처가 없어요/);
    fireEvent.keyDown(find, { key: "Enter" });
    expect(onPick).toHaveBeenLastCalledWith({ code: "", name: "세무서" });
  });
  it("구간 칸: 글로 치고 Enter, 읽을 수 없는 글은 넣지 않는다", () => {
    const onChange = vi.fn();
    function Box() { const [v, setV] = useState<CodeRange | null>(null); return <CodeRangeBox kind="account" chart={chart} value={v} onChange={(r) => { onChange(r); setV(r); }} />; }
    wrap(<Box />);
    const box = screen.getByRole("textbox", { name: "계정 구간" });
    fireEvent.change(box, { target: { value: "110 - 102" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith({ from: "102", to: "110" });
    expect(box).toHaveValue("102~110");
    fireEvent.change(box, { target: { value: "외상" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
  it("구간 규칙", () => {
    expect(parseCodeRange("102~110")).toEqual({ from: "102", to: "110" });
    expect(parseCodeRange("108")).toEqual({ from: "108", to: "108" });
    expect(parseCodeRange("~110")).toEqual({ from: "", to: "110" });
    expect(parseCodeRange("400~")).toEqual({ from: "400", to: "" });
    expect(parseCodeRange("102 110")).toEqual({ from: "102", to: "110" });
    for (const bad of ["", "외상", "1~2~3", "~", "1234567"]) expect(parseCodeRange(bad), bad).toBeNull();
    expect(codeRangeText({ from: "108", to: "108" })).toBe("108");
    expect(codeRangeText(null)).toBe("");
    expect(inCodeRange("98000", { from: "101", to: "97999" })).toBe(false);
    expect(inCodeRange(250, { from: "101", to: "" })).toBe(true);
    expect(inCodeRange("abc", { from: "101", to: "" })).toBe(false);
    expect(inCodeRange("abc", null)).toBe(true);
    expect(accountsInRange(chart, { from: "101", to: "103" }).map((a) => a.code)).toEqual(chart.list.filter((a) => Number(a.code) >= 101 && Number(a.code) <= 103).map((a) => a.code));
  });
});

describe("금액 칸", () => {
  it("쉼표를 찍고, + 를 누르면 000 이 붙는다. 글자는 받지 않는다", () => {
    function Box() { const [v, setV] = useState<number | null>(null); return <><MoneyBox label="금액" value={v} onChange={setV} /><output data-testid="v">{String(v)}</output></>; }
    render(<Box />);
    const box = screen.getByRole("textbox", { name: "금액" });
    fireEvent.change(box, { target: { value: "12a5" } });
    expect(box).toHaveValue("125");
    fireEvent.keyDown(box, { key: "+" });
    expect(box).toHaveValue("125,000");
    expect(screen.getByTestId("v")).toHaveTextContent("125000");
    fireEvent.change(box, { target: { value: "-5" } });
    expect(screen.getByTestId("v")).toHaveTextContent("5");
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByTestId("v")).toHaveTextContent("null");
    expect(plusZeros("1,200")).toBe("1200000");
    expect(plusZeros("")).toBe("");
  });
});
