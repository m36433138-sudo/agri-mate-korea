import { describe, expect, it } from "vitest";
import { defaultWorkMonth, myDays, readTimes } from "./workView";

describe("근태 화면", () => {
  it("처음 여는 달은 지난달, 확정했으면 이번 달", () => {
    expect(defaultWorkMonth(undefined, "2027-01-05")).toBe("2026-12");
    expect(defaultWorkMonth([{ month: "2026-12", status: "확정" }], "2027-01-05")).toBe("2027-01");
    expect(defaultWorkMonth([{ month: "2026-12", status: "다시 엶" }], "2027-01-05")).toBe("2026-12");
  });
  it("퇴근은 출근보다 늦어야 하고, 다음 날은 정오까지", () => {
    expect(readTimes("08:30", "17:30", false)).toEqual({ in: 510, out: 1050 });
    expect(readTimes("08:30", "02:00", false)).toBeNull();
    expect(readTimes("08:30", "02:00", true)).toEqual({ in: 510, out: 1560 });
    expect(readTimes("08:30", "13:00", true)).toBeNull();
    expect(readTimes("", "17:30", false)).toBeNull();
  });
  it("내 근태: 살펴볼 날만 표시하고, 알린 날·휴가·쉬는 날·입사 전·앞으로 올 날은 뺀다", () => {
    const d = myDays({
      from: "2026-12-07", to: "2026-12-27", today: "2026-12-14", join: "2026-12-08", days: [], answers: {}, fixes: { "2026-12-11": { in: "08:30", out: "19:00" } } as never,
      stamps: { "2026-12-08": ["08:20", "12:00", "18:10"], "2026-12-09": ["08:25"], "2026-12-14": ["08:21"] },
      leaves: [{ from: "2026-12-10", to: "2026-12-10", kind: "연차", status: "승인" }] as never, reports: [{ id: "r", date: "2026-12-14", status: "보냄" }] as never,
    });
    expect(d.map((x) => x.date.slice(8))).toEqual(["08", "09", "10", "11", "12", "13", "14"]);
    expect(d.filter((x) => x.look).map((x) => x.date.slice(8))).toEqual(["09"]);
    expect(d.map((x) => x.text)).toEqual(["08:20 ~ 18:10", "08:25 하나만 찍힘", "연차", "08:30 ~ 19:00", "토요일", "일요일", "08:21 하나만 찍힘"]);
  });
});
