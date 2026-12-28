import { describe, expect, it } from "vitest";
import { byMonth, dueTone, flagsToSave, groupItems, isOpen, questions, ruleIsOn, rulesFor, type TaxCompany, type TaxItem } from "./taxCalendar";

const item = (v: Partial<TaxItem>): TaxItem => ({ id: null, company_id: "a", rule_key: "vat", period_key: "2026h2", title: "2026년 2기 부가세", due_on: "2027-01-25", period_from: null, period_to: null, pay: true, note: null, sure: true, ask: null, alt: false, state: "할 일", amount: null, done_on: null, memo: null, updated_at: null, updated_by_name: null, paid: 0, hint: null, ...v });
const company = (v: Partial<TaxCompany>): TaxCompany => ({ id: "a", name: "법인가(주)", entity_type: "corp", vat_prelim: "모름", withholding: "모름", sincere: null, flags: {}, by: null, at: null, ...v });

describe("세무 달력", () => {
  it("낼 돈이 남은 신고는 끝난 일이 아니다. 돌려받을 신고는 끝났다", () => {
    expect(isOpen(item({ state: "신고됨", amount: 100, paid: 0 }))).toBe(true);
    expect(isOpen(item({ state: "신고됨", amount: 100, paid: 100 }))).toBe(false);
    expect(isOpen(item({ state: "신고됨", amount: -100 }))).toBe(false);
    expect(isOpen(item({ state: "해당 없음" }))).toBe(false);
  });
  it("같은 일은 사업자를 회사 순서로 묶고, 직접 더한 일은 따로 둔다", () => {
    const g = groupItems([item({ company_id: "b" }), item({}), item({ company_id: "b", rule_key: "custom", period_key: "x", title: "2026년 2기 부가세" }), item({ due_on: "2027-01-11", title: "원천세", rule_key: "withholding", state: "냄" })], ["a", "b"]);
    expect(g.map((x) => [x.title, x.items.map((i) => i.company_id), x.open])).toEqual([["원천세", ["a"], 0], ["2026년 2기 부가세", ["a", "b"], 2], ["2026년 2기 부가세", ["b"], 1]]);
    expect(byMonth(g).map(([m, l]) => [m, l.length])).toEqual([["2027-01", 3]]);
  });
  it("법인과 개인이 하는 신고가 다르고, 기본과 다른 것만 저장한다", () => {
    expect(rulesFor({ entity_type: "sole" }).map((r) => r.key)).toEqual(expect.arrayContaining(["sole_income", "vat"]));
    expect(rulesFor({ entity_type: "sole" }).some((r) => r.key.startsWith("corp"))).toBe(false);
    expect(flagsToSave({ vat: true, daily_report: true, corp_mid: false })).toEqual({ daily_report: true, corp_mid: false });
    expect(ruleIsOn({ flags: {} }, "daily_report")).toBe(false);
  });
  it("모르는 것만 묻는다", () => {
    expect(questions([company({})])).toHaveLength(3);
    expect(questions([company({ entity_type: "sole", withholding: "매월", sincere: false })])).toEqual([]);
    expect(questions([company({ flags: { withholding: false } })])).toHaveLength(2);
  });
  it("남은 날", () => {
    expect(dueTone("2027-01-25", "2026-12-28")).toEqual({ text: "28일 남음", tone: "later" });
    expect(dueTone("2027-01-11", "2026-12-28").tone).toBe("soon");
    expect(dueTone("2026-12-28", "2026-12-28").text).toBe("오늘까지");
    expect(dueTone("2026-12-10", "2026-12-28")).toEqual({ text: "18일 지남", tone: "late" });
  });
});
