import { describe, expect, it } from "vitest";
import { draftHasContent, missingDraftParts, repairChip, repairFill, repairLinkState, repairPrepItem, repairsTotal, repairToConfirm, type BoardRepair } from "./stockRepairs";

const rep = (o: Partial<BoardRepair> = {}): BoardRepair => ({ id: "r1", repair_date: "2026-12-28", created_at: "2026-12-28T09:00:00Z", repair_content: "시일 교체", technician: null, labor_cost: 100_000, operating_hours: null, repair_parts: [], ...o });
const part = (part_name: string, part_code: string | null, quantity = 1, used_qty: number | null = null) => ({ part_name, part_code, quantity, unit_price: 0, used_qty });

describe("재고 기계 수리 ↔ 작업현황판", () => {
  it("기사·사용시간만 적힌 임시 수리는 적어 둔 내용으로 안 본다", () => {
    expect(draftHasContent({ technician: "직원가", operating_hours: 606 })).toBe(false);
    expect(draftHasContent({ description: " 시일 " })).toBe(true);
    expect(draftHasContent({ labor_cost: 50_000 })).toBe(true);
    expect(draftHasContent({ part_count: 2 })).toBe(true);
    expect(draftHasContent({ description: "시일", repair_id: "r1", is_finalized: true })).toBe(false);
    expect(draftHasContent(null)).toBe(false);
  });

  it("다른 화면에서 올린 수리도 찾아 확인 전으로 본다", () => {
    expect(repairLinkState([], null)).toBe("none");
    expect(repairLinkState([], { description: "시일" })).toBe("draft");
    expect(repairLinkState([rep()], { technician: "직원가" })).toBe("found");
    expect(repairLinkState([rep()], { repair_id: "r1", is_finalized: true })).toBe("linked");
  });

  it("수리가 끝났는데 확인 전이면 중고만 「수리 기록 확인」을 묻는다", () => {
    const chip = (o: Partial<Parameters<typeof repairChip>[0]>) => repairChip({ state: "found", count: 1, status: "수리완료", used: true, ...o });
    expect(chip({})).toEqual({ label: "수리 기록 확인", ask: true });
    expect(chip({ state: "none", count: 0 })).toEqual({ label: "수리 기록 확인", ask: true });
    expect(chip({ state: "none", count: 0, used: false })).toBeNull();
    expect(chip({ status: "수리중" })).toEqual({ label: "수리 1건", ask: false });
    expect(chip({ state: "linked", count: 2, status: "출고대기" })).toEqual({ label: "수리 2건", ask: false });
    expect(chip({ state: "draft", count: 0, status: "수리중" })).toBeNull();
  });

  it("확인할 수리는 이어 둔 것, 없으면 가장 나중 것", () => {
    const list = [rep({ id: "a", repair_date: "2026-12-01" }), rep({ id: "b" }), rep({ id: "c", created_at: "2026-12-28T10:00:00Z" })];
    expect(repairToConfirm(list)?.id).toBe("c");
    expect(repairToConfirm(list, "a")?.id).toBe("a");
    expect(repairToConfirm([])).toBeNull();
  });

  it("수리이력이 비어 있을 때만 현황판의 기사·시간으로 채운다", () => {
    expect(repairFill(rep(), { technician: "직원가, 직원나", hours: 606 })).toEqual({ technician: "직원가, 직원나", hours: 606 });
    expect(repairFill(rep({ technician: "직원다", operating_hours: 600 }), { technician: "직원가", hours: 606 })).toEqual({ technician: null, hours: null });
    expect(repairFill(rep(), { technician: " ", hours: 0 })).toEqual({ technician: null, hours: null });
  });

  it("적어 둔 부품 가운데 수리 기록에 없는 것만 알려 준다 (안 쓴 부품은 뺀다)", () => {
    const r = rep({ repair_parts: [{ quantity: 1, unit_price: 5000, parts: { part_name: "오일 시일", part_number: "1E1234-56780" } }, { quantity: 1, unit_price: 0, parts: { part_name: "엔진 오일", part_number: null } }] });
    const miss = missingDraftParts([part("시일", "1e1234-56780"), part("엔진오일", null), part("베어링", "24101-062054"), part("볼트", "26106-080202", 2, 0)], r);
    expect(miss.map((p) => p.part_name)).toEqual(["베어링"]);
  });

  it("출고 전 할 일의 정비 칸과 합계", () => {
    expect(repairPrepItem([{ k: "a", label: "점검·정비", done_at: null, done_by: null }, { k: "b", label: "세차", done_at: null, done_by: null }])?.k).toBe("a");
    expect(repairPrepItem([{ k: "a", label: "점검·정비", done_at: "2026-12-28", done_by: "직원가" }])).toBeNull();
    expect(repairsTotal([rep({ repair_parts: [{ quantity: 2, unit_price: 1000 }] }), rep()])).toBe(202_000);
  });
});
