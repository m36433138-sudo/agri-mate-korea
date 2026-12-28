import { describe, expect, it } from "vitest";
import { billPayload, billProblems, billingState, canPickStatus, emptyBill, needsBilling, nextStep, payPayload, payProblems, type Share } from "./insuranceBilling";

const R = { status: "수리완료" as const, estimate_amount: 3_000_000, claim_amount: null, deductible: 300_000, branch: "장흥", insurance_company_id: "i1", customer_id: "c1" };
const items = [
  { item_type: "부품", part_code: "ab-1", part_name: "부품가", quantity: 2 }, { item_type: "부품", part_code: "AB-1", part_name: "부품가", quantity: "1" },
  { item_type: "공임", part_code: null, part_name: "공임", quantity: 1 }, { item_type: "부품", part_code: "", part_name: "번호 없음", quantity: 1 },
];

describe("보험수리 청구", () => {
  it("청구금액이 없으면 견적에서 자기부담금을 뺀 값, 부품은 번호별로 합친다", () => {
    const f = emptyBill(R, items, "2026-12-28");
    expect([f.insurer, f.customer, f.useParts]).toEqual(["2700000", "300000", false]);
    expect(f.parts).toEqual([{ key: "AB-1", part_code: "AB-1", part_name: "부품가", qty: 3, on: true }]);
    expect(billProblems(f, R, "2026-12-01", "2026-12-28")).toEqual([]);
    expect(billPayload(f, "x")).toEqual({ id: "x", billed_on: "2026-12-28", insurer_amount: 2_700_000, customer_amount: 300_000 });
    expect(billPayload({ ...f, useParts: true }, "x")).toMatchObject({ parts: [{ branch: "장흥", part_code: "AB-1", qty: 3 }] });
  });
  it("보험사·고객이 없거나 전환일 전이면 막고, 장부에 안 올리는 것은 까닭이 있어야 한다", () => {
    const f = emptyBill(R, [], "2026-11-20");
    expect(billProblems(f, { insurance_company_id: null, customer_id: null }, "2026-12-01", "2026-12-28")).toEqual([
      "보험사를 먼저 골라 저장해 주세요", "자기부담금을 적으려면 고객을 먼저 골라 저장해 주세요", "장부 전환일(2026-12-01) 전 청구는 천년경영 기록이에요. 「장부에 안 올려요」를 골라 주세요"]);
    expect(billProblems({ ...f, mode: "skip" }, R, "2026-12-01", "2026-12-28")).toEqual(["장부에 안 올리는 까닭을 적어 주세요"]);
    expect(billPayload({ ...f, mode: "skip", reason: " 천년경영에 이미 적었어요 " }, "x")).toEqual({ id: "x", no_ledger: "천년경영에 이미 적었어요" });
  });
  it("다음 단추와 고를 수 있는 단계", () => {
    expect(nextStep(R)).toEqual({ label: "청구하기", act: "money" });
    expect(nextStep({ ...R, status: "청구완료" })).toEqual({ label: "장부에 청구 올리기", act: "money" });
    expect(nextStep({ ...R, status: "청구완료", billed_on: "2026-12-20" })).toEqual({ label: "받은 돈 적기", act: "money" });
    expect(nextStep({ ...R, status: "청구완료", no_ledger_reason: "천년경영" })).toEqual({ label: "입금완료로 이동", act: "status", status: "입금완료" });
    expect(canPickStatus(R, "청구완료")).toBe(false);
    expect(canPickStatus({ ...R, status: "청구완료" }, "청구완료")).toBe(true);
    expect(canPickStatus({ ...R, status: "청구완료", billed_on: "2026-12-20" }, "수리중")).toBe(false);
    expect(canPickStatus({ ...R, status: "입금완료", billed_on: "2026-12-20" }, "완료")).toBe(true);
    expect(canPickStatus(null, "수리중")).toBe(true);
    expect([needsBilling(R), needsBilling({ ...R, status: "완료" }), needsBilling({ ...R, status: "완료", no_ledger_reason: "천년경영" })]).toEqual([false, true, false]);
    expect(billingState(null)).toBe("none");
  });
  it("받은 돈은 남은 청구액까지만", () => {
    const share: Share = { who: "insurer", customer_id: "i", name: "보험가", billed: 2_700_000, received: 0, discounted: 0, left: 2_700_000, balance: 2_700_000 };
    const f = { who: "insurer" as const, amount: "2,600,000", discount: "100,000", date: "2026-12-28", method: "계좌이체", bank: " 통장가 " };
    expect(payProblems(f, share, "2026-12-28")).toEqual([]);
    expect(payPayload(f, share, "x")).toEqual({ id: "x", who: "insurer", amount: 2_600_000, discount: 100_000, method: "계좌이체", bank_account: "통장가", paid_date: "2026-12-28", expect_left: 2_700_000 });
    expect(payProblems({ ...f, discount: "100,001" }, share, "2026-12-28")).toEqual(["남은 청구액 2,700,000원보다 많아요"]);
    expect(payProblems({ ...f, amount: "", discount: "" }, share, "2026-12-28")).toEqual(["받은 금액을 적어 주세요"]);
  });
});
