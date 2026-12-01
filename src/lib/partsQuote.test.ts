import { describe, expect, it } from "vitest";
import { itemsFromRows, itemsPayload, machineChipLabel, oddAmount, partsQuoteTotals, quotePath } from "./partsQuote";
import type { EstimateItem } from "./insuranceEstimate";

describe("부품 견적 줄", () => {
  it("DB 줄을 순서대로 편집 줄로 바꾼다", () => {
    const items = itemsFromRows([
      { id: "b", sort_order: 1, item_type: "공임", part_code: null, part_name: "교체 공임", quantity: "1", unit_price: "30000" },
      { id: "a", sort_order: 0, item_type: "부품", part_code: "1E6680-14200", part_name: "체인", quantity: 2, unit_price: 45000, diagram_id: "d1", diagram_title: "주행 체인" },
      { id: "c", sort_order: 2, item_type: "이상한값", part_code: "", part_name: null, quantity: null, unit_price: null },
    ]);
    expect(items.map((i) => i.key)).toEqual(["a", "b", "c"]);
    expect(items[0]).toMatchObject({ item_type: "부품", quantity: 2, unit_price: 45000, diagram_id: "d1" });
    expect(items[1]).toMatchObject({ item_type: "공임", part_code: "", quantity: 1, unit_price: 30000 });
    expect(items[2]).toMatchObject({ item_type: "부품", part_name: "", quantity: 1, unit_price: 0 });
  });

  it("저장할 때 빈 줄을 빼고 부품번호를 대문자로", () => {
    const items: EstimateItem[] = [
      { key: "1", item_type: "부품", part_code: " 1e6680-14200 ", part_name: " 체인 ", quantity: 2, unit_price: 45000.4 },
      { key: "2", item_type: "부품", part_code: "", part_name: "  ", quantity: 1, unit_price: 0 },
      { key: "3", item_type: "기타", part_code: "", part_name: "", quantity: 1, unit_price: 5000 },
    ];
    expect(itemsPayload(items)).toEqual([
      { item_type: "부품", part_code: "1E6680-14200", part_name: "체인", quantity: 2, unit_price: 45000, diagram_id: null, diagram_title: null, notes: null },
      { item_type: "기타", part_code: "", part_name: "", quantity: 1, unit_price: 5000, diagram_id: null, diagram_title: null, notes: null },
    ]);
  });
});

describe("합계·할인", () => {
  const items: EstimateItem[] = [
    { key: "1", item_type: "부품", part_code: "A", part_name: "a", quantity: 2, unit_price: 45000 },
    { key: "2", item_type: "공임", part_code: "", part_name: "공임", quantity: 1, unit_price: 38450 },
  ];
  it("할인은 합계를 넘지 않는다", () => {
    expect(partsQuoteTotals(items, 450)).toMatchObject({ parts: 90000, labor: 38450, total: 128450, discount: 450, net: 128000 });
    expect(partsQuoteTotals(items, 999999).net).toBe(0);
    expect(partsQuoteTotals(items, -5).discount).toBe(0);
  });
  it("끝전", () => {
    expect(oddAmount(128450)).toBe(450);
    expect(oddAmount(128000)).toBe(0);
    expect(oddAmount(800)).toBe(0);
  });
});

describe("주소·칩", () => {
  it("부품 견적서는 따로 연다", () => {
    expect(quotePath({ id: "x", quote_type: "parts" })).toBe("/quotes/parts/x");
    expect(quotePath({ id: "y", quote_type: "machine" })).toBe("/quotes/y");
    expect(quotePath({ id: "z" })).toBe("/quotes/z");
  });
  it("미확인 제조번호는 칩에 안 쓴다", () => {
    expect(machineChipLabel({ model_name: "YT5113A", serial_number: "TJB14104" })).toBe("YT5113A · TJB14104");
    expect(machineChipLabel({ model_name: "KR5500++", serial_number: "미확인-ab12cd34" })).toBe("KR5500++");
  });
});
