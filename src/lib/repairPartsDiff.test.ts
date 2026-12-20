import { describe, expect, it } from "vitest";
import { samePartRows } from "./repairPartsDiff";

const saved = [
  { part_id: "a", quantity: 2, unit_price: "15000", branch: "장흥" },
  { part_id: "b", quantity: 1, unit_price: 3000, branch: "강진" },
];

describe("samePartRows", () => {
  it("treats the same rows in another order as unchanged", () => {
    expect(samePartRows(saved, [
      { part_id: "b", quantity: "1", unit_price: 3000, branch: "강진" },
      { part_id: "a", quantity: 2, unit_price: 15000, branch: "장흥" },
    ])).toBe(true);
  });
  it("sees quantity, price, branch and row changes", () => {
    expect(samePartRows(saved, [saved[0], { ...saved[1], quantity: 2 }])).toBe(false);
    expect(samePartRows(saved, [saved[0], { ...saved[1], unit_price: 3500 }])).toBe(false);
    expect(samePartRows(saved, [saved[0], { ...saved[1], branch: "장흥" }])).toBe(false);
    expect(samePartRows(saved, [saved[0]])).toBe(false);
    expect(samePartRows(saved, [...saved, { part_id: "c", quantity: 1, unit_price: 0, branch: "장흥" }])).toBe(false);
  });
  it("counts duplicates and new manual rows", () => {
    expect(samePartRows([saved[0], saved[0]], [saved[0], saved[1]])).toBe(false);
    expect(samePartRows(saved, [saved[0], { part_id: "", quantity: 1, unit_price: 3000, branch: "강진" }])).toBe(false);
  });
  it("needs the saved rows to compare", () => {
    expect(samePartRows(undefined, [])).toBe(false);
    expect(samePartRows([], [])).toBe(true);
  });
  it("defaults a missing branch to 장흥 like the editor", () => {
    expect(samePartRows([{ part_id: "a", quantity: 1, unit_price: 1, branch: null }], [{ part_id: "a", quantity: 1, unit_price: 1, branch: "장흥" }])).toBe(true);
  });
});
