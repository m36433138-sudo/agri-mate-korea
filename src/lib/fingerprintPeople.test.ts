import { describe, expect, it } from "vitest";
import { monthPeriod } from "./fingerprintAttendance";
import { buildFpPeople, dowOf, groupFixes, shiftMonth, type FpRow } from "./fingerprintPeople";

const range = monthPeriod("2026-11"); // 2026-10-26 ~ 2026-11-29
const row = (employee_name: string, branch: string, work_date: string, ...stamps: string[]): FpRow => ({ employee_name, branch, work_date, stamps });
const WEEK = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"];

describe("사람별 한 달 연장", () => {
  it("달과 요일", () => {
    expect(range).toEqual({ from: "2026-10-26", to: "2026-11-29" });
    expect([shiftMonth("2026-12", 1), shiftMonth("2026-01", -1), dowOf("2026-11-29")]).toEqual(["2027-01", "2025-12", "일"]);
  });
  it("평일 5일 20시까지면 하루 2시간씩 10시간 연장, 올린 날 뒤는 세지 않는다", () => {
    const [p] = buildFpPeople(WEEK.map((d) => row("직원B", "강진", d, "08:30", "20:00")), new Map(), { from: "2026-11-02", to: range.to });
    expect(p).toMatchObject({ name: "직원B", branches: ["강진"], stamped: true, until: "2026-11-06", overtime: 600, evening: 600, checks: 0, fixed: 0 });
  });
  it("두 지점에서 찍은 도장은 날마다 합치고, 지점을 고르면 그 지점 것만", () => {
    const rows = [row("직원C", "장흥", "2026-11-02", "08:30"), row("직원C", "강진", "2026-11-02", "17:30"), row("직원B", "강진", "2026-11-02")];
    const all = buildFpPeople(rows, new Map(), range);
    expect(all.find((p) => p.name === "직원C")).toMatchObject({ branches: ["강진", "장흥"], checks: 0 });
    expect(all.find((p) => p.name === "직원B")?.stamped).toBe(false);
    expect(buildFpPeople(rows, new Map(), range, undefined, "장흥")).toMatchObject([{ name: "직원C", checks: 1 }]);
  });
  it("도장이 하나뿐인 날은 확인할 날, 고치면 고친 날이 된다", () => {
    const rows = [row("직원B", "강진", "2026-11-02", "08:30")];
    expect(buildFpPeople(rows, new Map(), range)[0]).toMatchObject({ checks: 1, fixed: 0 });
    const fixes = groupFixes([{ employee_name: "직원B", work_date: "2026-11-02", in_at: "08:30", out_at: "19:00", note: null }]);
    expect(buildFpPeople(rows, fixes, range)[0]).toMatchObject({ checks: 0, fixed: 1, evening: 60 });
  });
});
