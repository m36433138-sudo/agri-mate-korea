import { describe, expect, it, vi } from "vitest";
import type { AuditEntry } from "./audit";
import { accountLine, groupAudit, stockWhy, type StockMove, type Subject } from "./auditGroups";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

let id = 1000;
const row = (at: string, table_name: string, action: AuditEntry["action"], row_id: string, changed: Record<string, unknown>, user_id: string | null = "u1"): AuditEntry => ({ id: id--, at, table_name, action, row_id, changed, user_id });
const move = (at: string, code: string, qty: number, after: number, kind: string | null, more: Partial<StockMove> = {}): StockMove => ({ id: 1, at, op: "update", branch: "장흥", part_code: code, qty, qty_after: after, kind, reason: null, ref_type: null, ref_id: null, ...more });
const names: Record<string, Subject> = {
  inventoryA: { name: "부품가", code: "AAA-1", branch: "장흥" }, inventoryB: { name: "부품나", code: "BBB-1", branch: "장흥" },
  finance_recordsF: { name: "고객가" }, finance_paymentsP: { name: "고객가" }, repairsR: { name: "고객나", sub: "모델가" },
};
const who = (t: string, i: string | null) => names[t + i];
const T = (m: number) => `2027-01-01T01:${String(m).padStart(2, "0")}:00.123456+00:00`;

describe("변경 기록 묶기", () => {
  it("입금과 따라 바뀐 미수금은 한 칸이고, 입금이 주된 일이다", () => {
    const g = groupAudit([
      row(T(5), "finance_records", "수정", "F", { paid_amount: [3600000, 4122000], is_paid: [false, true] }),
      row(T(5), "finance_payments", "등록", "P", { amount: 522000, is_discount: false }),
    ], [], who);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ title: "입금을 적었어요", subject: { name: "고객가" } });
    expect(g[0].also).toHaveLength(1);
    expect(accountLine(g[0].also[0])).toBe("받은 돈 모두 3,600,000 → 4,122,000원 · 이제 다 받음");
  });
  it("종류가 없는 재고 줄은 손으로 고친 것이고, 잇달아 고친 것은 한 칸으로 모은다", () => {
    const g = groupAudit([
      row(T(50), "inventory", "수정", "A", { quantity: [4, 3] }), row(T(30), "inventory", "수정", "B", { quantity: [13, 14] }),
    ], [move(T(50), "AAA-1", -1, 3, null), move(T(30), "BBB-1", 1, 14, null)], who);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ tone: "hand", title: "재고 수량을 손으로 고쳤어요", at: T(50), until: T(30) });
    expect(g[0].stock.map((s) => s.delta)).toEqual([-1, 1]);
  });
  it("30분 넘게 떨어졌거나 다른 사람이면 모으지 않는다", () => {
    const e = [row(T(50), "inventory", "수정", "A", { quantity: [4, 3] }), row(T(10), "inventory", "수정", "B", { quantity: [3, 2] }), row(T(9), "inventory", "수정", "B", { quantity: [4, 3] }, "u2")];
    expect(groupAudit(e, [], who)).toHaveLength(3);
  });
  it("수리로 빠진 재고는 그 수리의 고객을 보여 주고 손으로 고쳤다고 하지 않는다", () => {
    const g = groupAudit([row(T(5), "inventory", "수정", "A", { quantity: [4, 3] })], [move(T(5), "AAA-1", -1, 3, "수리", { ref_type: "repair", ref_id: "R" })], who)[0];
    expect(g).toMatchObject({ tone: "normal", title: "수리에 부품을 썼어요", subject: { name: "고객나" } });
    expect(stockWhy(g.stock[0].kind, -1)).toBe("수리");
  });
  it("한 저장에서 올렸다 내려 그대로인 부품은 보이지 않고, 바뀐 것은 처음과 끝만 남는다", () => {
    const same = [row(T(5), "inventory", "수정", "A", { quantity: [5, 4] }), row(T(5), "inventory", "수정", "A", { quantity: [4, 5] })];
    expect(groupAudit(same, [], who)).toHaveLength(0);
    const g = groupAudit([row(T(6), "inventory", "수정", "A", { quantity: [5, 2] }), row(T(6), "inventory", "수정", "A", { quantity: [4, 5] })], [], who);
    expect(g[0].stock[0]).toMatchObject({ before: 4, after: 2, delta: -2 });
  });
  it("재고 흐름 기록이 없던 때의 변경은 까닭을 모른다고 본다", () => {
    expect(groupAudit([row("2026-12-01T01:00:00+00:00", "inventory", "수정", "A", { quantity: [4, 3] })], [], who)[0]).toMatchObject({ title: "재고 수량이 바뀌었어요", tone: "normal" });
  });
  it("통장 줄 여러 개를 한 번에 정리하면 줄마다 이름을 붙인다", () => {
    const g = groupAudit([row(T(5), "finance_payments", "등록", "P", { amount: 1 }), row(T(5), "finance_payments", "등록", "Q", { amount: 2 })], [], (t, i) => (i === "Q" ? { name: "고객라" } : who(t, i)))[0];
    expect([...g.names.values()].sort()).toEqual(["고객가", "고객라"]); expect(g.subject).toBeUndefined();
  });
  it("위치만 바꾼 것은 수량을 고쳤다고 하지 않는다", () => {
    expect(groupAudit([row(T(5), "inventory", "수정", "A", { location_main: ["A1", "B1"] })], [], who)[0]).toMatchObject({ title: "부품 위치·단가 등을 고쳤어요", tone: "normal" });
  });
  it("까닭을 고른 손 수정은 까닭을 보여 준다", () => {
    const g = groupAudit([row(T(5), "inventory", "수정", "A", { quantity: [4, 3] })], [move(T(5), "AAA-1", -1, 3, "조정", { reason: "세어 보니 달라요" })], who)[0];
    expect(g.tone).toBe("hand"); expect(g.stock[0].note).toBe("세어 보니 달라요");
  });
});
