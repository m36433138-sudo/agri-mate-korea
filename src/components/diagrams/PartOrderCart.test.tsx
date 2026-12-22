import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const row = (id: string, part_code: string, branch: string, quantity: number, location_main: string | null, alt_part_code: string | null = null) =>
  ({ id, part_code, alt_part_code, part_name: "케이블", part_name_en: null, branch, quantity, location_main, location_sub: null, purchase_price: 7000, sales_price: 9000 });
const tables: Record<string, unknown[]> = {
  inventory: [row("1", "1X7230-51420", "장흥", 0, "J-3", "1X7230-51421"), row("2", "1X7230-51421", "강진", 2, "K-12"), row("3", "1X9100-20010", "장흥", 4, "J-1")],
  part_code_links: [], yanmar_supply_prices: [],
};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => {
  const p: Record<string, unknown> = {};
  for (const m of ["select", "or", "order", "range", "limit", "in", "abortSignal"]) p[m] = () => p;
  p.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables[t] ?? [], error: null }).then(ok);
  return p;
} } }));

import { cart } from "@/lib/partOrderCart";
import PartOrderCartDialog from "./PartOrderCartDialog";

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PartOrderCartDialog open onOpenChange={() => {}} /></QueryClientProvider>);

describe("담은 부품 위치", () => {
  beforeEach(() => { cart.clear(); cart.add({ partCode: "1X9100-20010", partName: "하우징", qty: 2 }); cart.add({ partCode: "1X7230-51420", partName: "케이블", qty: 1 }); });

  it("고르지 않아도 두 창고 위치와 설계 변경 번호가 바로 나온다", async () => {
    show();
    expect(await screen.findByText("J-1")).toBeInTheDocument();
    expect(screen.getByText("K-12")).toBeInTheDocument();
    expect(screen.getByText("새 번호")).toBeInTheDocument();
    expect(screen.getByText(/이 번호는 재고가 없고, 아래 번호로 2개/)).toBeInTheDocument();
    expect(screen.queryByText(/매입/)).toBeNull();
  });
  it("위치 순은 창고별로 모으고, 없는 번호는 비슷한 번호의 위치를 적는다", async () => {
    show();
    await screen.findByText("J-1");
    fireEvent.click(screen.getByRole("button", { name: "위치 순" }));
    expect(screen.getByRole("region", { name: "강진 위치 순" })).toHaveTextContent("K-121X7230-51421");
    expect(screen.getByText("1X7230-51420의 비슷한 번호 · 도면 확인")).toBeInTheDocument();
  });
  it("수량을 고치고 목록에서 뺀다", async () => {
    show();
    await screen.findByText("J-1");
    fireEvent.click(screen.getByRole("button", { name: "1X9100-20010 하나 더" }));
    expect(screen.getByLabelText("1X9100-20010 수량")).toHaveTextContent("3");
    fireEvent.click(screen.getByRole("button", { name: "1X9100-20010 목록에서 빼기" }));
    expect(screen.queryByText("1X9100-20010")).toBeNull();
  });
});
