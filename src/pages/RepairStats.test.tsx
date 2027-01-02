import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const now = new Date();
const pad = (n: number) => String(n).padStart(2, "0");
const thisMonth = (d: number) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(Math.min(d, now.getDate()))}`;

const tables: Record<string, unknown[]> = {
  repairs: [
    { id: "r1", repair_date: thisMonth(1), technician: "기사A", total_cost: 150000, is_free_service: false, waived_amount: 0, repair_content: "엔진오일 교환", machine_id: "m9", machines: { model_name: "YT5113", classification: "농업용트랙터", customers: { name: "고객1" } }, repair_parts: [{ branch: "장흥" }] },
    { id: "r2", repair_date: thisMonth(1), technician: "기사A, 기사B", total_cost: 0, is_free_service: true, waived_amount: 40000, repair_content: "점검", machine_id: null, machines: null, repair_parts: [] },
  ],
  onsite_visits: [
    { id: "o1", branch: "강진", technician: "기사B", completed_on: null, scheduled_on: thisMonth(1), updated_at: null, customer_name: "고객2", machine: "콤바인", model: "YH6140", category: null, detail: "베어링 교체" },
  ],
  part_sales: [
    { id: "p1", sale_date: thisMonth(1), branch: "강진", total_amount: 88000, buyer_name: "손님", customers: null, part_sale_items: [{ id: "i1" }, { id: "i2" }] },
  ],
  machines: [
    { id: "m1", model_name: "YR6D", machine_type: "새기계", classification: "이앙기", sale_price: 30000000, sale_date: thisMonth(1), salesperson: null, customers: { name: "고객3" } },
    { id: "m2", model_name: "X", machine_type: "타사기계", classification: "농업용트랙터", sale_price: 0, sale_date: thisMonth(1), salesperson: null, customers: null },
  ],
  machine_sales_history: [],
};

function builder(table: string) {
  const result = { data: tables[table] ?? [], error: null };
  const b: Record<string, unknown> = {};
  for (const m of ["select", "gte", "lte", "eq", "or", "order", "range"]) b[m] = () => b;
  b.then = (ok: (v: typeof result) => unknown) => Promise.resolve(result).then(ok);
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => builder(t) } }));
vi.mock("@/hooks/useOperationRows", () => ({
  useOldCompletedRows: () => ({ data: [], isLoading: false }),
  useOperationRows: () => ({
    isLoading: false,
    refresh: () => {},
    allData: [{
      status_label: "완료", 손님성명: "고객4", 기계: "트랙터", 품목: "YT", 전화번호: "", 주소: "", 위치: "", 수리기사: "기사A",
      손님요구사항: "", 제조번호: "", 입고일: "", 수리시작일: "", 수리완료일: "", 수리관료일: "", 출고일: "", 연락여부: "", 연락사항: "",
      전체완료: "TRUE", 비고: "", 입력자: "", _branch: "장흥", _rowIndex: 2, _doneCol: "P", _id: "b1", _updatedAt: now.toISOString(),
    }],
  }),
}));
vi.mock("@/hooks/useTechnicians", () => ({
  useStaffDirectory: () => ({ data: [{ id: "e1", name: "기사A", team: "기사팀", user_id: null, is_admin: false, branch: "장흥" }, { id: "e2", name: "기사B", team: "기사팀", user_id: null, is_admin: false, branch: "강진" }] }),
}));

import RepairStats from "./RepairStats";

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><RepairStats /></MemoryRouter>
  </QueryClientProvider>,
);

const card = (title: string) => screen.getByText(title).closest("[class*='card']") as HTMLElement;
/** 카드의 큰 숫자 (예: "2건") */
const value = (title: string) => card(title).querySelector("p.text-2xl")?.textContent ?? "";

describe("RepairStats", () => {
  it("수리이력·방문수리·부품 판매·기계 판매를 이번 달로 모아 보여 준다", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("수리 (수리이력)")).toBeInTheDocument());
    await waitFor(() => expect(value("수리 (수리이력)")).toMatch(/^2[건대]/));
    expect(within(card("수리 (수리이력)")).getByText(/무상 1건/)).toBeInTheDocument();
    expect(value("방문수리 완료")).toMatch(/^1[건대]/);
    expect(within(card("방문수리 완료")).getByText("작업현황판 출고 1건")).toBeInTheDocument();
    expect(within(card("부품 판매 (카운터)")).getAllByText("9만원").length).toBeGreaterThan(0);
    // 타사기계는 판매 실적에서 뺀다
    expect(value("기계 판매")).toMatch(/^1[건대]/);

    // 기사별: 기사A 수리 2건(같이 한 일 1건), 기사B 수리 1 + 방문 1
    expect(screen.getAllByText("같이 한 일 1건").length).toBe(2);
    expect(screen.getAllByText("엔진오일 교환").length).toBeGreaterThan(0);
  });

  it("지점을 고르면 그 지점 기록만 센다 (기계 판매는 합계 안내)", async () => {
    renderPage();
    await waitFor(() => expect(value("수리 (수리이력)")).toMatch(/^2[건대]/));
    fireEvent.click(screen.getByRole("button", { name: "강진" }));
    // r1은 장흥 창고 부품, r2는 첫 기사(기사A) 소속 장흥 → 강진 수리 0건
    await waitFor(() => expect(value("수리 (수리이력)")).toMatch(/^0[건대]/));
    expect(within(card("부품 판매 (카운터)")).getAllByText("9만원").length).toBeGreaterThan(0);
    expect(screen.getByText("기계 판매는 지점 기록이 없어 두 지점 합계예요")).toBeInTheDocument();
  });

  it("기계 판매 탭: 기종별과 영업담당 안내", async () => {
    renderPage();
    await waitFor(() => expect(value("기계 판매")).toMatch(/^1[건대]/));
    fireEvent.click(screen.getByRole("tab", { name: "기계 판매 1" }));
    expect(screen.getAllByText("이앙기").length).toBeGreaterThan(0);
    expect(screen.getByText(/영업담당이 적혀 있지 않아요/)).toBeInTheDocument();
    expect(screen.getAllByText("YR6D").length).toBeGreaterThan(0);
  });
});
