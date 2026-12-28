import { describe, expect, it } from "vitest";
import { balanceHtml, courtSheets, demandHtml } from "./debtDocs";
import { courtDue, freshClaims, inDebtFilter, isQuietHour, limitView, nextDebtStep, smsText, sumOpen, type DebtClaim, type DebtDetail, type DebtEvent, type DebtRow } from "./debtLimits";

const T = "2026-12-28";
const c = (o: Partial<DebtClaim> = {}): DebtClaim => ({ debtor_id: "a", claim_key: "k", claim_on: "2026-01-05", title: "수리", open_amount: 100_000, years: 3, book_until: "2029-01-05", proof_until: "2029-01-05", ...o });
const e = (o: Partial<DebtEvent>): DebtEvent => ({ id: "e", customer_id: "a", kind: "연락", on_date: T, promised_on: null, proof: "없음", claim_keys: null, amount: null, ref_no: null, note: null, by: "직원A", ...o });
const p = { id: "a", name: "고객<가>", phone: "010-0000-0002", address: "전남" };
const d = (o: Partial<DebtDetail> = {}): DebtDetail => ({ today: T, can: true, owed: 100_000, claims: [c()], customer: p, people: [p], events: [], promises: [], payments: [], ...o });
const r = (o: Partial<DebtRow> = {}): DebtRow => ({ id: "a", name: "고객가", phone: null, owed: 1, proof_until: "2029-01-05", weak: 0, unknown: 0, over: 0, oldest: null, contact: null, mail: null, court: null, promise: null, ...o });

describe("못 받은 돈 정리", () => {
  it("시효를 한마디로", () => {
    expect(limitView(c(), T).tone).toBe("ok");
    expect(limitView(c({ proof_until: "2027-03-10" }), T)).toEqual({ text: "2027.03.10까지 · 72일 남음", tone: "soon" });
    expect(limitView(c({ proof_until: "2026-01-01" }), T).tone).toBe("weak");
    expect(limitView(c({ proof_until: "2025-01-01", book_until: "2025-01-01" }), T).tone).toBe("over");
    expect(limitView(c({ proof_until: null, book_until: null }), T).tone).toBe("unknown");
  });
  it("거르기: 증거가 모자란 것과 90일 안이 급한 것", () => {
    expect(inDebtFilter(r({ weak: 5 }), "soon", T)).toBe(true); expect(inDebtFilter(r({ proof_until: "2027-03-01" }), "soon", T)).toBe(true); expect(inDebtFilter(r(), "soon", T)).toBe(false);
    expect(inDebtFilter(r({ proof_until: "2027-06-01" }), "half", T)).toBe(true); expect(inDebtFilter(r({ over: 1, proof_until: null }), "over", T)).toBe(true); expect(inDebtFilter(r({ proof_until: null }), "half", T)).toBe(false);
  });
  it("지난 것 같은 거래는 글과 종이에서 먼저 뺀다", () => { const list = [c(), c({ claim_key: "x", open_amount: 7, book_until: "2020-01-01", proof_until: "2020-01-01" })]; expect(sumOpen(freshClaims(list, T))).toBe(100_000); });
  it("지금 할 일 하나", () => {
    expect(nextDebtStep(d()).step).toBe("contact");
    expect(nextDebtStep(d({ events: [e({})] })).step).toBe("paper");
    expect(nextDebtStep(d({ events: [e({}), e({ kind: "잔액 확인서" })] })).step).toBe("plan");
    expect(nextDebtStep(d({ events: [e({}), e({ kind: "잔액 확인서" })], promises: [{ id: "p", on: "2026-12-01", amount: 1, note: null }] })).step).toBe("mail");
    expect(nextDebtStep(d({ promises: [{ id: "p", on: "2027-01-10", amount: 1, note: null }] })).step).toBe("paper");
    expect(nextDebtStep(d({ claims: [c({ book_until: "2020-01-01", proof_until: "2020-01-01" })] })).step).toBe("look");
  });
  it("내용증명 뒤 6개월 (말일은 맞춘다), 법원에 냈으면 끝", () => {
    const mail = e({ kind: "내용증명", on_date: "2026-08-31" });
    expect(courtDue([mail])).toBe("2027-02-28"); expect(nextDebtStep(d({ events: [mail] })).step).toBe("court"); expect(courtDue([mail, e({ kind: "지급명령 신청", on_date: "2026-10-01" })])).toBeNull();
  });
  it("밤 9시부터 아침 8시까지는 연락하지 않는다", () => { for (const [at, q] of [["2026-12-28T11:59:00Z", false], ["2026-12-28T12:00:00Z", true], ["2026-12-28T22:59:00Z", true], ["2026-12-28T23:00:00Z", false]] as const) expect(isQuietHour(new Date(at)), at).toBe(q); });
  it("문자에는 겁주는 말과 가족·법원 이야기가 없다", () => {
    for (const t of ["soft", "again", "late"] as const) { const s = smsText(t, { name: "고객가", amount: 1_234_000, today: T, company: "법인가(주)", promised: "2026-12-20" }); expect(s).toContain("1,234,000원"); expect(s).not.toMatch(/가족|법적|소송|신용|압류|즉시/); }
  });
  it("종이 두 장은 초안 표시, 이름을 안전하게, 합계가 맞다", () => {
    for (const h of [balanceHtml({ person: p, claims: [c(), c({ claim_on: null, title: "이월", open_amount: 50_000 })], on: T, company: null }), demandHtml({ person: p, claims: [c({ open_amount: 150_000 })], on: T, payBy: "2027-01-15", company: null })]) { expect(h).toContain("초안"); expect(h).toContain("고객&lt;가&gt;"); expect(h).toContain("150,000원"); }
    const s = courtSheets(d({ events: [e({}), e({ customer_id: "b", kind: "내용증명" })] }), p, [c()]); expect(s["안내"][4][1]).toBe(100_000); expect(s["한 일"]).toHaveLength(2);
  });
});
