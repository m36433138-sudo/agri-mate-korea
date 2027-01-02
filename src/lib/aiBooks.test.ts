import { describe, expect, it } from "vitest";
import { answerPiece, answerReady, bankPrompt, BOOK_CATEGORIES, BOOK_NO_DEDUCT, BOOK_SCREENS, BOOK_TAXES, chunk, expensePrompt, isPrivate, monthChecks, readBank, readExpenses, readWords, sortBank, sortExpenses, trust, type BankFacts, type BankTip, type ExpenseFact } from "./aiBooks";
import { outflowCall } from "./bankOutflow";
import { TAX_LABELS, type BankTxRow, type OutflowSuggestion } from "./bankReconcile";
import { EXPENSE_CATEGORIES, OLD_CATEGORY } from "./expenses";
import { NO_DEDUCT } from "./expenseProof";

const tx = (over: Partial<BankTxRow> = {}) => ({ id: "t1", bank_account_id: "a", direction: "out", amount: 110_000, occurred_at: "2026-12-04T01:00:00Z", tx_date: "2026-12-04", counterparty: "가나생명", description: "인터넷", memo: null, match_status: "pending", ...over }) as BankTxRow;
const facts: BankFacts = {
  loans: [{ id: "L1", name: "은행가 운전자금" }], cards: [], accounts: [{ id: "A1", name: "강진 통장" }],
  rows: [{ id: "t1", date: "2026-12-04", amount: 110_000, party: "가나생명", text: "인터넷", branch: "장흥", vendors: [{ id: "V1", name: "부품상사바" }], invoices: [{ date: "2026-12-01", total: 110_000, same: true, name: "부품상사바" }], spent: ["보험료"] }, { id: "t2", date: "2026-12-05", amount: 5_000, party: null, text: null, branch: null, vendors: null, invoices: null, spent: null }],
};
const ans = (over: object) => ({ label: "보험료예요", kind: "expense", category: "보험료", vendor: null, tax: null, loan: null, all_interest: null, card: null, account: null, note: null, ...over });
const ex = (over: Partial<ExpenseFact> = {}): ExpenseFact => ({ id: "e1", date: "2026-12-05", vendor: "주유소사", text: "경유", category: "유류비", amount: 55_000, vat: 5_000, method: "카드", proof: "카드", ok: null, reason: null, group: "g", tip: null, how: null, ...over });

describe("AI 경리: 목록이 전산과 같다", () => {
  it("분류·세금·공제 까닭·화면 주소", () => {
    expect([...BOOK_CATEGORIES].sort()).toEqual(EXPENSE_CATEGORIES.filter((c) => c !== OLD_CATEGORY && c !== "부품 매입").sort());
    expect(BOOK_TAXES).toEqual(TAX_LABELS); expect(BOOK_NO_DEDUCT).toEqual(NO_DEDUCT);
    for (const s of Object.values(BOOK_SCREENS)) expect(s.to).toMatch(/^\//);
  });
});
describe("AI의 답 읽기", () => {
  it("번호를 진짜 것으로 바꾸고, 목록에 없는 것과 쓸 수 없는 답은 버린다", () => {
    const r = readBank({ rows: [
      { n: 1, say: "보험회사 이름이에요", sure: true, question: "쓸데없는 질문", answers: [ans({}), ans({ label: "부품값이에요", kind: "vendor", category: null, vendor: 1 }), ans({ label: "비용", category: "없는 분류" }), ans({ label: "이체", kind: "internal_transfer", account: 9 })] },
      { n: 1, say: "두 번", sure: true, question: null, answers: [ans({})] }, { n: 7, say: "없는 줄", sure: true, question: null, answers: [ans({})] }, { n: 2, say: "모름", sure: false, question: null, answers: [] },
    ] }, facts);
    expect(r).toHaveLength(2);
    expect(r[1]).toEqual({ id: "t2", tip: { say: "", sure: false, question: null, answers: [] } }); // 답이 없는 줄도 적어 두어 또 묻지 않는다
    expect(r[0]).toMatchObject({ id: "t1", tip: { sure: true, question: null, answers: [{ kind: "expense", category: "보험료" }, { kind: "vendor", vendorId: "V1" }, { kind: "internal_transfer" }] } });
    expect(r[0].tip.answers[2].accountId).toBeUndefined();
    for (const bad of [null, {}, { rows: "x" }, { rows: [null, 3] }]) expect(readBank(bad, facts).every((x) => !x.tip.answers.length)).toBe(true);
  });
  it("묻는 글에는 번호와 참고할 것이 들어간다", () => {
    const t = bankPrompt(facts);
    expect(t).toContain("[1] 2026-12-04 110,000원"); expect(t).toContain("1) 부품상사바"); expect(t).toContain("금액 같음"); expect(t).toContain("[2] 2026-12-05 5,000원 나감 · 받는 곳: 안 찍힘"); expect(t).toContain("등록 카드: 없음");
    expect(expensePrompt([ex(), ex({ vat: 0 })])).toMatch(/물어봐야 함\n.*부가세: 없음/);
  });
  it("지출: 말하지 않은 줄은 괜찮은 것으로, 기름값처럼 꼭 물어야 하는 줄은 남긴다", () => {
    const rows = [ex(), ex({ id: "e2", category: "소모품", ok: true }), ex({ id: "e3", category: "소모품", ok: true })];
    const r = readExpenses({ rows: [{ n: 2, say: "직원이 쓰는 물건이에요", question: null, answers: [{ label: "복리후생으로", category: "복리후생", deductible: null, reason: null }, { label: "까닭 없음", category: null, deductible: false, reason: null }] }] }, rows);
    expect(r.map((x) => [x.id, x.tip.fine])).toEqual([["e2", false], ["e1", false], ["e3", true]]);
    expect(r[0].tip.answers).toEqual([{ label: "복리후생으로", category: "복리후생" }]);
    // 지금과 똑같은 답뿐이면 말할 것이 없다
    expect(readExpenses({ rows: [{ n: 2, say: "", question: null, answers: [{ label: "그대로", category: "소모품", deductible: null, reason: null }] }] }, rows).find((x) => x.id === "e2")?.tip.fine).toBe(true);
  });
  it("말로 적기: 양쪽 금액이 다르거나 없는 계정이면 전표로 쓰지 않는다", () => {
    const codes = new Set(["815", "262"]), line = (side: string, code: string, amount: number) => ({ side, code, partner: null, memo: null, amount });
    const v = (lines: object[], over = {}) => readWords({ kind: "voucher", say: "적었어요", date: "2026-12-31", memo: "전기요금", lines, check: null, ...over }, codes, "2027-01-02");
    expect(v([line("D", "815", 350_000), line("C", "262", 350_000)])).toMatchObject({ kind: "voucher", d: "2026-12-31", lines: [{ s: "D" }, { s: "C" }] });
    expect(v([line("D", "815", 350_000), line("C", "262", 350_000)], { date: "내일" })).toMatchObject({ d: "2027-01-02" });
    for (const bad of [[line("D", "815", 1)], [line("D", "815", 2), line("C", "262", 1)], [line("D", "999", 1), line("C", "262", 1)], [line("D", "815", -1), line("C", "262", -1)]]) expect(v(bad)).toBeNull();
    expect(readWords({ kind: "screen", say: "지출이에요", screen: "expenses" }, codes, "x")).toEqual({ kind: "screen", say: "지출이에요", screen: "expenses" });
    expect(readWords({ kind: "screen", say: "", screen: "http://" }, codes, "x")).toBeNull();
    expect(readWords({ kind: "ask", say: "", question: "얼마예요?", choices: [] }, codes, "x")).toMatchObject({ kind: "ask", choices: [] });
  });
});
describe("출금 묶기", () => {
  const tip = (over: Partial<BankTip> = {}): BankTip => ({ say: "보험회사 이름이에요", sure: true, question: null, answers: [{ label: "보험료예요", kind: "expense", category: "보험료" }], ...over });
  const sort = (t: BankTxRow, tp?: BankTip, c: object = {}, top?: OutflowSuggestion, tried = new Set<string>()) => sortBank([t], () => top, { [t.id]: tp }, { [t.id]: c as never }, tried);
  it("전산 규칙이 먼저, 그다음 AI, 안 본 것은 기다린다", () => {
    expect(sort(tx(), undefined, {}, { kind: "expense", score: 84, title: "통신비 지출", reason: "전에 3번", category: "통신비" }).sure[0]).toMatchObject({ ai: false, piece: { category: "통신비" } });
    expect(sort(tx(), tip()).sure[0]).toMatchObject({ ai: true, title: "보험료예요" });
    expect(sort(tx(), tip({ sure: false, question: "보험료예요?" })).ask[0]).toMatchObject({ question: "보험료예요?", choices: [{ ready: true }] });
    expect(sort(tx()).wait).toHaveLength(1);
    expect(sort(tx(), tip({ sure: false, answers: [] }))).toMatchObject({ wait: [], ask: [{ ai: false }] });
    expect(sort(tx(), undefined, {}, undefined, new Set(["t1"]))).toMatchObject({ wait: [], ask: [{ ai: false }] });
  });
  it("비슷한 기록이 이미 있으면 확실하다고 묶지 않는다", () => {
    const r = sort(tx(), tip(), { near: [{ same: true }] });
    expect(r.sure).toEqual([]); expect(r.ask[0].say).toContain("이미 있어요");
  });
  it("직원·대표·월급은 AI가 아니라 전산이 묻는다", () => {
    expect(isPrivate(tx({ description: "12월 급여" }))).toBe(true); expect(isPrivate(tx())).toBe(false);
    const staff = sort(tx({ counterparty: "직원가" }), undefined, { staff: true });
    expect(staff.wait).toEqual([]); expect(staff.ask[0]).toMatchObject({ ai: false, choices: [{ label: "월급이에요", ready: true }, { ready: false }, { ready: false }] });
    expect(sort(tx(), undefined, { owner: true }).ask[0].choices[0]).toMatchObject({ ready: true, piece: { kind: "owner" } });
  });
  it("답을 누르면 출금 정리와 같은 자료가 만들어진다", () => {
    const t = tx(), call = (a: Parameters<typeof answerPiece>[0]) => outflowCall(t, [answerPiece(a, t)], { branch: "장흥" });
    expect(call({ label: "", kind: "expense", category: "보험료" })).toMatchObject({ rpc: "approve_bank_outflow_mix", args: { p: { tx_id: "t1", rows: [{ kind: "expense", category: "보험료", amount: 110_000, branch: "장흥" }] } } });
    expect(call({ label: "", kind: "loan", loanId: "L1", interest: true }).args.p.rows).toEqual([{ kind: "loan_interest", loan_id: "L1", amount: 110_000, note: null }]);
    expect(call({ label: "", kind: "vendor", vendorId: "V1" })).toMatchObject({ rpc: "approve_bank_outflow_vendor" });
    expect(answerReady({ label: "", kind: "vendor" }, t)).toBe(false); expect(answerReady({ label: "", kind: "loan", interest: true }, t)).toBe(false); expect(answerReady({ label: "", kind: "deposit" }, t)).toBe(false);
    expect(answerReady({ label: "", kind: "tax", tax: "지방세" }, t)).toBe(true);
  });
});
describe("지출 묶기·점검", () => {
  it("같은 영수증의 같은 질문은 한 장, 이미 고른 줄은 끝난 것", () => {
    const t = { say: "", fine: false, question: "무슨 차예요?", answers: [{ label: "트럭", ok: true }] };
    const r = sortExpenses([ex({ tip: t }), ex({ id: "e2", tip: t }), ex({ id: "e3" }), ex({ id: "e4", how: "same", tip: t }), ex({ id: "e5", tip: { say: "", fine: true, question: null, answers: [] } }), ex({ id: "e6", tip: { say: "", fine: false, question: null, answers: [] } })]);
    expect(r.ask).toHaveLength(1); expect(r.ask[0].rows).toHaveLength(2); expect(r.wait.map((x) => x.id)).toEqual(["e3"]); expect(r.fine).toBe(2); expect(r.unsure).toBe(1);
  });
  it("이달 점검: 통장 자료 → 계산서 → 남은 일 차례", () => {
    const f = { today: "2027-01-12", banks: [{ name: "장흥", last: "2026-12-31" }, { name: "강진", last: "2027-01-10" }], invoice: "2026-12-21", waiting: 2, draft: 0, checks: [{ key: "x", label: "정리 안 한 출금", hint: "정리해 주세요", to: "/bank", n: 3 }, { key: "y", label: "", hint: "", to: "", n: 0 }] };
    expect(monthChecks(f).map((c) => c.key)).toEqual(["bank|장흥", "invoice", "x", "waiting"]);
    expect(monthChecks({ ...f, today: "2027-01-05" }).some((c) => c.key === "invoice")).toBe(false);
    expect(monthChecks({ today: "2027-01-12", banks: [], checks: [] })).toEqual([]);
  });
  it("나누기와 믿음", () => { expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]); expect(trust(5, 1)).toBeNull(); expect(trust(18, 2)).toBe(90); });
});
