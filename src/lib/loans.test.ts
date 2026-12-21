import { describe, expect, it } from "vitest";
import {
  businessDay, currentRate, emptyEventForm, emptyLoanForm, eventPayload, eventProblems, eventText, formRate, loanAlertMessage, loanFormProblems,
  loanMaturityStage, loanPayload, loanTitle, loanTotals, maturityStatus, monthlyInterest, nextInterestDate, nextRateReset, parseRate,
  scheduledRate, sortLoans, suggestRateDate, tailOf, type LoanEvent, type LoanRow,
} from "./loans";

// 금액·금리는 지어낸 값만 쓴다
const loan = (o: Partial<LoanRow> = {}): LoanRow => ({
  id: "L1", company_id: "C1", lender: "시험은행", lender_office: null, office_phone: null, loan_kind: "운전자금", nickname: null, account_tail: "1234",
  principal: 1000, start_date: "2026-03-18", first_maturity: "2027-03-18", repayment_type: "일시상환", rate_kind: null, rate_reset_months: 6,
  interest_day: 18, interest_cycle_months: 1, pay_account_id: null, collateral: null, memo: null, notify: null, interest_alert: true,
  balance: 1000, maturity_date: "2027-03-18", status: "active", repaid_on: null, created_at: "2026-03-18T00:00:00Z", updated_at: "2026-03-18T00:00:00Z", ...o,
});
const ev = (o: Partial<LoanEvent>): LoanEvent => ({
  id: Math.random().toString(36), loan_id: "L1", kind: "이자", event_date: "2026-04-20", amount: null, base_rate: null, spread: null, applied_rate: null,
  new_maturity: null, memo: null, created_by_name: null, created_at: "2026-01-01T00:00:00Z", ...o,
});

describe("이자 출금일", () => {
  it("주말·공휴일이면 다음 영업일", () => {
    expect(businessDay("2026-10-18")).toBe("2026-10-19"); // 일요일
    expect(businessDay("2027-01-01")).toBe("2027-01-04"); // 신정(금) → 월
    expect(businessDay("2026-12-21")).toBe("2026-12-21");
  });
  it("대출일 다음 예정일부터, 오늘이나 그 뒤 첫 날 (DB loan_next_interest 와 같게)", () => {
    expect(nextInterestDate(18, 1, "2026-03-18", "2026-12-21")).toBe("2027-01-18");
    expect(nextInterestDate(18, 1, "2026-03-18", "2026-10-17")).toBe("2026-10-19");
    // 4/18(토) 예정 → 4/20(월). 4/19 에 보면 아직 4/20
    expect(nextInterestDate(18, 1, "2026-03-18", "2026-04-19")).toBe("2026-04-20");
    // 대출일 당일은 이자일이 아니다
    expect(nextInterestDate(18, 1, "2026-03-18", "2026-03-18")).toBe("2026-04-20");
    // 3달마다
    expect(nextInterestDate(10, 3, "2026-01-10", "2026-02-01")).toBe("2026-04-10");
    // 31일 → 그 달 말일
    expect(nextInterestDate(31, 1, "2026-01-05", "2026-02-02")).toBe("2026-02-02"); // 1/31(토) → 2/2(월)
    expect(nextInterestDate(31, 1, "2026-01-05", "2026-02-03")).toBe("2026-03-03"); // 2/28(토) → 3/1 일·3/2 대체공휴일 → 3/3
    expect(nextInterestDate(null, 1, "2026-01-05", "2026-02-02")).toBeNull();
  });
  it("금리 바뀌는 날 예상: 대출일부터 주기마다", () => {
    expect(nextRateReset("2026-03-20", 6, "2026-12-21")).toBe("2027-03-20");
    expect(nextRateReset("2026-03-20", 6, "2026-09-19")).toBe("2026-09-20");
    expect(nextRateReset("2026-03-20", null, "2026-09-19")).toBeNull();
  });
});

describe("금리", () => {
  const events = [
    ev({ kind: "금리변경", event_date: "2026-03-18", applied_rate: 3, base_rate: 2.5, spread: 0.5 }),
    ev({ kind: "금리변경", event_date: "2026-09-18", applied_rate: 3.5, base_rate: 3, spread: 0.5 }),
    ev({ kind: "금리변경", event_date: "2027-03-18", applied_rate: 3.2 }),
  ];
  it("오늘 적용되는 금리와 앞으로 바뀔 금리", () => {
    expect(currentRate(events, "2026-12-21")).toMatchObject({ applied: 3.5, base: 3, spread: 0.5, since: "2026-09-18" });
    expect(currentRate(events, "2026-05-01")?.applied).toBe(3);
    expect(scheduledRate(events, "2026-12-21")?.applied).toBe(3.2);
    expect(currentRate([], "2026-12-21")).toBeNull();
  });
  it("기준 + 가산은 소수 찌꺼기 없이", () => {
    expect(formRate({ base_rate: "3.63", spread: "0.49", applied_rate: "" })).toBe(4.12);
    expect(formRate({ base_rate: "", spread: "", applied_rate: "4.06%" })).toBe(4.06);
    expect(parseRate("abc")).toBeNull();
    expect(monthlyInterest(1200, 10)).toBe(10);
    expect(monthlyInterest(1200, null)).toBeNull();
  });
  it("금리 바뀜 날짜 제안", () => {
    expect(suggestRateDate({ start_date: "2026-03-20", rate_reset_months: 6 }, "2026-09-01")).toBe("2026-09-20");
    expect(suggestRateDate({ start_date: "2026-03-20", rate_reset_months: 6 }, "2026-12-21")).toBe("2026-12-21");
  });
});

describe("만기", () => {
  it("단계는 DB loan_maturity_stage 와 같게", () => {
    const at = (days: number) => loanMaturityStage("2027-03-18", new Date(Date.parse("2027-03-18T00:00:00Z") - days * 86_400_000).toISOString().slice(0, 10));
    expect(at(91)).toBeNull();
    expect(at(90)).toBe("d90");
    expect(at(61)).toBe("d90");
    expect(at(60)).toBe("d60");
    expect(at(30)).toBe("d30");
    expect(at(14)).toBe("d14");
    expect(at(7)).toBe("d7");
    expect(at(2)).toBe("d7");
    expect(at(1)).toBe("d1");
    expect(at(0)).toBe("d0");
    expect(at(-1)).toBe("late0");
    expect(at(-7)).toBe("late0");
    expect(at(-8)).toBe("late1");
  });
  it("상태 글", () => {
    expect(maturityStatus(loan(), "2026-12-21")).toMatchObject({ tone: "soon", days: 87 });
    expect(maturityStatus(loan(), "2027-03-01").tone).toBe("urgent");
    expect(maturityStatus(loan(), "2027-03-18").tone).toBe("today");
    expect(maturityStatus(loan(), "2027-03-20")).toMatchObject({ tone: "late", title: "만기 2일 지남" });
    expect(maturityStatus(loan({ status: "repaid", repaid_on: "2027-01-02" }), "2027-03-20").tone).toBe("repaid");
  });
});

describe("합계·순서", () => {
  it("갚는 중인 것만 더하고 가장 가까운 만기·이자일", () => {
    const loans = [loan(), loan({ id: "L2", balance: 2400, principal: 2400, maturity_date: "2027-02-01", interest_day: 25 }), loan({ id: "L3", status: "repaid", balance: 0 })];
    const events = [ev({ kind: "금리변경", applied_rate: 12, event_date: "2026-03-18" })];
    const t = loanTotals(loans, events, "2026-12-21");
    expect(t).toMatchObject({ active: 2, repaid: 1, balance: 3400, principal: 3400, monthlyInterest: 10, noRate: 1 });
    expect(t.nearest?.loan.id).toBe("L2");
    expect(t.nextInterest).toMatchObject({ date: "2026-12-28" }); // 12/25 성탄절 → 주말 지나 월요일
    expect(sortLoans(loans).map((l) => l.id)).toEqual(["L2", "L1", "L3"]);
  });
  it("이름과 기록 한 줄", () => {
    expect(loanTitle(loan())).toBe("시험은행 운전자금");
    expect(loanTitle(loan({ nickname: "운전 1" }))).toBe("운전 1");
    expect(eventText(ev({ kind: "상환", amount: 1000 }))).toBe("원금 갚음 · 1,000원");
    expect(eventText(ev({ kind: "금리변경", applied_rate: 4.12, base_rate: 3.63, spread: 0.49 }))).toBe("금리 바뀜 · 4.12% (기준 3.63 + 가산 0.49)");
    expect(eventText(ev({ kind: "만기연장", new_maturity: "2028-03-18" }))).toBe("만기 연장 · 2028.03.18까지");
  });
});

describe("입력", () => {
  const filled = () => ({ ...emptyLoanForm(), company_id: "C1", lender: "시험은행", loan_kind: "운전자금", principal: "1,000", start_date: "2026-03-18", first_maturity: "2027-03-18", base_rate: "3", spread: "0.5" });
  it("빠진 칸을 알려 준다", () => {
    expect(loanFormProblems(emptyLoanForm(), true)).toContain("빌린 사업자를 골라 주세요");
    expect(loanFormProblems(filled(), true)).toEqual([]);
    expect(loanFormProblems({ ...filled(), base_rate: "", spread: "" }, true)).toContain("지금 적용 금리(또는 기준·가산 금리)를 적어 주세요");
    // 고칠 때는 금리를 묻지 않는다 (금리는 기록으로)
    expect(loanFormProblems({ ...filled(), base_rate: "", spread: "" }, false)).toEqual([]);
    expect(loanFormProblems({ ...filled(), first_maturity: "2026-01-01" }, true)).toContain("만기일이 대출일보다 빨라요");
    expect(loanFormProblems({ ...filled(), account_tail: "12" }, true)).toContain("계좌번호는 끝 4자리를 적어 주세요");
  });
  it("계좌번호를 통째로 붙여 넣어도 끝 4자리만 보낸다", () => {
    expect(tailOf("000-0000-0000-12")).toBe("0012");
    const p = loanPayload({ ...filled(), account_tail: "111-2222-3333-44" });
    expect(p.account_tail).toBe("3344");
    expect(JSON.stringify(p)).not.toContain("2222");
    expect(p).toMatchObject({ principal: 1000, applied_rate: 3.5, base_rate: 3, spread: 0.5, rate_since: "2026-03-18" });
    // 고칠 때는 금리를 보내지 않는다
    expect(loanPayload(filled(), "L1")).not.toHaveProperty("applied_rate");
  });
  it("기록 입력", () => {
    const l = loan({ balance: 500 });
    expect(eventProblems({ ...emptyEventForm("상환", "2026-06-01"), amount: "600" }, l)).toContain("남은 대출보다 많이 갚을 수 없어요");
    expect(eventProblems({ ...emptyEventForm("이자", "2026-01-01"), amount: "10" }, l)).toContain("대출일보다 앞선 날짜예요");
    expect(eventProblems({ ...emptyEventForm("만기연장", "2027-03-18"), new_maturity: "2028-03-18" }, l)).toEqual([]);
    expect(eventPayload({ ...emptyEventForm("금리변경", "2026-09-20"), base_rate: "3.63", spread: "0.49" }, "L1")).toMatchObject({ kind: "금리변경", applied_rate: 4.12 });
    expect(eventPayload({ ...emptyEventForm("이자", "2026-09-21"), amount: "1,234" }, "L1")).toMatchObject({ amount: 1234 });
  });
});

describe("알림 글", () => {
  const row = { loan_id: "L1", kind: "maturity" as const, due: "2027-03-18", days: 30, stage: "d30", lender: "시험은행", loan_kind: "운전자금", nickname: null, account_tail: "1234", company_name: "법인가(주)" };
  it("금액 없이 이름·끝 4자리·날짜만", () => {
    const m = loanAlertMessage(row);
    expect(m.title).toBe("대출 만기 D-30");
    expect(m.body).toContain("시험은행 운전자금(…1234)");
    expect(m.body).toContain("3월 18일");
    expect(m.url).toBe("/bank?tab=loan&loan=L1");
    expect(loanAlertMessage({ ...row, kind: "interest", days: 1, stage: "i" }).title).toBe("대출 이자 내일 빠져나가요");
    expect(loanAlertMessage({ ...row, days: -3, stage: "late0" }).title).toBe("대출 만기 3일 지남");
  });
});
