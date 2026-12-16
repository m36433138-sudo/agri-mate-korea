import { describe, it, expect } from "vitest";
import { planRepairReceivable, DEFAULT_REPAIR_PAYMENT, REPAIR_PAYMENT_OPTIONS, repairPaymentCheck, repairPaymentProblem } from "./repairBilling";

describe("planRepairReceivable", () => {
  it("완납이면 미수금을 만들지 않는다", () => {
    expect(planRepairReceivable(150000, "paid", 0, "2026-11-13")).toBeNull();
  });
  it("미수면 전액을 30일 뒤 만기로 잡는다", () => {
    expect(planRepairReceivable(150000, "unpaid", 0, "2026-11-13")).toEqual({
      amount: 150000, paidAmount: 0, isPaid: false, dueDate: "2026-12-13",
    });
  });
  it("일부 입금은 입금액을 기록하고 잔액을 남긴다", () => {
    expect(planRepairReceivable(150000, "partial", 50000, "2026-11-13")?.paidAmount).toBe(50000);
  });
  it("일부 입금이 총액 이상이면 미수금이 없다", () => {
    expect(planRepairReceivable(150000, "partial", 200000, "2026-11-13")).toBeNull();
  });
  it("0원 수리는 미수금이 없다", () => {
    expect(planRepairReceivable(0, "unpaid", 0, "2026-11-13")).toBeNull();
  });
});

describe("수리 결제 확인", () => {
  it("기본값은 외상이고 버튼도 외상이 맨 앞", () => {
    expect(DEFAULT_REPAIR_PAYMENT).toBe("unpaid");
    expect(REPAIR_PAYMENT_OPTIONS[0][0]).toBe("unpaid");
  });
  it("외상·무상·0원은 묻지 않는다", () => {
    expect(repairPaymentCheck(150000, "unpaid", 0)).toBeNull();
    expect(repairPaymentCheck(150000, "free", 0)).toBeNull();
    expect(repairPaymentCheck(0, "paid", 0)).toBeNull();
  });
  it("완납은 전액을 받았는지 묻는다", () => {
    expect(repairPaymentCheck(150000, "paid", 0)).toEqual({ kind: "paid", total: 150000, paid: 150000, rest: 0 });
  });
  it("일부 입금은 받은 돈과 남는 외상을 보여 준다", () => {
    expect(repairPaymentCheck(150000, "partial", 50000)).toEqual({ kind: "partial", total: 150000, paid: 50000, rest: 100000 });
  });
  it("일부 입금이 총액 이상이면 완납으로 묻는다", () => {
    expect(repairPaymentCheck(150000, "partial", 200000)?.kind).toBe("paid");
  });
  it("일부 입금인데 금액이 없으면 저장을 막는다", () => {
    expect(repairPaymentProblem(150000, "partial", 0)).toMatch(/받은 금액/);
    expect(repairPaymentProblem(150000, "partial", 30000)).toBeNull();
    expect(repairPaymentProblem(150000, "paid", 0)).toBeNull();
    expect(repairPaymentProblem(0, "partial", 0)).toBeNull();
  });
});
