import { describe, expect, it } from "vitest";
import { changesOf, compareSummary, fromText, ledgerRows, nextStep, payslipHtml, readCompareTable, readWon, shiftMonth, signed, totalRows, transferRows, type PayDoc, type PayMonth, type Slip, type SlipLine } from "./payroll";

const line = (item_code: string, side: SlipLine["side"], name: string, amount: number, more: Partial<SlipLine> = {}): SlipLine => ({ id: item_code, item_code, seq: 0, side, name, qty: null, unit: null, formula: null, calc_amount: amount, amount, tax_free_amount: 0, fix_reason: null, manual: false, filled: true, ...more });
const slip = (more: Partial<Slip> = {}): Slip => ({
  id: "s1", run_id: "r1", employee_id: "e1", emp_name: "직원A", emp_no: "0001", branch: "장흥", job: "정비", hourly_wage: 10000, monthly_hours: 209, ordinary_pay: 2090000, work_days: 20, real_min: 9600, ot_min: 90, night_min: 0, hol_min: 0, hol_over_min: 0, absent_min: 0, law_pay: 22500, old_pay: 0,
  gross: 2112500, tax_free: 0, deducted: 111000, net: 2001500, company_cost: 100000, memo: null, issued_at: null, issued_how: null, first_viewed_at: null, question: null, question_at: null, answer: null, answered_by_name: null, changed: false, prev: null, prev_net: null, user: true, bank: null,
  lines: [line("base", "지급", "기본급", 2090000), line("ot", "지급", "연장근로수당", 22500), line("np", "공제", "국민연금", 100000), line("itax", "공제", "소득세", 10000), line("ltax", "공제", "지방소득세", 1000), line("np_co", "회사부담", "국민연금(회사)", 100000)], paid: null, compare: null, ...more,
});
const month = (more: Partial<PayMonth> = {}): PayMonth => ({
  company: { id: "c", name: "법인가(주)" }, month: "2026-11", can: true, settings: { first_month: "2026-11", pay_day: 10, pay_month_offset: 1, holiday_shift: "앞", withholding_cycle: "매월", filer: "세무사", ot_basis: "법", account_note: null }, pay_date: "2026-12-10",
  work: { status: "확정", from: null, to: null, by: null, at: null }, no_terms: [], prev_month: null, checks: [], fixes: [], remits: [], log: [], slips: [slip()],
  run: { id: "r1", company_id: "c", pay_month: "2026-11", status: "작성중", basis: "법", pay_date: "2026-12-10", head_count: 1, gross: 2112500, tax_free: 0, deducted: 111000, net: 2001500, company_cost: 100000, rev: 1, confirmed_by_name: null, confirmed_at: null }, ...more,
});
const paid = { on: "2026-12-10", method: "은행", bank: false };

describe("글자와 금액", () => {
  it("빈 금액은 0원이 아니다, 달과 날짜", () => {
    expect([readWon(""), readWon("0"), readWon("1,234원")]).toEqual([null, 0, 1234]);
    expect([signed(5), signed(-1200), signed(0)]).toEqual(["+5원", "−1,200원", "0원"]);
    expect([shiftMonth("2026-12", 1), shiftMonth("2026-01", -1), fromText("2026-07-01")]).toEqual(["2027-01", "2025-12", "2026년 7월 1일부터"]);
  });
});

describe("지난달과 달라진 것", () => {
  it("처음이면 null, 회사 부담은 세지 않고, 없어진 항목도 보인다", () => {
    expect(changesOf(slip())).toBeNull();
    expect(changesOf(slip({ prev: { base: 2090000, ot: 0, np: 100000, itax: 10000, ltax: 1000, np_co: 1, bonus: 50000 } }))).toEqual([{ name: "상여금", diff: -50000 }, { name: "연장근로수당", diff: 22500 }]);
  });
  it("소득세를 아직 안 넣었으면 세금 두 줄은 달라진 것이 아니다", () => {
    const s = slip({ prev: { base: 2090000, ot: 22500, np: 100000, itax: 10000, ltax: 1000 }, lines: slip().lines.map((l) => (l.item_code === "itax" ? { ...l, amount: 0, filled: false } : l.item_code === "ltax" ? { ...l, amount: 0 } : l)) });
    expect(changesOf(s)).toEqual([]);
    expect(changesOf({ ...s, lines: s.lines.map((l) => ({ ...l, filled: true })) })).toHaveLength(2);
  });
});

describe("다음 할 일", () => {
  const done = (more: Partial<PayMonth>) => { const m = month(more); return { ...m, run: { ...m.run!, status: "확정" as const } }; };
  it("하나씩 넘어간다", () => {
    expect(nextStep(month({ settings: null }))).toBe("settings");
    expect(nextStep(month({ work: { status: "아직", from: null, to: null, by: null, at: null } }))).toBe("work");
    expect(nextStep(month({ run: null, slips: [] }))).toBe("prepare");
    expect(nextStep(month({ checks: [{ level: "block", key: "itax", text: "" }, { level: "block", key: "stale", text: "" }] }))).toBe("stale");
    expect(nextStep(month({ checks: [{ level: "block", key: "itax", text: "" }] }))).toBe("blocks");
    expect(nextStep(month({ checks: [{ level: "warn", key: "wc", text: "" }] }))).toBe("confirm");
    expect(nextStep(done({}))).toBe("issue");
    expect(nextStep(done({ slips: [slip({ issued_at: "x" })] }))).toBe("pay");
    expect(nextStep(done({ slips: [slip({ issued_at: "x", paid })] }))).toBe("done");
  });
  it("정정 차액이 남으면 다시 이체, 받을 돈(마이너스)은 이체할 것이 아니다", () => {
    const fix = { run_id: "f", slip_id: "f1", parent: "s1", name: "직원A", reason: "", pay_date: "2026-12-20", net: 5000, issued_at: "x", viewed_at: null, paid: null };
    expect(nextStep(done({ slips: [slip({ issued_at: "x", paid })], fixes: [fix] }))).toBe("pay");
    expect(nextStep(done({ slips: [slip({ issued_at: "x", paid })], fixes: [{ ...fix, net: -5000 }] }))).toBe("done");
  });
});

describe("세무사와 맞춰 보기", () => {
  const people = [{ id: "e1", name: "직원A" }, { id: "e2", name: "직원B" }, { id: "e3", name: "직원C" }, { id: "e4", name: "직원C" }];
  it("머리줄을 찾고, 지방소득세를 소득세로 읽지 않고, 모르는 이름과 동명이인은 넣지 않는다", () => {
    const r = readCompareTable("11월 급여대장\n번호\t성 명\t지방소득세\t소득세\t차인지급액\n1\t직원 A\t1,000\t10,000\t2,001,500\n2\t직원B\t-\t\t100원\n3\t직원C\t1\t1\t1\n4\t직원Z\t1\t1\t1\n합계\t\t1\t1\t1", people);
    expect(r.error).toBeNull();
    expect(r.rows).toEqual([{ employee_id: "e1", name: "직원A", amounts: { ltax: 1000, itax: 10000, net: 2001500 } }, { employee_id: "e2", name: "직원B", amounts: { ltax: 0, net: 100 } }]);
    expect(r.unknown).toEqual(["직원C", "직원Z"]);
    expect(readCompareTable("직원A\t1000", people).error).toMatch(/머리줄/);
  });
  it("소득세만 옮겨 적은 것은 맞춰 본 것이 아니다", () => {
    const sum = (amounts: Record<string, number>) => compareSummary([slip({ compare: { amounts, reason: null } })]);
    expect(sum({ itax: 10000 })).toMatchObject({ filled: 1, full: 0, diffs: 0, ok: false });
    expect(sum({ net: 2001500 }).ok).toBe(true);
    expect(sum({ gross: 2112500, deducted: 111000 }).ok).toBe(true);
    expect(sum({ gross: 2112500, deducted: 111010 })).toMatchObject({ diffs: 1, ok: false });
    expect(compareSummary([]).ok).toBe(false);
  });
});

describe("엑셀", () => {
  it("임금대장은 합계 줄이 맞고, 세무사 합계에는 이름이 없다", () => {
    const m = month({ slips: [slip(), slip({ id: "s2", emp_name: "직원B" })] }), rows = ledgerRows(m), at = rows[0].indexOf("지급 합계");
    expect(rows).toHaveLength(4); expect(rows[3][at]).toBe(4225000); expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
    const t = totalRows(m); expect(JSON.stringify(t)).not.toMatch(/직원[AB]/); expect(t).toContainEqual(["지급", "기본급", 4180000]);
  });
  it("이체 목록은 계좌가 있는 사람만, 계좌는 글자(앞의 0을 지킨다)", () => {
    const rows = transferRows([{ slip_id: "1", name: "직원A", amount: 10, bank: "가나은행", holder: "직원A", number: "0012345" }, { slip_id: "2", name: "직원B", amount: 20, bank: null, holder: null, number: null }], "2026-11");
    expect(rows.slice(1)).toEqual([["가나은행", "0012345", "직원A", 10, "11월 급여"]]);
  });
});

describe("임금명세서 인쇄", () => {
  const doc: PayDoc = {
    id: "s1", kind: "급여", parent_id: null, reason: null, month: "2026-11", pay_date: "2026-12-10", company: "법인가(주)", ceo: null, name: "직원<A>", emp_no: "0001", birth: "1990-01-01", join: "2020-01-01", branch: "장흥", job: "정비", period_from: "2026-10-26", period_to: "2026-11-29",
    hourly: 10000, monthly_hours: 209, ordinary: 2090000, work_days: 20, real_min: 9600, ot_min: 90, night_min: 30, hol_min: 480, hol_over_min: 60, absent_min: 0, gross: 2112500, deducted: 100000, net: 2012500, diff: null, memo: null, issued_at: null, issued_how: null, viewed_at: null, question: null, question_at: null, answer: null, answered_by: null, answered_at: null, corrections: [],
    lines: [{ side: "지급", code: "ot", name: "연장근로수당", qty: 1.5, unit: "시간", formula: "통상시급 10,000원 × 1.5 × 1시간 30분", amount: 22500, tax_free: 0, was: null }, { side: "공제", code: "np", name: "국민연금", qty: null, unit: null, formula: "기준소득월액 × 4.75%", amount: 100000, tax_free: 0, was: null }],
  };
  it("법에서 정한 것이 모두 있다: 이름·생년월일/사번, 지급일, 총액, 항목별 금액, 계산방법, 시간 수, 공제 항목과 총액", () => {
    const h = payslipHtml(doc);
    for (const w of ["1990-01-01", "0001", "2026-12-10", "2,112,500원", "연장근로수당", "1시간 30분", "× 1.5 ×", "국민연금", "기준소득월액", "100,000원", "2,012,500원", "20일", "야간", "휴일(8시간 넘음)"]) expect(h).toContain(w);
    expect(h).toContain("직원&lt;A&gt;"); expect(h).not.toContain("직원<A>");
  });
  it("정정은 고치기 전 금액과 이유, 차액을 보여 준다", () => {
    const h = payslipHtml({ ...doc, kind: "정정", reason: "수당 빠짐", diff: -5000, lines: [{ ...doc.lines[0], was: 20000 }] });
    for (const w of ["정정 임금명세서", "고친 이유: 수당 빠짐", "20,000원", "덜 받는", "5,000원"]) expect(h).toContain(w);
  });
});
