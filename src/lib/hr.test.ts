import { describe, expect, it } from "vitest";
import { annualLeave, leaveBalance, monthSummary, nextAccrual, previewDays, serviceText, type LeaveRequest } from "./hr";

const L = (p: Partial<LeaveRequest>): LeaveRequest => ({ id: "x", employee_id: "e", kind: "연차", start_date: "2026-01-05", end_date: "2026-01-05", days: 1, status: "승인", ...p });

describe("연차 (근로기준법 60조, 입사일 기준)", () => {
  it("1년 미만은 한 달마다 1일, 최대 11일", () => {
    expect(annualLeave("2026-06-15", "2026-06-14").entitled).toBe(0);
    expect(annualLeave("2026-06-15", "2026-07-15").entitled).toBe(1);
    expect(annualLeave("2026-06-15", "2026-11-28").entitled).toBe(5);
    expect(annualLeave("2026-06-15", "2027-06-14")).toMatchObject({ entitled: 11, firstYear: true, periodEnd: "2027-06-14" });
    expect(nextAccrual("2026-06-15", "2026-11-28")).toBe("2026-12-15");
  });
  it("1년 15일, 3년차부터 2년마다 +1, 최대 25일", () => {
    expect(annualLeave("2020-03-02", "2021-03-02")).toMatchObject({ entitled: 15, years: 1, periodStart: "2021-03-02", periodEnd: "2022-03-01" });
    expect(annualLeave("2020-03-02", "2023-03-02").entitled).toBe(16);
    expect(annualLeave("2020-03-02", "2025-03-02").entitled).toBe(17);
    expect(annualLeave("1990-01-01", "2026-11-28").entitled).toBe(25);
  });
  it("잔여 = 생긴 연차 + 조정 − 승인된 연차·반차 (이번 기간만, 병가는 안 뺌)", () => {
    const reqs = [
      L({ start_date: "2026-04-10", days: 2 }), L({ kind: "오전반차", start_date: "2026-05-01", days: 0.5 }),
      L({ kind: "병가", start_date: "2026-05-02", days: 3 }), L({ start_date: "2025-12-01", days: 5 }),
      L({ start_date: "2026-08-03", days: 1, status: "신청" }),
    ];
    const b = leaveBalance("2020-03-02", "2026-11-28", reqs, [{ id: "a", employee_id: "e", period_start: "2026-03-02", days: 2, reason: "이월" }]);
    expect(b).toMatchObject({ entitled: 17, adjusted: 2, used: 2.5, pending: 1, remaining: 16.5 });
  });
  it("근속 글자", () => {
    expect(serviceText("2023-09-01", "2026-11-28")).toBe("3년 2개월");
    expect(serviceText(null, "2026-11-28")).toBe("입사일 미입력");
  });
  it("휴가 일수: 주말·공휴일 빼고, 반차 0.5", () => {
    expect(previewDays("연차", "2027-02-05", "2027-02-10")).toBe(2);
    expect(previewDays("오후반차", "2026-12-01", "2026-12-01")).toBe(0.5);
  });
});

describe("월간 근태 (지문 기록)", () => {
  const days = (o: Record<string, string[]>) => new Map(Object.entries(o));
  it("지각·조퇴·도장 없음·한 번만·휴가를 센다", () => {
    // 2026-12: 평일 22일(12/25 공휴일 제외). 오늘 12/10, 지문 기록은 12/1~12/8까지 올라와 있다
    const d = days({
      "2026-12-01": ["08:20", "18:30"],
      "2026-12-02": ["08:45", "17:50"], // 지각 (17:30 뒤 퇴근은 조퇴 아님)
      "2026-12-03": ["08:25", "17:00"], // 조퇴
      "2026-12-04": ["09:30", "18:10"], // 오전반차라 지각 아님
      "2026-12-05": ["09:00", "12:00"], // 토요일
      "2026-12-07": [], "2026-12-08": [], // 휴가
      "2026-12-06": [],
    });
    d.set("2026-12-09", ["08:10"]); // 도장 하나 (출근만)
    const leaves = [L({ start_date: "2026-12-07", end_date: "2026-12-08", days: 2 }), L({ kind: "오전반차", start_date: "2026-12-04", end_date: "2026-12-04", days: 0.5 })];
    const s = monthSummary("2026-12", "2026-12-10", d, new Map(), leaves);
    expect(s.workdays).toBe(22);
    expect(s.stamped).toBe(6); // 토요일 포함
    expect(s).toMatchObject({ late: 1, early: 1, noStamp: 0, oneStamp: 1, leaveDays: 2.5, hasData: true });
    expect(s.lateDates).toEqual(["2026-12-02"]);
    expect(s.earlyDates).toEqual(["2026-12-03"]);
    expect(s.oneStampDates).toEqual(["2026-12-09"]);
    expect(s.notUploaded).toBe(0); // 12/10 은 오늘이라 아직 안 센다
  });
  it("올라온 날의 빈 칸은 도장 없음, 안 올라온 날은 따로 센다", () => {
    const s = monthSummary("2026-12", "2026-12-05", days({ "2026-12-01": [], "2026-12-02": ["08:20", "17:40"] }), new Map(), []);
    expect(s.noStampDates).toEqual(["2026-12-01"]);
    expect(s.notUploaded).toBe(2); // 12/3, 12/4
  });
  it("고친 시각이 도장보다 먼저다", () => {
    const fixes = new Map([["2026-12-01", { in_at: "08:00", out_at: "18:00" }]]);
    const s = monthSummary("2026-12", "2026-12-02", days({ "2026-12-01": ["09:10"] }), fixes, []);
    expect(s).toMatchObject({ late: 0, oneStamp: 0, stamped: 1 });
  });
  it("기록이 없는 달·입사 전 날", () => {
    expect(monthSummary("2026-06", "2026-06-30", new Map(), new Map(), [], "2026-06-15")).toMatchObject({ hasData: false, workdays: 12, noStamp: 0 });
  });
});
