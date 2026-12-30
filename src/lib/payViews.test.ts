import { describe, expect, it } from "vitest";
import type { PayMonth, Remit, Slip, SlipLine } from "./payroll";
import { daysUntil, paySteps, remitAmount, remitDiff, remitFoot, remitState, runFoot, runRow, slipState } from "./payViews";

// 금액은 모두 꾸민 숫자
const line = (item_code: string, side: SlipLine["side"], amount: number): SlipLine => ({ id: item_code, item_code, seq: 0, side, name: item_code, qty: null, unit: null, formula: null, calc_amount: amount, amount, tax_free_amount: 0, fix_reason: null, manual: false, filled: true });
const slip = (more: Partial<Slip> = {}): Slip => ({
  id: "s1", run_id: "r1", employee_id: "e1", emp_name: "직원A", emp_no: "0001", branch: "장흥", job: "정비", hourly_wage: 100, monthly_hours: 209, ordinary_pay: 20900, work_days: 20, real_min: 9600, ot_min: 0, night_min: 0, hol_min: 0, hol_over_min: 0, absent_min: 0, law_pay: 0, old_pay: 0,
  gross: 1000, tax_free: 0, deducted: 175, net: 825, company_cost: 40, memo: null, issued_at: null, issued_how: null, first_viewed_at: null, question: null, question_at: null, answer: null, answered_by_name: null, changed: false, prev: null, prev_net: null, user: true, bank: null,
  lines: [line("base", "지급", 1000), line("np", "공제", 40), line("hi", "공제", 30), line("ltc", "공제", 5), line("ei", "공제", 10), line("itax", "공제", 50), line("ltax", "공제", 5), line("union", "공제", 35), line("np_co", "회사부담", 40)], paid: null, compare: null, ...more,
});
const month = (more: Partial<PayMonth> = {}): PayMonth => ({
  company: { id: "c", name: "법인가(주)" }, month: "2026-11", can: true, settings: { first_month: "2026-11", pay_day: 10, pay_month_offset: 1, holiday_shift: "앞", withholding_cycle: "매월", filer: "세무사", ot_basis: "법", account_note: null }, pay_date: "2026-12-10",
  work: { status: "확정", from: null, to: null, by: null, at: null }, no_terms: [], prev_month: null, checks: [], fixes: [], remits: [], log: [], slips: [slip()],
  run: { id: "r1", company_id: "c", pay_month: "2026-11", status: "작성중", basis: "법", pay_date: "2026-12-10", head_count: 1, gross: 1000, tax_free: 0, deducted: 175, net: 825, company_cost: 40, rev: 1, confirmed_by_name: null, confirmed_at: null }, ...more,
});
const remit = (more: Partial<Remit> = {}): Remit => ({ id: "m1", kind: "국민연금", base_month: "2026-11", due_on: "2026-12-10", employee_part: 40, company_part: 40, billed: null, diff_note: null, paid_on: null, paid_amount: null, bank: false, ...more });
const states = (m: PayMonth) => paySteps(m).map((s) => s.state[0]).join("");

describe("급여 다섯 단계", () => {
  it("늘 근태 확정 → 급여대장 → 명세서 → 지급 → 납부 순서", () => {
    expect(paySteps(month()).map((s) => s.label)).toEqual(["근태 확정", "급여대장", "명세서", "지급", "납부"]);
    expect(paySteps(month()).map((s) => s.tab)).toEqual(["work", undefined, undefined, undefined, "remits"]);
  });
  it("지금 할 일 앞은 끝남, 뒤는 아직", () => {
    expect(states(month({ settings: null }))).toBe("ntttt");
    expect(states(month({ work: { status: "아직", from: null, to: null, by: null, at: null } }))).toBe("ntttt");
    expect(states(month({ run: null, slips: [] }))).toBe("dnttt");
    expect(states(month())).toBe("dnttt");
    const fixed = { ...month().run!, status: "확정" as const };
    expect(states(month({ run: fixed }))).toBe("ddntt");
    expect(states(month({ run: fixed, slips: [slip({ issued_at: "2026-12-01T00:00:00Z" })] }))).toBe("dddnt");
    const sent = slip({ issued_at: "2026-12-01T00:00:00Z", paid: { on: "2026-12-10", method: "은행", bank: false } });
    expect(states(month({ run: fixed, slips: [sent], remits: [remit()] }))).toBe("ddddn");
    expect(states(month({ run: fixed, slips: [sent], remits: [remit({ paid_on: "2026-12-10" })] }))).toBe("ddddd");
  });
});

describe("급여대장 표의 줄", () => {
  it("공제는 4대 보험 + 세금 + 그 밖 = 공제 합계, 회사 부담은 세지 않는다", () => {
    const r = runRow(slip());
    expect(r).toEqual({ insure: 85, tax: 55, etc: 35 });
    expect(r.insure + r.tax + r.etc).toBe(slip().deducted);
    expect(runFoot([slip(), slip()])).toEqual({ insure: 170, tax: 110, etc: 70 });
  });
  it("명세서와 이체 상태", () => {
    expect(slipState(slip())).toBe("");
    expect(slipState(slip({ issued_at: "x" }))).toBe("안 봄 · 이체 전");
    expect(slipState(slip({ issued_at: "x", issued_how: "종이" }))).toBe("받음 · 이체 전");
    expect(slipState(slip({ issued_at: "x", first_viewed_at: "y", paid: { on: "2026-12-10", method: "은행", bank: false } }))).toBe("받음 · 보냄");
    expect(slipState(slip({ issued_at: "x", first_viewed_at: "y", net: 0 }))).toBe("받음");
  });
});

describe("세금·보험 표의 줄", () => {
  it("고지서 금액이 있으면 그것이 낼 돈, 없으면 차이는 모름(null)", () => {
    expect(remitAmount(remit())).toBe(80);
    expect(remitDiff(remit())).toBeNull();
    expect(remitAmount(remit({ billed: 90 }))).toBe(90);
    expect(remitDiff(remit({ billed: 90 }))).toBe(10);
    expect(remitDiff(remit({ billed: 80 }))).toBe(0);
  });
  it("기한 글과 색", () => {
    expect(daysUntil("2026-12-10", "2026-12-03")).toBe(7);
    expect(remitState(remit(), "2026-12-01")).toEqual({ text: "12월 10일까지", tone: "gray" });
    expect(remitState(remit(), "2026-12-03")).toEqual({ text: "12월 10일까지", tone: "amber" });
    expect(remitState(remit(), "2026-12-10")).toEqual({ text: "오늘까지", tone: "amber" });
    expect(remitState(remit(), "2026-12-12")).toEqual({ text: "2일 지남", tone: "red" });
    expect(remitState(remit({ paid_on: "2026-12-09" }), "2026-12-12")).toEqual({ text: "12월 9일 냄", tone: "green" });
  });
  it("합계와 남은 돈", () => {
    expect(remitFoot([remit(), remit({ id: "m2", billed: 100, paid_on: "2026-12-09" })])).toEqual({ employee: 80, company: 80, amount: 180, left: 80 });
  });
});
