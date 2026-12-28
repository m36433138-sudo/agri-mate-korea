import { describe, expect, it } from "vitest";
import { FROM_START, betweenNet, cellKey, cellOf, nextRule, rowsToSave, ruleOn, splitRows, type BetweenRow, type CompanyRule, type RulesBoard } from "./companyRules";

const companies = [{ id: "a", name: "법인가(주)", entity_type: "corp" }, { id: "b", name: "법인나(주)", entity_type: "corp" }];
const rule = (scope: string, branch: CompanyRule["branch"], company_id: string, valid_from = FROM_START): CompanyRule => ({ scope, branch, company_id, valid_from, by: "관리자A" });
const board = (rules: CompanyRule[], suggest: RulesBoard["suggest"] = []): RulesBoard => ({ companies, rules, suggest, closed_through: null });

describe("어느 사업자 일인가 표", () => {
  it("그 지점 규칙이 먼저, 없으면 모든 지점. 시작일이 지난 것 가운데 가장 늦은 것", () => {
    const r = [rule("수리", null, "a"), rule("수리", "강진", "b", "2026-08-01"), rule("수리", "강진", "a", "2027-01-01")];
    expect(ruleOn(r, "수리", "장흥", "2026-12-28")?.company_id).toBe("a");
    expect(ruleOn(r, "수리", "강진", "2026-07-31")?.company_id).toBe("a");
    expect(ruleOn(r, "수리", "강진", "2026-12-28")?.company_id).toBe("b");
    expect(nextRule(r, "수리", "강진", "2026-12-28")).toMatchObject({ company_id: "a", valid_from: "2027-01-01" });
    expect(ruleOn(r, "매입", "강진", "2026-12-28")).toBeNull();
  });
  it("규칙이 없으면 추천을 채우고, 추천도 저장할 칸에 들어간다", () => {
    const b = board([], [{ scope: "지출", branch: "장흥", company_id: "a", n: 5, total: 6, why: "통장" }]);
    expect(cellOf(b, "지출", "장흥", "2026-12-28")).toEqual({ company: "a", from: "suggest", why: "통장 6건 중 5건" });
    expect(cellOf(b, "지출", "강진", "2026-12-28").from).toBe("none");
    expect(rowsToSave(b, { [cellKey("지출", "장흥")]: "a", [cellKey("지출", "강진")]: null }, "2026-12-28")).toEqual([{ scope: "지출", branch: "장흥", company_id: "a", from: FROM_START }]);
  });
  it("바뀐 칸만 저장하고, 지금 규칙이 시작한 날을 그대로 쓴다", () => {
    const b = board([rule("수리", "장흥", "a"), rule("수리", "강진", "b", "2026-08-01")]);
    expect(rowsToSave(b, { [cellKey("수리", "장흥")]: "a", [cellKey("수리", "강진")]: "a" }, "2026-12-28")).toEqual([{ scope: "수리", branch: "강진", company_id: "a", from: "2026-08-01" }]);
  });
  it("사업자마다 더하고, 모르는 것은 맨 뒤에 있을 때만", () => {
    const g = [{ kind: "sale" as const, company_id: "a", how: "규칙", n: 2, amount: 100 }, { kind: "mj" as const, company_id: "a", how: "규칙", n: 1, amount: 50 }, { kind: "expense" as const, company_id: null, how: "확인 필요", n: 1, amount: 7 }];
    expect(splitRows(g, companies).map((r) => [r.name, r.sale, r.spend, r.n])).toEqual([["법인가(주)", 150, 0, 3], ["법인나(주)", 0, 0, 0], ["확인 필요", 0, 7, 1]]);
    expect(splitRows(g.slice(0, 2), companies)).toHaveLength(2);
  });
  it("주고받을 돈은 서로 지우고, 이미 이체한 만큼 뺀다", () => {
    const r = (kind: BetweenRow["kind"], from: string, to: string, amount: number): BetweenRow => ({ kind, from, to, amount, d: "2026-12-01", note: "", ref: "" });
    expect(betweenNet([r("대신 받은 돈", "b", "a", 500), r("대신 낸 돈", "a", "b", 200)])).toEqual([{ from: "b", to: "a", amount: 300 }]);
    expect(betweenNet([r("대신 받은 돈", "b", "a", 500), r("통장 이체", "b", "a", 500)])).toEqual([]);
    expect(betweenNet([r("대신 받은 돈", "b", "a", 500), r("통장 이체", "b", "a", 600)])).toEqual([{ from: "a", to: "b", amount: 100 }]);
  });
});
