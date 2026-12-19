import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RepairAccountButton } from "@/components/customers/RepairAccountButton";
import { ServiceOverview } from "@/components/customers/ServiceOverview";

const { from, select, eq, range } = vi.hoisted(() => {
  const select = vi.fn().mockReturnThis();
  const eq = vi.fn().mockReturnThis();
  const range = vi.fn();
  const from = vi.fn((table: string) => ({
    select,
    eq,
    order: vi.fn().mockReturnThis(),
    range,
    in: () => ({
      data:
        table === "customers"
          ? [
              { id: "head", name: "법인가" },
              { id: "member", name: "고객가" },
            ]
          : [],
    }),
  }));
  return { from, select, eq, range };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/components/receivables/receivableData", () => ({
  useLedgerSwitchDate: () => ({ data: "2026-03-01", isLoading: false }),
}));
vi.mock("@/components/customers/familyData", () => ({
  useCustomerFamily: (id?: string) => ({
    data: id && {
      outstanding: { head: 96000, member: -1300 },
      head: id === "member" ? { id: "head", name: "법인가" } : null,
    },
  }),
}));

const repair = { id: "repair-1", repair_date: "2026-04-10" };
const customer = { id: "member", name: "고객가" };
const show = (children: ReactNode) =>
  render(
    <MemoryRouter
      initialEntries={["/machines/m1"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {children}
      </QueryClientProvider>
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("정비 이력에서 미수금 확인", () => {
  it("현 소유자의 선수금과 함께 쓰는 장부의 미수금을 나눠서 연결한다", () => {
    show(<ServiceOverview customer={customer} repairs={[repair]} failed={false} showBalances isMachine />);
    expect(screen.getByRole("link", { name: /수리 이력/ })).toHaveAttribute("href", "/machines/m1#repairs");
    expect(screen.getByRole("link", { name: /선수금.*1,300원/ })).toHaveAttribute(
      "href",
      "/customers/member#receivables",
    );
    expect(screen.getByRole("link", { name: /미수금.*96,000원/ })).toHaveAttribute(
      "href",
      "/customers/head#receivables",
    );
  });
  it("미수금 권한이 없으면 요약에 잔액이나 장부 링크가 없다", () => {
    show(<ServiceOverview customer={customer} machines={2} repairs={[]} failed={false} showBalances={false} />);
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.queryByText(/장부|미수금|선수금/)).not.toBeInTheDocument();
  });
  it("버튼을 눌러야 원장을 조회하고 한 건의 청구와 장부 전체를 구별한다", async () => {
    range.mockResolvedValueOnce({
      data: [
        {
          id: "line",
          entry_date: repair.repair_date,
          book: "app",
          customer_id: "head",
          for_customer_id: "member",
          kind: "sale",
          total_amount: 36000,
          item_name: "필터",
        },
      ],
    });
    const edit = vi.fn();
    show(
      <div onClick={edit}>
        <RepairAccountButton repair={repair} />
      </div>,
    );
    expect(from).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "청구·미수금" }));
    const link = await screen.findByRole("link", { name: "법인가 미수금 보기" });
    expect(link).toHaveAttribute("href", "/customers/head#receivables");
    expect(select).toHaveBeenCalledWith(expect.stringMatching(/\bbook\b.*\bentry_date\b/));
    expect(eq).toHaveBeenCalledWith("book", "app");
    expect(eq).toHaveBeenCalledWith("origin_type", "repair");
    expect(eq).toHaveBeenCalledWith("origin_id", repair.id);
    expect(screen.getByText("고객가 청구 · 법인가 대표 장부")).toBeInTheDocument();
    expect(screen.getByText("이 수리 청구액").parentElement).toHaveTextContent("36,000");
    expect(screen.getByText("장부 전체 미수금").parentElement).toHaveTextContent("96,000원");
    fireEvent.click(link);
    expect(edit).not.toHaveBeenCalled();
  });
  it("재고 수리는 숨기고 전환일 전 수리는 예전 원장으로 안내한다", () => {
    show(
      <>
        <RepairAccountButton repair={{ ...repair, stock_repair: true }} />
        <RepairAccountButton repair={{ ...repair, repair_date: "2026-02-28" }} />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "청구·미수금" }));
    expect(screen.getByText(/천년경영 원장/)).toBeInTheDocument();
    expect(from).not.toHaveBeenCalled();
  });
  it("원장 미연결을 완납으로 표시하거나 임의의 장부를 열지 않는다", async () => {
    range.mockResolvedValueOnce({ data: [] });
    show(<RepairAccountButton repair={repair} />);
    fireEvent.click(screen.getByRole("button", { name: "청구·미수금" }));
    expect(await screen.findByText(/원장을 찾지 못했어요/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
