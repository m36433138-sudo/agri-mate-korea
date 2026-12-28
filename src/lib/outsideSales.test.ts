import { describe, expect, it } from "vitest";
import { assignLines, assignPayload, assignProblems, asksPaid, emptyAssign, outsideLink, outsideTotals, type AssignTarget, type OutsideRow } from "./outsideSales";

const t = (p: Partial<AssignTarget> = {}): AssignTarget => ({ kind: "machine", id: "h1", machineId: "m1", title: "YT", date: "2026-12-02", amount: 1_000_000, walkin: false, ...p });
const row = (p: Partial<OutsideRow>): OutsideRow => ({ kind: "part_sale", id: "s1", sale_date: "2026-12-02", branch: "장흥", label: "볼트", buyer: null, amount: 1000, state: "outside", why: "고객 없음", machine_id: null, suggest_id: null, suggest_name: null, method: null, ...p });

describe("장부에 안 들어간 거래", () => {
  it("장부에 없는 것과 현장 손님 장부에 있는 것을 따로 센다", () => {
    expect(outsideTotals([row({}), row({ amount: 2000 }), row({ state: "walkin", amount: 500 })])).toEqual({ outside: { n: 2, amount: 3000 }, walkin: { n: 1, amount: 500 } });
  });
  it("종류마다 여는 화면", () => {
    expect(outsideLink(row({ kind: "insurance", id: "i1" }))).toBe("/insurance-repairs?bill=i1");
    expect(outsideLink(row({ kind: "repair", id: "r1", machine_id: "m1" }))).toBe("/machines/m1#repair-r1");
  });
});

describe("구매자 정하기", () => {
  it("장부에 없던 판매를 고객에게 이으면 다 받았는지 외상인지 꼭 묻는다", () => {
    const f = { ...emptyAssign(t()), customerId: "c1" };
    expect(assignProblems(t(), f, false)).toEqual(["돈을 그 자리에서 다 받았는지, 외상인지 골라 주세요"]);
    expect(assignPayload(t(), { ...f, paid: "unpaid" }, "c1", false)).toEqual({ kind: "machine", id: "h1", machine_id: "m1", to: "customer", customer_id: "c1", paid: false });
  });
  it("현장 손님 장부에 있던 것과 전환일 전 판매는 안 묻는다", () => {
    const f = { ...emptyAssign(t()), customerId: "c1" };
    expect(asksPaid(t({ walkin: true }), f, false)).toBe(false);
    expect(assignProblems(t(), f, true)).toEqual([]);
    expect(assignPayload(t(), f, "c1", true)).not.toHaveProperty("paid");
  });
  it("현장 손님 장부에 넣으려면 지점과 받은 방법이 있어야 한다", () => {
    const f = { ...emptyAssign(t()), to: "walkin" as const };
    expect(assignProblems(t(), f, false)).toHaveLength(2);
    expect(assignProblems(t({ kind: "part_sale" }), { ...f, method: "현금" }, false)).toEqual([]);
    expect(assignProblems(t(), { ...f, branch: "장흥", method: "현금" }, true)).toEqual(["장부 전환일 전 판매는 천년경영 기록이라 현장 손님 장부에 안 넣어요"]);
  });
  it("미리 보기 글: 잔액이 어떻게 바뀌는지, 안 바뀌면 까닭을 말한다", () => {
    const r = { move_id: null, posted: true, why: null, amount: 1000, customer: "고객가", before: 0, after: 1000 };
    expect(assignLines({ to: "customer" }, r)[1]).toBe("잔액 0원 → 1,000원");
    expect(assignLines({ to: "customer" }, { ...r, after: 0 })[1]).toBe("잔액은 그대로 0원이에요.");
    expect(assignLines({ to: "customer" }, { ...r, posted: false, why: "before_switch" })[1]).toContain("전환일 전");
    expect(assignLines({ to: "walkin" }, r)[0]).toContain("0원");
  });
});
