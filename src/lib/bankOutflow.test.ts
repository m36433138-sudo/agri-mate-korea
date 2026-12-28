import { describe, expect, it } from "vitest";
import { BATCH, defaultPeriod, matchLabel, ONE_TAP, suggestionReady, suggestOutflow, TAX_LABELS, type BankAccountRow, type OutflowCandidates, type OutflowOptions } from "./bankReconcile";
import { emptyPiece, outflowCall, outflowProblems, outflowText, pieceOf, pieceProblem, rowsOf, type OutPiece } from "./bankOutflow";

const A = { id: "a1", nickname: "장흥 통장", company_name: "법인가(주)", company_id: "A" } as BankAccountRow;
const B = { id: "b1", nickname: "강진 통장", company_name: "개인상사나", company_id: "B" } as BankAccountRow;
const opts: OutflowOptions = {
  vendors: [{ id: "v1", name: "부품상사바", balance: 99_000, holders: [] }], cards: [{ id: "k1", name: "법인카드1", issuer: "카드사", last4: "1234" }], aliases: [], rules: [],
  loans: [{ id: "l1", name: "운전자금", lender: "은행가", balance: 10_000_000, pay_account_id: "a1", interest_day: 10, monthly: 37_500 }],
  habits: [{ n: "공단", kind: "tax", label: "건강보험", ref: null, hits: 2 }, { n: "관리비", kind: "expense", label: "임대료", ref: null, branch: "장흥", hits: 1 }, { n: "대표가", kind: "owner", label: null, ref: null, hits: 3 }],
};
const none: OutflowCandidates = { payments: [], expenses: [], transfers: [] };
const tx = (counterparty: string, amount = 100_000, tx_date = "2026-12-10", description: string | null = null) => ({ id: "t", amount, counterparty, description, memo: null, bank_account_id: "a1", tx_date });
const top = (t: ReturnType<typeof tx>, c: Partial<OutflowCandidates> = {}) => suggestOutflow(t, opts, { ...none, ...c }, [A, B])[0];

describe("새 종류 추천", () => {
  it("4대보험·세금은 지출이 아니라 세금으로, 지난달분으로", () => {
    for (const [n, l] of [["국민연금공단", "국민연금"], ["건강보험료", "건강보험"], ["근로복지공단", "고용·산재보험"], ["원천세납부", "원천세"], ["자동차세", "지방세"]]) expect(top(tx(n))).toMatchObject({ kind: "tax", label: l });
    expect(top(tx("국민연금공단"))).toMatchObject({ period: "2026-11", score: 86 });
    expect(top(tx("자동차세"))).toMatchObject({ period: "2026-12" });
    expect(top(tx("화재보험"))).toMatchObject({ kind: "expense", category: "보험료" });
  });
  it("그냥 「국세」는 날짜로 짐작만 하고 바로 정리하게 하지 않는다", () => {
    expect(top(tx("국세", 1, "2026-12-10"))).toMatchObject({ label: "원천세" });
    expect(top(tx("국세", 1, "2027-01-25"))).toMatchObject({ label: "부가세", period: "2026-12" });
    expect(top(tx("국세", 1, "2026-12-10")).score).toBeLessThan(ONE_TAP);
  });
  it("월급: 직원 이름이나 「급여」, 15일까지는 지난달분", () => {
    expect(top(tx("직원C", 1, "2026-12-25"), { staff: true })).toMatchObject({ kind: "payroll", period: "2026-12", score: 72 });
    expect(top(tx("직원C급여", 1, "2026-12-05"), { staff: true })).toMatchObject({ kind: "payroll", period: "2026-11", score: 88 });
    expect(defaultPeriod("payroll", "2027-01-10")).toBe("2026-12");
  });
  it("급여·세금 쪽의 낼 돈과 금액이 같으면 맨 앞", () => {
    const targets = [{ source: "payroll", ref: "r1", kind: "payroll" as const, title: "월급", due_on: "2026-12-25" }];
    expect(top(tx("직원C"), { staff: true, targets })).toMatchObject({ target: { ref: "r1" }, score: 94 });
    expect(top(tx("모름"), { targets })!.score).toBeLessThan(ONE_TAP);
  });
  it("대출: 이자만큼이면 이자로, 더 많으면 이자를 적게 한다", () => {
    const i = top(tx("은행가 대출이자", 37_400));
    expect(i).toMatchObject({ kind: "loan", loanId: "l1", interest: 37_400 });
    expect(suggestionReady(i)).toBe(true);
    const both = top(tx("은행가 원리금", 1_037_500));
    expect(both).toMatchObject({ kind: "loan", loanId: "l1", interest: undefined });
    expect(both.score).toBeLessThan(ONE_TAP);
    expect(suggestionReady(both)).toBe(false);
  });
  it("전에 정리한 대로 추천하고, 메모가 필요한 것은 메모를 묻는다", () => {
    expect(top(tx("공단"))).toMatchObject({ kind: "tax", label: "건강보험", reason: "전에 2번 이렇게 정리했어요" });
    expect(top(tx("공단")).score).toBeGreaterThanOrEqual(BATCH);
    expect(top(tx("관리비"))).toMatchObject({ kind: "expense", category: "임대료" });
    expect(suggestionReady(top(tx("대표가")))).toBe(false);
  });
  it("한 달 안의 같은 거래처 매입이 있으면 지출보다 그 매입을 먼저", () => {
    const near = [{ type: "purchase" as const, id: "p1", vendor_id: "v1", vendor: "부품상사바", date: "2026-11-20", amount: 100_000, method: "외상", same: true, expense_ids: ["e1"] }];
    expect(top(tx("부품상사바"), { near })).toMatchObject({ kind: "vendor", vendorId: "v1", score: 90, reason: expect.stringContaining("11월 20일 매입") });
    expect(top(tx("관리비"), { near: [{ ...near[0], type: "expense", method: "계좌이체" }] })).toMatchObject({ kind: "expense", expenseIds: ["e1"] });
  });
  it("어음은 남은 돈이 같을 때", () => {
    expect(top(tx("어음결제"), { bills: [{ id: "b", branch: "장흥", due_on: "2026-12-10" }] })).toMatchObject({ kind: "bill", billId: "b", score: 91 });
  });
});

describe("정리 창의 셈", () => {
  const t = tx("은행가", 1_050_000);
  it("대출은 원금과 이자 두 줄", () => {
    const p: OutPiece = { ...emptyPiece(t, "loan"), loanId: "l1" };
    expect(pieceProblem(p)).toContain("이자가 얼마인지");
    expect(rowsOf({ ...p, interest: "50,000" }, null)).toEqual([{ kind: "loan_principal", loan_id: "l1", amount: 1_000_000, note: null }, { kind: "loan_interest", loan_id: "l1", amount: 50_000, note: null }]);
    expect(rowsOf({ ...p, interest: "0" }, null)).toHaveLength(1);
    expect(pieceProblem({ ...p, interest: "2,000,000" })).toContain("많아요");
  });
  it("나눈 합계가 맞아야 하고, 이체는 나눌 수 없다", () => {
    const a = { ...emptyPiece(t, "tax", 1_000_000), label: "부가세" }, b = { ...emptyPiece(t, "other", 40_000), note: "수수료" };
    expect(outflowProblems(t, [a, b])).toEqual(["10,000원이 남았어요"]);
    expect(outflowProblems(t, [a, { ...b, amount: "50,000" }])).toEqual([]);
    expect(outflowProblems(t, [a, { ...emptyPiece(t, "internal_transfer", 50_000), toAccountId: "b1" }])).toEqual(["통장끼리 옮긴 돈은 다른 돈과 나눌 수 없어요"]);
  });
  it("거래처만이면 예전 함수, 섞이면 새 함수", () => {
    const v = { ...emptyPiece(t, "vendor"), vendorId: "v1" };
    expect(outflowCall(t, [v], {})).toEqual({ rpc: "approve_bank_outflow_vendor", args: { p: { tx_id: "t", note: null, force: false, allocations: [{ vendor_id: "v1", amount: 1_050_000 }] } } });
    expect(outflowCall(t, [v, { ...emptyPiece(t, "expense", 500), category: "세금·수수료" }], { branch: "장흥" })).toMatchObject({ rpc: "approve_bank_outflow_mix", args: { p: { rows: [{ kind: "vendor" }, { kind: "expense", branch: "장흥", vendor: "은행가" }] } } });
    expect(outflowCall(t, [{ ...emptyPiece(t, "internal_transfer"), toAccountId: "b1" }], {}).rpc).toBe("approve_bank_outflow_transfer");
  });
  it("추천을 누르면 그대로 저장할 수 있는 몫이 된다", () => {
    for (const s of [top(tx("국민연금공단")), top(tx("은행가 이자", 37_500)), top(tx("직원C"), { staff: true }), top(tx("카드사 1234"))]) expect(pieceProblem(pieceOf(s, tx("x")))).toBeNull();
    expect(outflowText([pieceOf(top(tx("국민연금공단")), tx("x"))], () => undefined)).toBe("국민연금 2026년 11월분");
  });
  it("이름표", () => {
    const m = (kinds: string[], direction: "in" | "out" = "out") => matchLabel({ match_status: "matched", match_type: direction === "in" ? "other_in" : "other_out", inter_company: false, direction, match_kinds: kinds as never });
    expect([m(["loan_principal", "loan_interest"]), m(["payroll"]), m(["vendor", "expense", "owner"]), m(["advance"], "in"), m([])]).toEqual(["대출 원금·이자", "월급", "거래처 출금 외 2", "맡아 둔 계약금", "나눠 정리함"]);
    expect(TAX_LABELS).toContain("부가세");
  });
});
