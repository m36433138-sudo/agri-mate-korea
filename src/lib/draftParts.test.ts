import { describe, expect, it } from "vitest";
import { leftoverText, leftovers, partsForRepair, uncheckedCount } from "./draftParts";

const p = (name: string, quantity: number, used_qty: number | null, code: string | null = null) => ({ part_code: code, part_name: name, quantity, unit_price: 1000, used_qty });

describe("가져간 부품과 들어간 부품 비교", () => {
  const parts = [p("오일필터", 2, 1, "1A1000-40000"), p("V벨트", 1, 0), p("시일", 3, null), p("볼트", 4, 4)];
  it("수리이력에는 들어간 수량만, 안 쓴 것은 빼고 넘긴다 (확인 전은 다 쓴 것으로)", () => {
    expect(partsForRepair(parts)).toEqual([
      { part_code: "1A1000-40000", part_name: "오일필터", quantity: 1, unit_price: 1000 },
      { part_code: undefined, part_name: "시일", quantity: 3, unit_price: 1000 },
      { part_code: undefined, part_name: "볼트", quantity: 4, unit_price: 1000 },
    ]);
  });
  it("다시 넣을 부품과 확인 전 개수", () => {
    expect(leftovers(parts)).toEqual([{ part_code: "1A1000-40000", part_name: "오일필터", quantity: 1 }, { part_code: null, part_name: "V벨트", quantity: 1 }]);
    expect(leftoverText(parts)).toBe("오일필터(1A1000-40000) 1개, V벨트 1개");
    expect(uncheckedCount(parts)).toBe(1);
  });
});
