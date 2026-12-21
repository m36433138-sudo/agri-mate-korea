import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

// 숫자는 모두 지어낸 값이에요
const ROWS = [
  { id: "r1", product_id: "p1", brand: "얀마", model: "모델A", variant: "6조", edition: "현행기", list_price: "1000000", supply_price: "800000", cost_price: null, sort_order: 1 },
  { id: "r2", product_id: "p1", brand: "얀마", model: "모델A", variant: "6조", edition: "신형", list_price: "1100000", supply_price: "900000", cost_price: null, sort_order: 1 },
  { id: "r3", product_id: null, brand: "다른회사", model: "모델Z", variant: null, edition: "2026년식", list_price: null, supply_price: "5000000", stock_qty: 2, source: "총판 안내", effective_on: "2026-12-01", vat_excluded: true, sort_order: 2 },
];
const { rpc, state } = vi.hoisted(() => ({ rpc: vi.fn(), state: { allowed: true, tables: [] as string[] } }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    state.tables.push(table);
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({
      data: table === "machine_price_book" ? ROWS : table === "quote_products" ? [{ id: "p1", name: "모델A", brand: "얀마" }]
        : table === "machines" ? [{ manufacturer: "얀마", model_name: "모델A", machine_type: "새기계", purchase_price: null }] : [],
      error: null,
    }).then(ok);
    return b;
  };
  return { supabase: { from: builder, rpc } };
});
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ userId: "u1", isLoading: false, isAdmin: true, hasPermission: () => true }) }));

import PriceBookPage from "./PriceBookPage";

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><PriceBookPage /></MemoryRouter></QueryClientProvider>,
);

beforeEach(() => {
  state.allowed = true; state.tables = [];
  try { localStorage.removeItem("priceBook.hide"); localStorage.removeItem("priceBook.view"); } catch { /* 없음 */ }
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) => (name === "can_view_price_book" ? { data: state.allowed, error: null } : { data: null, error: null }));
});

describe("공급가·원가표", () => {
  it("지정 안 된 계정은 관리자라도 잠김 화면이고 가격을 읽지 않는다", async () => {
    state.allowed = false;
    open();
    expect(await screen.findByText("볼 수 없는 화면이에요")).toBeInTheDocument();
    expect(state.tables).not.toContain("machine_price_book");
  });

  it("지정된 계정은 모델별로 보고, 현행기 → 신형 증감과 남는 돈을 본다", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "모델A" })).toBeInTheDocument();
    expect(screen.getByText("현행기 → 신형")).toBeInTheDocument();
    expect(screen.getAllByText("+100,000")).toHaveLength(2);
    expect(screen.getAllByText("200,000")).toHaveLength(2); // 참고가 − 공급가
    expect(screen.getAllByText("재고 2대").length).toBeGreaterThan(0);
    expect(screen.getByText(/총판 안내 · 2026-12-01 적용 · 부가세 별도/)).toBeInTheDocument();
  });

  it("재고 한눈에: 공급처 대수·금액과 우리 매장 재고, 재고 현황 보기", async () => {
    open();
    await screen.findByRole("heading", { name: "모델A" });
    expect(screen.getByRole("heading", { name: "다른회사 재고 한눈에" })).toBeInTheDocument();
    expect(screen.getByText("1,000만원")).toBeInTheDocument(); // 5,000,000 × 2
    expect(screen.getByRole("heading", { name: "얀마 재고 한눈에" })).toBeInTheDocument(); // 우리 매장 재고 1대
    fireEvent.click(screen.getByRole("button", { name: "재고 현황" }));
    expect(screen.getAllByText("10,000,000")).toHaveLength(2); // 줄 금액 + 합계
    expect(screen.getByText("공급처 안내문 재고 없음")).toBeInTheDocument(); // 모델A: 우리 재고만
    fireEvent.click(screen.getByRole("button", { name: "숫자 가리기" }));
    expect(screen.queryByText("10,000,000")).not.toBeInTheDocument();
    expect(screen.queryByText("1,000만원")).not.toBeInTheDocument();
  });

  it("숫자 가리기를 누르면 금액이 가려진다", async () => {
    open();
    await screen.findByRole("heading", { name: "모델A" });
    expect(screen.getByText("1,000,000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "숫자 가리기" }));
    expect(screen.queryByText("1,000,000")).not.toBeInTheDocument();
  });

  it("제조사로 거른다", async () => {
    open();
    await screen.findByRole("heading", { name: "모델A" });
    fireEvent.click(screen.getByRole("button", { name: "다른회사" }));
    expect(screen.queryByRole("heading", { name: "모델A" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "모델Z" })).toBeInTheDocument();
  });
});
