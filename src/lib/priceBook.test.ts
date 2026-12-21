import { describe, expect, it } from "vitest";
import {
  brandKey, editionChange, editionRank, emptyPriceForm, eok, filterPriceRows, marginOf, modelKey, normalizeRow, ownStockCounts,
  priceFormPayload, priceFormProblems, priceLines, priceSections, sourceNotes, stockGroups, stockSummary, type PriceRow,
} from "./priceBook";

// 숫자는 모두 지어낸 값이에요 (실제 가격표 숫자는 DB 에만 있어요)
const row = (p: Partial<PriceRow>): PriceRow => ({
  id: Math.random().toString(36).slice(2), product_id: null, brand: "얀마", model: "모델A", variant: null, edition: null,
  list_price: null, supply_price: null, cost_price: null, cost_basis: null, stock_qty: null, vat_excluded: null,
  price_note: null, source: null, effective_on: null, sort_order: 0, ...p,
});

describe("marginOf", () => {
  it("참고가 − 원가, 원가가 없으면 공급가", () => {
    expect(marginOf(row({ list_price: 1000, supply_price: 800, cost_price: 700 }))).toEqual({ amount: 300, rate: 0.3, base: "원가" });
    expect(marginOf(row({ list_price: 1000, supply_price: 800 }))).toEqual({ amount: 200, rate: 0.2, base: "공급가" });
  });
  it("참고가나 들여오는 값이 없으면 계산 안 함", () => {
    expect(marginOf(row({ supply_price: 800 }))).toBeNull();
    expect(marginOf(row({ list_price: 1000 }))).toBeNull();
    expect(marginOf(row({ list_price: 0, supply_price: 800 }))).toBeNull();
  });
});

describe("priceLines / editionChange", () => {
  it("같은 모델·구분의 현행기·신형을 한 줄로 묶고 현행기부터 놓는다", () => {
    const rows = [
      row({ model: "모델B", edition: "신형", list_price: 1100, supply_price: 900, sort_order: 2 }),
      row({ model: "모델B", edition: "현행기", list_price: 1000, supply_price: 800, sort_order: 2 }),
      row({ model: "모델A", variant: "광폭", list_price: 500, sort_order: 1 }),
      row({ model: "모델A", variant: "하이러그", list_price: 510, sort_order: 1 }),
    ];
    const lines = priceLines(rows);
    expect(lines.map((l) => `${l.model}/${l.variant ?? ""}`)).toEqual(["모델A/광폭", "모델A/하이러그", "모델B/"]);
    expect(lines[2].rows.map((r) => r.edition)).toEqual(["현행기", "신형"]);
    expect(editionChange(lines[2])).toEqual({ from: "현행기", to: "신형", list: 100, supply: 100, supplyRate: 0.125 });
    expect(editionChange(lines[0])).toBeNull();
  });
  it("연식은 오래된 해부터, 가격 없는 버전(미정)은 증감에서 뺀다", () => {
    expect(editionRank("2025년식")).toBeLessThan(editionRank("2026 / 2027년식"));
    const [l] = priceLines([
      row({ edition: "2026 / 2027년식", price_note: "미정" }),
      row({ edition: "2025년식", supply_price: 100 }),
    ]);
    expect(l.rows.map((r) => r.edition)).toEqual(["2025년식", "2026 / 2027년식"]);
    expect(editionChange(l)).toBeNull();
  });
});

describe("priceSections", () => {
  it("카탈로그 제품 단위로 묶고, 연결 안 된 줄은 모델 이름으로", () => {
    const products = [{ id: "p1", name: "모델A", brand: "얀마" }];
    const secs = priceSections([
      row({ model: "모델A-광폭형", product_id: "p1" }),
      row({ model: "모델A-하이러그형", product_id: "p1" }),
      row({ model: "모델C" }),
    ], products);
    expect(secs.map((s) => [s.title, s.lines.length])).toEqual([["모델A", 2], ["모델C", 1]]);
  });
});

describe("filterPriceRows", () => {
  const rows = [row({ model: "모델A", variant: "광폭" }), row({ brand: "다른회사", model: "모델 Z", edition: "2025년식" })];
  it("제조사와 낱말 모두로 거른다 (띄어쓰기 무시)", () => {
    expect(filterPriceRows(rows, "", "다른회사").map((r) => r.model)).toEqual(["모델 Z"]);
    expect(filterPriceRows(rows, "모델z 2025", null).map((r) => r.model)).toEqual(["모델 Z"]);
    expect(filterPriceRows(rows, "광폭", null).map((r) => r.model)).toEqual(["모델A"]);
  });
});

describe("normalizeRow / sourceNotes", () => {
  it("numeric 문자열을 숫자로, 출처마다 적용일·부가세를 모은다", () => {
    const r = normalizeRow({ id: 1, brand: "얀마", model: "X", list_price: "1200", supply_price: null, stock_qty: "3", sort_order: null });
    expect([r.list_price, r.supply_price, r.stock_qty, r.sort_order]).toEqual([1200, null, 3, 0]);
    expect(sourceNotes([row({ source: "총판 안내", effective_on: "2026-12-01", vat_excluded: true })])).toEqual(["총판 안내 · 2026-12-01 적용 · 부가세 별도"]);
  });
});

describe("priceFormProblems / priceFormPayload", () => {
  it("모델과 가격(또는 비고)이 있어야 하고 금액은 숫자만", () => {
    const f = emptyPriceForm();
    expect(priceFormProblems(f)).toEqual(["모델", "가격이나 비고 중 하나"]);
    expect(priceFormProblems({ ...f, model: "X", supply_price: "12만" })).toEqual(["금액은 숫자로"]);
    expect(priceFormProblems({ ...f, model: "X", price_note: "미정" })).toEqual([]);
  });
  it("쉼표를 지우고 빈 칸은 null", () => {
    const p = priceFormPayload({ ...emptyPriceForm(), model: " X ", supply_price: "1,234,000 원", vat: "excluded", stock_qty: "2" });
    expect(p).toMatchObject({ model: "X", supply_price: 1234000, list_price: null, vat_excluded: true, stock_qty: 2, variant: null });
  });
});

describe("재고 한눈에", () => {
  const rows = [
    row({ brand: "존디어", model: "모델R", edition: "2025년식", supply_price: 100, stock_qty: 1, sort_order: 1 }),
    row({ brand: "존디어", model: "모델R", edition: "2026/2027년식", supply_price: 120, stock_qty: 2, sort_order: 1 }),
    row({ brand: "존디어", model: "모델R", variant: "FPTO", edition: "2026/2027년식", supply_price: 130, stock_qty: 3, sort_order: 1 }),
    row({ brand: "존디어", model: "모델S", edition: "2026/2027년식", price_note: "미정", sort_order: 2 }),
    row({ brand: "존디어", model: "모델T", edition: "2025년식", stock_qty: 4, sort_order: 3 }),
    row({ brand: "얀마", model: "모델A", edition: "현행기", supply_price: 50, sort_order: 0 }),
  ];
  const own = ownStockCounts([
    { manufacturer: "얀마", model_name: "모델a", machine_type: "새기계", purchase_price: "40" },
    { manufacturer: "YANMAR", model_name: "모델 A", machine_type: "새기계", purchase_price: null },
    { manufacturer: "얀마", model_name: "모델A", machine_type: "중고기계", purchase_price: 10 },
    { manufacturer: "얀마", model_name: "모델X", machine_type: "새기계", purchase_price: 1 },
  ]);

  it("제조사·모델 이름은 띄어쓰기·대소문자·영문 표기를 무시하고 맞춘다", () => {
    expect(brandKey("JOHN DEERE")).toBe("존디어");
    expect(brandKey(" Yanmar ")).toBe("얀마");
    expect(modelKey("얀마", "yr06 -f")).toBe(modelKey("YANMAR", "YR06-F"));
  });

  it("우리 재고는 새 기계만, 매입가는 있는 것만 더한다", () => {
    expect(own.get(modelKey("얀마", "모델A"))).toEqual({ qty: 2, purchase: 40, priced: 1 });
    expect(own.get(modelKey("얀마", "모델X"))).toEqual({ qty: 1, purchase: 0, priced: 0 });
  });

  it("모델별로 연식·구분 대수와 공급가 × 대수, 가격 없는 대수는 따로 센다", () => {
    const gs = stockGroups(rows, own);
    expect(gs.map((g) => [g.model, g.qty, g.amount, g.unpricedQty, g.own?.qty ?? 0])).toEqual([
      ["모델A", 0, 0, 0, 2],
      ["모델R", 6, 100 + 240 + 390, 0, 0],
      ["모델T", 4, 0, 4, 0],
    ]);
    expect(gs[1].items.map((i) => [i.variant, i.row.edition, i.qty, i.amount])).toEqual([
      [null, "2025년식", 1, 100], [null, "2026/2027년식", 2, 240], ["FPTO", "2026/2027년식", 3, 390],
    ]);
  });

  it("제조사별 합계: 대수·금액·연식별·우리 재고·가격 미정", () => {
    const [yanmar, deere] = stockSummary(rows, own);
    expect(yanmar).toMatchObject({ brand: "얀마", qty: 0, ownQty: 2, ownPurchase: 40, ownPriced: 1, pending: 0 });
    expect(deere).toMatchObject({ brand: "존디어", qty: 10, amount: 730, unpricedQty: 4, models: 2, ownQty: 0, pending: 2 });
    expect(deere.editions).toEqual([
      { edition: "2025년식", qty: 5, amount: 100 },
      { edition: "2026/2027년식", qty: 5, amount: 630 },
    ]);
  });

  it("억·만 단위로 줄여 쓴다", () => {
    expect(eok(1_234_567_890)).toBe("12억 3,456만원");
    expect(eok(500_000_000)).toBe("5억원");
    expect(eok(35_000)).toBe("3만원");
    expect(eok(900)).toBe("900원");
  });
});
