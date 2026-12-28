import { describe, expect, it } from "vitest";
import {
  activeSales, costFormFrom, costLines, costTotal, costsPayload, emptyCostForm, filterProfits, groupStockRepairs, monthlyProfit, pct, periodRange,
  profitByClass, profitByKind, profitOf, profitSheetRows, profitTotals, profitView, purchaseHintFor, repairCost, stockRepairSale, stockTotals, stockView,
  NO_REPAIRS, stockRowOf, sumRepairs, type HistoryEvent, type ProfitRow, type StockRepair, type StockRow,
} from "./saleProfit";

const R = (p: Partial<ProfitRow> = {}): ProfitRow => ({
  history_id: "h1", machine_id: "m1", sale_date: "2026-08-10", sale_price: 48_000_000, buyer_id: "c1", buyer_name: "손님 B",
  model_name: "AW7114", manufacturer: "얀마", serial_number: "미확인-ab12cd34", machine_type: "중고기계", classification: "콤바인", entry_date: "2026-05-01",
  purchase_cost: 40_000_000, purchase_hint: 39_000_000, parts_cost: 500_000, labor_cost: 300_000, other_cost: 100_000, memo: null,
  has_costs: true, costs_updated_at: null, ...p,
});

describe("판매 손익 입력", () => {
  it("판매가 − (매입가 + 부품대금 + 공임 + 기타) = 손익", () => {
    const c = { ...emptyCostForm(40_000_000), parts: "500,000", labor: "300000", other: "100000" };
    expect(costTotal(c)).toBe(40_900_000);
    expect(profitOf(48_000_000, costTotal(c))).toEqual({ profit: 7_100_000, rate: 7_100_000 / 48_000_000 });
    expect(pct(7_100_000 / 48_000_000)).toBe("14.8%");
    expect(costsPayload(c)).toEqual({ purchase_cost: 40_000_000, parts_cost: 500_000, labor_cost: 300_000, transport_cost: 0, other_cost: 100_000, memo: null });
  });

  it("운송비와 수리이력(재고 수리) 부품·공임도 원가에 들어간다", () => {
    const c = { ...emptyCostForm(10_000_000), transport: "200000", parts: "100000" };
    const repair = { parts: 600_000, labor: 300_000, count: 2 };
    expect(costTotal(c, repair)).toBe(10_000_000 + 200_000 + 100_000 + 600_000 + 300_000);
    expect(costLines(c, repair)).toMatchObject({ purchase: 10_000_000, parts: 700_000, partsRepair: 600_000, partsExtra: 100_000, labor: 300_000, transport: 200_000 });
    expect(costsPayload({ ...emptyCostForm(null), transport: "150000" })).toMatchObject({ purchase_cost: null, transport_cost: 150_000 });
  });

  it("아무것도 안 적으면 손익을 안 남기고, 매입가만 비우면 null", () => {
    expect(costsPayload(emptyCostForm(null))).toBeNull();
    expect(costsPayload({ ...emptyCostForm(null), labor: "200000" })).toEqual({ purchase_cost: null, parts_cost: 0, labor_cost: 200_000, transport_cost: 0, other_cost: 0, memo: null });
  });

  it("저장된 값 → 입력 칸 (매입가를 안 넣었으면 추정값으로 채움)", () => {
    expect(costFormFrom({ purchase_cost: null, parts_cost: 0, labor_cost: 300_000, transport_cost: 250_000, other_cost: 0, memo: "세척" }, 39_000_000))
      .toEqual({ purchase: "39000000", parts: "", labor: "300000", transport: "250000", other: "", memo: "세척" });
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
    expect(row).toMatchObject({ 판매일: "2026-08-10", 구분: "중고", 기종: "콤바인", 제조번호: "", 판매가: 48_000_000, 매입가: 39_000_000, "매입가 추정": "추정", 손익: 8_100_000, "이익률(%)": 16.9 });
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

describe("재고 수리 → 판매 원가", () => {
  const H = (id: string, event_type: string, event_date: string, created_at = `${event_date}T09:00`): HistoryEvent => ({ id, event_type, event_date, created_at, price: null });
  const Rp = (id: string, repair_date: string, parts: [number, number][] = [], labor = 0): StockRepair => ({
    id, repair_date, repair_content: "정비", labor_cost: labor, repair_parts: parts.map(([quantity, unit_price]) => ({ quantity, unit_price })),
  });

  it("수리 원가 = 수량 × 단가 + 공임", () => {
    expect(repairCost(Rp("r", "2026-03-01", [[2, 15_000], [1, 30_000]], 50_000))).toEqual({ parts: 60_000, labor: 50_000 });
    expect(sumRepairs([Rp("a", "2026-03-01", [[1, 10_000]], 5_000), Rp("b", "2026-03-02", [], 20_000)])).toEqual({ parts: 10_000, labor: 25_000, count: 2 });
  });

  it("수리일과 같거나 뒤인 가장 이른 판매로, 판매 뒤 수리는 재고 원가(null)로", () => {
    const history = [H("s1", "sale", "2026-02-01"), H("t1", "trade_in", "2026-05-01"), H("s2", "sale", "2026-08-01")];
    const on = (repair_date: string) => stockRepairSale(history, { repair_date })?.id ?? null;
    expect(on("2026-01-20")).toBe("s1");
    expect(on("2026-02-01")).toBe("s1");
    expect(on("2026-06-10")).toBe("s2");
    expect(on("2026-09-01")).toBeNull();
    const g = groupStockRepairs(history, [Rp("a", "2026-06-10"), Rp("b", "2026-01-05"), Rp("c", "2026-09-01")]);
    expect(g.get("s1")?.map((r) => r.id)).toEqual(["b"]);
    expect(g.get("s2")?.map((r) => r.id)).toEqual(["a"]);
    expect(g.get(null)?.map((r) => r.id)).toEqual(["c"]);
  });

  it("반납된 판매는 건너뛴다 (수리는 다음 판매로)", () => {
    const history = [H("s1", "sale", "2026-02-01"), H("x", "return", "2026-02-10"), H("s2", "sale", "2026-04-01")];
    expect(stockRepairSale(history, { repair_date: "2026-01-15" })?.id).toBe("s2");
  });

  it("같은 날 팔았다가 다시 들여온 기계: 들여온 뒤 적은 수리는 지금 재고로, 그전에 적은 수리는 그 판매로", () => {
    const at = (t: string) => `2026-12-28T${t}:00.000000+00:00`;
    const history: HistoryEvent[] = [
      { id: "s1", event_type: "sale", event_date: "2026-12-28", created_at: at("01:00"), price: 1 },
      { id: "t1", event_type: "trade_in", event_date: "2026-12-28", created_at: at("01:01"), price: null },
    ];
    expect(stockRepairSale(history, { repair_date: "2026-12-28", created_at: at("09:00") })).toBeNull();
    expect(stockRepairSale(history, { repair_date: "2026-12-28", created_at: at("00:30") })?.id).toBe("s1");
    // 팔기 전날 한 수리를 늦게 적었으면 그 판매 원가다
    expect(stockRepairSale(history, { repair_date: "2026-12-27", created_at: at("09:00") })?.id).toBe("s1");
  });
});

describe("손익·매출 모아 보기", () => {
  it("판매 손익 표: 수리이력·운송비를 원가에, 판매가를 모르면 손익 없음", () => {
    const v = profitView(R({ repair_parts: 400_000, repair_labor: 200_000, repair_count: 1, transport_cost: 300_000, parts_cost: 0, labor_cost: 0, other_cost: 0 }));
    expect(v).toMatchObject({ parts: 400_000, labor: 200_000, transport: 300_000, cost: 40_900_000, profit: 7_100_000, repair: { count: 1 } });
    const imported = profitView(R({ history_id: null, source: "imported", sale_price: null, purchase_cost: null, purchase_hint: 30_000_000, has_costs: false }));
    expect(imported).toMatchObject({ price: null, profit: null, purchase: 30_000_000, estimated: true });
    expect(imported.key).toBe("m:m1:2026-08-10");
    const t = profitTotals([v, imported]);
    expect(t).toMatchObject({ count: 2, sales: 48_000_000, priced: 1, noPrice: 1, imported: 1, profitCount: 1, profit: 7_100_000, profitCost: 40_900_000 });
  });

  it("달마다 (빈 달도, 오늘 뒤 달은 빼고) · 중고/새 기계 · 기종", () => {
    const rows = [
      R({ history_id: "a", sale_date: "2026-01-10" }),
      R({ history_id: "b", sale_date: "2026-03-05", machine_type: "새기계", classification: "농업용트랙터", purchase_cost: null, purchase_hint: null, sale_price: 30_000_000 }),
    ].map(profitView);
    const m = monthlyProfit(rows, "2026-01-01", "2026-12-31", "2026-04-15");
    expect(m.map((x) => [x.key, x.count, x.sales])).toEqual([["2026-01", 1, 48_000_000], ["2026-02", 0, 0], ["2026-03", 1, 30_000_000], ["2026-04", 0, 0]]);
    expect(m[0]).toMatchObject({ profit: 7_100_000, profitCount: 1 });
    expect(m[2]).toMatchObject({ profitCount: 0, rate: null });
    expect(profitByKind(rows).map((g) => [g.label, g.count])).toEqual([["중고", 1], ["새 기계", 1]]);
    expect(profitByClass(rows).map((g) => g.label)).toEqual(["콤바인", "트랙터"]);
  });

  it("재고 원가: 매입가 + 수리 + 운송·기타, 희망가 대비 예상 손익", () => {
    const S = (p: Partial<StockRow>): StockRow => ({
      machine_id: "m", model_name: "YT5113", manufacturer: "얀마", serial_number: null, machine_type: "중고기계", classification: "농업용트랙터", entry_date: "2026-10-01",
      purchase_cost: null, purchase_hint: 20_000_000, parts_cost: 0, labor_cost: 0, transport_cost: 0, other_cost: 0, memo: null, has_costs: false, costs_updated_at: null,
      repair_parts: 0, repair_labor: 0, repair_count: 0, asking_price: null, listing_status: null, ...p,
    });
    const a = stockView(S({ repair_parts: 500_000, repair_labor: 300_000, repair_count: 2, transport_cost: 200_000, asking_price: 25_000_000 }));
    expect(a).toMatchObject({ purchase: 20_000_000, estimated: true, cost: 21_000_000, expected: 4_000_000 });
    const b = stockView(S({ machine_id: "n", purchase_hint: null }));
    expect(b).toMatchObject({ purchase: null, expected: null });
    expect(stockTotals([a, b])).toMatchObject({ count: 2, cost: 21_000_000, missing: 1, asking: 25_000_000, askingCount: 1, expected: 4_000_000, repairs: 800_000 });
  });
});

describe("중고 매물 창 정비·원가", () => {
  const m = { id: "m1", model_name: "YT5113", manufacturer: "얀마", serial_number: null, classification: "농업용트랙터", entry_date: "2026-10-01", purchase_price: 18_000_000 };
  it("넣어 둔 원가 없음: 기계 매입가 + 정비 부품·공임, 판매 가격으로 예상 손익", () => {
    const v = stockView(stockRowOf(m, null, { parts: 609_000, labor: 300_000, count: 2 }, 23_500_000));
    expect(v).toMatchObject({ purchase: 18_000_000, estimated: true, parts: 609_000, labor: 300_000, cost: 18_909_000, expected: 4_591_000 });
  });
  it("원가표의 매입가·운송비·그 밖 부품이 더해지고, 판매 가격이 없으면 예상 손익 없음", () => {
    const sheet = { purchase_cost: 17_500_000, parts_cost: 100_000, labor_cost: 0, transport_cost: 200_000, other_cost: 50_000, memo: "세척" };
    const v = stockView(stockRowOf(m, sheet, { parts: 609_000, labor: 300_000, count: 2 }, null));
    expect(v).toMatchObject({ purchase: 17_500_000, estimated: false, parts: 709_000, transport: 200_000, other: 50_000, cost: 18_759_000, expected: null });
    expect(stockView(stockRowOf({ ...m, purchase_price: null }, null, NO_REPAIRS, 20_000_000))).toMatchObject({ purchase: null, expected: null });
  });
});
