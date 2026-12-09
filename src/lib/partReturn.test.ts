import { describe, expect, it } from "vitest";
import { returnPreset, returnableParts, slipMoney, type BoughtPart } from "./ledgerSlip";

const bp = (key: string, date: string, code: string, qty: number, branch: "장흥" | "강진" | null = "장흥", price = 10000): BoughtPart =>
  ({ key, date, origin: "part_sale", originId: "s1", code, name: `부품${code}`, qty, price, branch });

describe("부품 반납", () => {
  it("이미 반납한 수량은 최근에 산 줄부터 지운다", () => {
    const out = returnableParts(
      [bp("a", "2026-12-02", "X", 2), bp("b", "2026-12-05", "X", 1), bp("c", "2026-12-03", "Y", 1)],
      [{ code: "X", qty: -2 }],
    );
    // 12/5 줄(1개)을 다 지우고 12/2 줄에서 1개 → 12/2 줄 1개 남음, Y는 그대로
    expect(out.map((b) => [b.key, b.left])).toEqual([["c", 1], ["a", 1]]);
  });

  it("반납한 게 없으면 산 수량 그대로", () => {
    expect(returnableParts([bp("a", "2026-12-02", "X", 3)], []).map((b) => b.left)).toEqual([3]);
  });

  it("고른 부품으로 빼기 줄·창고·메모", () => {
    const p = returnPreset([
      { part: bp("a", "2026-12-02", "X", 2, "강진", 5000), qty: 2 },
      { part: bp("b", "2026-12-05", "Y", 1, "강진"), qty: 1 },
      { part: bp("c", "2026-12-05", "Z", 1, "장흥"), qty: 0 },
    ], "2026-12-09");
    expect(p.branch).toBe("강진");
    expect(p.lines).toEqual([
      { name: "부품X", qty: 2, price: 5000, minus: true, code: "X" },
      { name: "부품Y", qty: 1, price: 10000, minus: true, code: "Y" },
    ]);
    expect(p.memo).toBe("12/2·12/5에 산 부품 반납 (12/9 받음)");
    expect(slipMoney(p.lines.map((l) => ({ qty: String(l.qty), price: String(l.price), minus: l.minus })), "", "").total).toBe(-20000);
  });
});
