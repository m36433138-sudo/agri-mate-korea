import { describe, expect, it } from "vitest";
import { ledgerTotals, normalizeRow } from "./stockLedger";
import { avgCostOf, avgCostText, basisShort, pickBranchOf, stockBranchOf, stockNotes, stockSub } from "./stockView";

describe("재고 수불부 화면 글", () => {
  it("회계 장부의 지점 값에서 공통과 빈 값은 전체로 읽는다", () => {
    expect(stockBranchOf("")).toBe("all");
    expect(stockBranchOf("none")).toBe("all");
    expect(stockBranchOf(null)).toBe("all");
    expect(stockBranchOf("강진")).toBe("강진");
    expect(pickBranchOf("all")).toBe("");
    expect(pickBranchOf("장흥")).toBe("장흥");
  });
  it("모르는 단가는 0 이 아니라 빈 값과 「단가 모름」", () => {
    expect(avgCostOf({ avg_cost: 0, close_qty: 3 })).toBeNull();
    expect(avgCostText({ avg_cost: null, close_qty: 3 })).toBe("단가 모름");
    expect(avgCostText({ avg_cost: null, close_qty: 0 })).toBe("");
    expect(avgCostOf({ avg_cost: 1200, close_qty: 3 })).toBe(1200);
    expect(avgCostText({ avg_cost: 1200, close_qty: 3 })).toBe("");
    expect([basisShort("공급가"), basisShort("포함"), basisShort("섞임"), basisShort(null)]).toEqual(["공급가", "포함", "섞임", "모름"]);
  });
  it("인쇄 머리글은 지점, 보기, 찾는 말", () => {
    expect(stockSub("all", "moved", "")).toBe("지점 전체 · 들고 난 부품");
    expect(stockSub("강진", "negative", " 벨트 ")).toBe("지점 강진 · 재고 마이너스 · 찾는 말 「벨트」");
  });
  it("인쇄 아래 글은 화면의 경고를 그대로 옮긴다", () => {
    const rows = [normalizeRow({ branch: "장흥", part_code: "A", close_qty: 2, close_amt: 0, avg_cost: null }), normalizeRow({ branch: "장흥", part_code: "B", close_qty: -1, avg_cost: 100, basis: "공급가", mach_qty: 1 })];
    const notes = stockNotes(ledgerTotals(rows), { notice: "수불 기록은 2026-12-21부터 있어요.", mismatch: 2, shown: 2, all: 5 });
    expect(notes[0]).toContain("5품목 가운데 고른 2품목");
    expect(notes).toContain("수불 기록은 2026-12-21부터 있어요.");
    expect(notes.some((s) => s.includes("0원으로 잡힌 부품이 1개"))).toBe(true);
    expect(notes.some((s) => s.includes("마이너스인 부품이 1개"))).toBe(true);
    expect(notes.some((s) => s.includes("재고 기계"))).toBe(true);
    expect(notes.some((s) => s.includes("다른 칸이 2개"))).toBe(true);
    const clean = stockNotes(ledgerTotals([]), { shown: 0, all: 0 });
    expect(clean).toHaveLength(1);
  });
});
