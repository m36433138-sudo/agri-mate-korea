import { describe, expect, it } from "vitest";
import { inflowProblems, inPieceProblem, inRowsOf, suggestInflow, type DepositOptions } from "./bankInflow";

const opts: DepositOptions = {
  can: { bank: true, loan: true }, loans: [], vendors: [{ id: "v1", name: "(주)부품상사바", balance: 0 }],
  habits: [{ n: "농업회사", kind: "subsidy", label: null, ref: null, hits: 2 }, { n: "대표가", kind: "owner", label: null, ref: null, hits: 1 }],
};
const go = (depositor_name: string, cand?: Parameters<typeof suggestInflow>[2], raw_text?: string) => suggestInflow({ amount: 500_000, depositor_name, raw_text }, opts, cand);

describe("미수금이 아닌 입금", () => {
  it("이미 적은 입금·계약금이 있으면 그것부터", () => {
    const s = go("고객가", { payments: [{ ids: ["p1", "p2"], customer_id: "c1", customer: "고객가", date: "2026-12-03", amount: 500_000, method: "계좌이체", account: null }], advances: [] });
    expect(s[0]).toMatchObject({ kind: "existing", ready: true, reason: "12월 3일 계좌이체 500,000원" });
    expect(inRowsOf(s[0].piece!)).toEqual([{ kind: "customer", payment_ids: ["p1", "p2"] }]);
  });
  it("전에 정리한 이름, 거래처 이름, 은행 글자로 짐작한다", () => {
    expect(go("농업회사")[0]).toMatchObject({ kind: "subsidy", ready: true, reason: "전에 2번 이렇게 정리했어요" });
    expect(go("부품상사바")[0]).toMatchObject({ kind: "vendor_refund", ready: true, piece: { vendorId: "v1" } });
    for (const [n, k] of [["비씨카드", "card_payout"], ["세무서환급", "tax_refund"], ["손해보험사", "insurance"], ["결산이자", "interest_income"], ["군청", "subsidy"]]) expect(go(n)[0].kind).toBe(k);
    expect(go("대표가")[0]).toMatchObject({ kind: "owner", ready: false });
    expect(go("고객나")).toEqual([]);
  });
  it("이름만으로 모르면 은행이 같이 찍은 적요를 본다: 보조금, 계약금(이름이 같은 고객이 하나면 바로), 대표님 이름", () => {
    expect(go("마바군", undefined, "보조금")[0]).toMatchObject({ kind: "subsidy", ready: true });
    const none = { payments: [], advances: [] };
    expect(go("고객가", { ...none, customers: [{ id: "c1", name: "고객가" }] }, "계약금")[0]).toMatchObject({ kind: "advance", ready: true, piece: { customerId: "c1", purpose: "기계 계약금" } });
    expect(go("고객가", { ...none, customers: [{ id: "c1", name: "고객가" }, { id: "c2", name: "고객가" }] }, "계약금")[0]).toMatchObject({ kind: "advance", ready: false });
    expect(go("대표다", { ...none, owner: true })[0]).toMatchObject({ kind: "owner", ready: false });
  });
  it("빠진 것을 말하고, 나눈 합계를 맞춘다", () => {
    expect(inPieceProblem({ kind: "advance", amount: "100", customerId: "c1" })).toContain("무엇을 위한");
    expect(inflowProblems(500_000, [{ kind: "customer", amount: "400,000", allocations: [{ finance_id: "f", amount: 400_000 }] }, { kind: "advance", amount: "90,000", customerId: "c1", purpose: "더 보낸 돈" }])).toEqual(["10,000원이 남았어요. 남은 돈은 무엇인지 골라 주세요"]);
    expect(inflowProblems(500_000, [{ kind: "customer", amount: "490,000", paymentIds: ["p"] }])[0]).toContain("10,000원이 남았어요");
  });
  it("대출금은 대출을 골라야만 추가대출로 적는다", () => {
    expect(inRowsOf({ kind: "loan_in", amount: "1,000", more: true })).toEqual([{ kind: "loan_in", loan_id: null, more: false, amount: 1000, note: null }]);
  });
});
