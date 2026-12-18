import { describe, expect, it } from "vitest";
import { bookOf } from "./diagramBook";
import { serialInRange, seriesLabel } from "./diagramCatalog";
import { brandOf, modelsOf } from "./diagramModelGroup";
import { machineModelChip } from "./repairDiagrams";
import { searchDiagrams } from "./diagramSearch";
import { inventorySearchFilter, jdStockCode, jdVariants } from "./partSearch";
import { matchesInventory } from "./diagramInventory";
import { parsePastedParts, buildPriceRows } from "./priceLookup";

describe("도면집 구분", () => {
  const d = { id: "a", kind: "diagram" as const, title: "Fig.1", manufacturer: "얀마", model_name: "YT490AR / YT5101AR / YT5113AR", sort_order: 1, created_at: "", catalog_edition: "2026" };
  it("기본·변경·자율주행 시리즈를 각각 공유한다", () => {
    const chips = ["", "A", "R", "AR"].flatMap(s => modelsOf(`YT490${s}/5101${s}/5113${s}`));
    expect(new Set(chips).size).toBe(4);
    expect(machineModelChip(chips, "YT5113AR")).toBe(d.model_name);
    expect(machineModelChip(chips.slice(0, 3), "YT490AR")).toBeNull();
    expect(modelsOf("YT4900")).toEqual(["YT4900"]);
    expect(seriesLabel(d.model_name)).toContain("자율주행");
    expect(searchDiagrams([d], "", new Map(), {kind: "diagram", model: chips[0]})).toHaveLength(0);
  });
  it("책을 넘길 때 제조사·판본·제조번호 범위가 다르면 섞지 않는다", () => {
    expect(bookOf([d, {...d, manufacturer: "존디어"}, {...d, catalog_edition: "2025"}, {...d, serial_start: "100", serial_end: "200"}], d)).toEqual([d]);
    expect(brandOf("John Deere")).toBe("존디어");
    expect(searchDiagrams([d], "2026", new Map(), {kind: "diagram", model: "전체"})).toHaveLength(1);
  });
  it("제조번호 범위 양 끝을 포함하고 다른 접두부와 자릿수는 제외한다", () => {
    const range = { serial_start: "JD00001", serial_end: "JD00012" };
    for (const v of ["jd00001", "JD00009", "JD00012"]) expect(serialInRange(v, range)).toBe(true);
    for (const v of ["JD1", "XX00001", "JD00013", "00001", ""]) expect(serialInRange(v, range)).toBe(false);
    expect(serialInRange("JD00005", {})).toBe(false);
  });
});
describe("존디어 재고 별칭", () => {
  it("두 방향으로 품번과 대체번호를 찾고 단순 뒷자리 일치는 배제한다", () => {
    expect(jdVariants("al12345")).toEqual(["AL12345","JD-AL12345"]);
    expect(matchesInventory("AL12345", { part_code: "JD-AL12345", alt_part_code: null })).toBe(true);
    expect(matchesInventory("JD-AL12345", { part_code: "OTHER", alt_part_code: "al12345" })).toBe(true);
    for (const part_code of ["X-AL12345", "JD-AL123456", "JD-AL1234"]) {
      expect(matchesInventory("AL12345", { part_code, alt_part_code: null })).toBe(false);
    }
    expect(inventorySearchFilter("JD-AL12345")).toContain("part_code.ilike.%AL12345%");
    expect(jdVariants("129978-01331")).toEqual(["129978-01331"]);
  });
  it("수리는 같은 품번을 우선하고 JD-만 다른 실제 번호까지 허용한다", () => {
    const rows = [{ part_code: "JD-AL12345" }];
    expect(jdStockCode("AL12345", rows)).toBe("JD-AL12345");
    expect(jdStockCode("AL12345", [...rows, {part_code: "AL12345"}])).toBe("AL12345");
    expect(jdStockCode("AL12345", [{part_code: "JD-AL12345-X"}])).toBe("AL12345");
  });
  it("단가 조회는 JD-가 붙은 재고에서 원번호의 가격을 찾는다", () => {
    const inv = { id: "1", part_code: "JD-AL12345", alt_part_code: null, part_name: "부품", branch: "장흥", quantity: 2, location_main: null, location_sub: null, sales_price: 500, purchase_price: null };
    expect(buildPriceRows(parsePastedParts("AL12345"), [inv], [], [])[0]).toMatchObject({ source: "재고", price: 500 });
  });
});
