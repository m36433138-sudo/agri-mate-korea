import { describe, expect, it } from "vitest";
import {
  activeSales, costFormFrom, costTotal, costsPayload, emptyCostForm, filterProfits, pct, periodRange, profitOf, profitSheetRows, profitTotals,
  profitView, purchaseHintFor, type HistoryEvent, type ProfitRow,
} from "./saleProfit";

const R = (p: Partial<ProfitRow> = {}): ProfitRow => ({
  history_id: "h1", machine_id: "m1", sale_date: "2026-08-10", sale_price: 48_000_000, buyer_id: "c1", buyer_name: "손님 B",
  model_name: "AW7114", manufacturer: "얀마", serial_number: "미확인-ab12cd34", machine_type: "중고기계", classification: "콤바인", entry_date: "2026-05-01",
  purchase_cost: 40_000_000, purchase_hint: 39_000_000, parts_cost: 500_000, labor_cost: 300_000, other_cost: 100_000, memo: null,
  has_costs: true, costs_updated_at: null, ...p,
});

describe("판매 손익 입력", () => {
  it("판매가 − (매입가 + 부품대금 + 공임 + 기타) = 남는 돈", () => {
    const c = { ...emptyCostForm(40_000_000), parts: "500,000", labor: "300000", other: "100000" };
    expect(costTotal(c)).toBe(40_900_000);
    expect(profitOf(48_000_000, costTotal(c))).toEqual({ profit: 7_100_000, rate: 7_100_000 / 48_000_000 });
    expect(pct(7_100_000 / 48_000_000)).toBe("14.8%");
    expect(costsPayload(c)).toEqual({ purchase_cost: 40_000_000, parts_cost: 500_000, labor_cost: 300_000, other_cost: 100_000, memo: null });
  });

  it("아무것도 안 적으면 손익을 안 남기고, 매입가만 비우면 null", () => {
    expect(costsPayload(emptyCostForm(null))).toBeNull();
    expect(costsPayload({ ...emptyCostForm(null), labor: "200000" })).toEqual({ purchase_cost: null, parts_cost: 0, labor_cost: 200_000, other_cost: 0, memo: null });
  });

  it("저장된 값 → 입력 칸 (매입가를 안 넣었으면 추정값으로 채움)", () => {
    expect(costFormFrom({ purchase_cost: null, parts_cost: 0, labor_cost: 300_000, other_cost: 0, memo: "세척" }, 39_000_000))
      .toEqual({ purchase: "39000000", parts: "", labor: "300000", other: "", memo: "세척" });
    expect(costFormFrom(null, 5_000_000).purchase).toBe("5000000");
  });
});

describe("판매 손익 표", () => {
  it("넣은 매입가가 먼저, 없으면 추정, 둘 다 없으면 남는 돈을 못 센다", () => {
    expect(profitView(R())).toMatchObject({ purchase: 40_000_000, estimated: false, cost: 40_900_000, profit: 7_100_000 });
    expect(profitView(R({ purchase_cost: null }))).toMatchObject({ purchase: 39_000_000, estimated: true, profit: 8_100_000 });
    expect(profitView(R({ purchase_cost: null, purchase_hint: null }))).toMatchObject({ purchase: null, profit: null, rate: null });
  });

  it("합계는 매입가를 아는 판매만으로 남는 돈을 센다", () => {
    const rows = [R(), R({ history_id: "h2", purchase_cost: null }), R({ history_id: "h3", purchase_cost: null, purchase_hint: null, sale_price: 10_000_000 })].map(profitView);
    const t = profitTotals(rows);
    expect(t).toMatchObject({ count: 3, sales: 106_000_000, missing: 1, estimated: 1, profit: 15_200_000, profitSales: 96_000_000 });
    expect(t.rate).toBeCloseTo(15_200_000 / 96_000_000);
  });

  it("중고·새 기계·검색", () => {
    const rows = [R(), R({ history_id: "h2", machine_type: "새기계", model_name: "YT5113", buyer_name: "김영수" })].map(profitView);
    expect(filterProfits(rows, "used", "").map((r) => r.history_id)).toEqual(["h1"]);
    expect(filterProfits(rows, "new", "").map((r) => r.history_id)).toEqual(["h2"]);
    expect(filterProfits(rows, "all", "김영").map((r) => r.history_id)).toEqual(["h2"]);
  });

  it("부가세 1기·2기와 달", () => {
    expect(periodRange("h1", "2026-12-03")).toEqual(["2026-01-01", "2026-06-30"]);
    expect(periodRange("h2", "2026-12-03")).toEqual(["2026-07-01", "2026-12-31"]);
    expect(periodRange("lastH2", "2026-12-03")).toEqual(["2025-07-01", "2025-12-31"]);
    expect(periodRange("month", "2026-02-10")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(periodRange("lastMonth", "2026-01-15")).toEqual(["2025-12-01", "2025-12-31"]);
  });

  it("엑셀: 미확인 제조번호는 비우고 추정 표시", () => {
    const [row] = profitSheetRows([profitView(R({ purchase_cost: null }))]);
    expect(row).toMatchObject({ 판매일: "2026-08-10", 구분: "중고", 제조번호: "", 판매가: 48_000_000, 매입가: 39_000_000, "매입가 추정": "추정", "남는 돈": 8_100_000, "이익률(%)": 16.9 });
  });
});

describe("기계 상세 판매마다", () => {
  const H = (id: string, event_type: string, created_at: string, price: number | null = null): HistoryEvent => ({ id, event_type, event_date: created_at.slice(0, 10), created_at, price });

  it("반납된 판매는 빼고 최근 판매 먼저", () => {
    const h = [H("s1", "sale", "2026-03-01T00:00"), H("r1", "return", "2026-03-05T00:00", 1), H("s2", "sale", "2026-06-01T00:00")];
    expect(activeSales(h).map((e) => e.id)).toEqual(["s2"]);
  });

  it("추정 매입가: 그 판매 전 마지막 중고 인수가, 없으면 (그 뒤 일이 없을 때) 기계 매입가", () => {
    const h = [H("t1", "trade_in", "2026-01-10T00:00", 6_000_000), H("s1", "sale", "2026-02-01T00:00", 8_000_000), H("t2", "trade_in", "2026-05-01T00:00", 7_000_000), H("s2", "sale", "2026-06-01T00:00", 9_000_000)];
    expect(purchaseHintFor(h, "s1", 7_000_000)).toBe(6_000_000);
    expect(purchaseHintFor(h, "s2", 7_000_000)).toBe(7_000_000);
    expect(purchaseHintFor([H("s1", "sale", "2026-02-01T00:00")], "s1", 30_000_000)).toBe(30_000_000);
    expect(purchaseHintFor([H("s1", "sale", "2026-02-01T00:00"), H("s2", "sale", "2026-03-01T00:00")], "s1", 30_000_000)).toBeNull();
  });
});
