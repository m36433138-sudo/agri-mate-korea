import { describe, expect, it } from "vitest";
import {
  addDays, agendaDays, barText, buildCalendar, dayLabel, emptyEventForm, eventPayload, eventProblems, eventPush, formFromEvent,
  gridRange, isOffDay, monthEvents, monthGrid, periodText, relLabel, shiftMonth, shortArea, timeOn, visibleDay, visitSummary, weekBars,
  DEFAULT_FILTER, type CompanyEvent, type LeaveLite, type VisitLite,
} from "./companyCalendar";
import { holidayName, holidaysIn, knowsHolidayYear } from "./krHolidays";

const ev = (p: Partial<CompanyEvent>): CompanyEvent => ({
  id: "e1", kind: "교육", title: "얀마 본사 교육", start_date: "2027-01-05", end_date: "2027-01-05", start_time: null, end_time: null,
  place: null, people: null, branch: null, memo: null, created_by: "u1", created_by_name: "직원A", created_at: "", updated_at: "", ...p,
});
const leave = (p: Partial<LeaveLite>): LeaveLite => ({ id: "l1", name: "직원B", kind: "연차", start_date: "2027-01-05", end_date: "2027-01-05", status: "승인", ...p });
const visit = (p: Partial<VisitLite>): VisitLite => ({
  id: "v1", status: "대기", scheduled_on: "2027-01-05", completed_on: null, technician: "직원C", customer_name: "고객가",
  address: "전남 장흥군 관산읍 어딘가 1", machine: "콤바인", model: "YH6140", category: "출장수리", branch: "장흥", ...p,
});

describe("krHolidays", () => {
  it("names legal holidays including substitutes and election days", () => {
    expect(holidayName("2026-06-03")).toBe("지방선거일");
    expect(holidayName("2026-08-17")).toBe("대체공휴일(광복절)");
    expect(holidayName("2027-02-09")).toBe("대체공휴일(설날)");
    expect(holidayName("2028-10-05")).toBe("대체공휴일(추석)");
    expect(holidayName("2027-01-04")).toBeNull();
    expect(holidaysIn("2027-09-13", "2027-09-17").map((h) => h.date)).toEqual(["2027-09-14", "2027-09-15", "2027-09-16"]);
    expect(knowsHolidayYear(2028)).toBe(true);
    expect(knowsHolidayYear(2029)).toBe(false);
  });
});

describe("month grid", () => {
  it("starts on Sunday and covers whole weeks", () => {
    const w = monthGrid("2027-01");
    expect(w[0][0]).toBe("2026-12-27"); // 2027-01-01 is a Friday
    expect(w[0][5]).toBe("2027-01-01");
    expect(w.at(-1)![6]).toBe("2027-02-06");
    expect(w.every((r) => r.length === 7)).toBe(true);
    expect(gridRange("2027-01")).toEqual({ from: "2026-12-27", to: "2027-02-06" });
  });
  it("moves months across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });
  it("labels days", () => {
    expect(dayLabel("2026-12-21")).toBe("12월 21일 (월)");
    expect(relLabel("2026-12-22", "2026-12-21")).toBe("내일");
    expect(relLabel("2026-12-21", "2026-12-21")).toBe("오늘");
    expect(relLabel("2026-12-28", "2026-12-21")).toBeNull();
  });
  it("shortens addresses to county and town", () => {
    expect(shortArea("전남 장흥군 관산읍 어딘가 1")).toBe("장흥군 관산읍");
    expect(shortArea("전라남도 강진군 강진읍")).toBe("강진군 강진읍");
    expect(shortArea("")).toBeNull();
  });
});

describe("event text", () => {
  it("shows time per day", () => {
    const e = ev({ start_date: "2027-01-05", end_date: "2027-01-07", start_time: "09:00:00", end_time: "17:00:00" });
    expect(timeOn(e, "2027-01-05")).toBe("09:00부터");
    expect(timeOn(e, "2027-01-06")).toBeNull();
    expect(timeOn(e, "2027-01-07")).toBe("~17:00까지");
    expect(timeOn(ev({ start_time: "13:30:00", end_time: "15:00:00" }), "2027-01-05")).toBe("13:30~15:00");
  });
  it("writes the period", () => {
    expect(periodText(ev({}))).toBe("1월 5일 (화) 종일");
    expect(periodText(ev({ start_time: "09:00:00", end_time: "12:00:00" }))).toBe("1월 5일 (화) 09:00 ~ 12:00");
    expect(periodText(ev({ end_date: "2027-01-07" }))).toBe("1월 5일 (화) ~ 1월 7일 (목) (3일)");
  });
});

describe("buildCalendar", () => {
  it("puts holidays, events, leave and visits on each day in order", () => {
    const map = buildCalendar({
      from: "2027-02-05", to: "2027-02-12",
      events: [
        ev({ id: "a", kind: "회사", title: "월례 회의", start_date: "2027-02-10", end_date: "2027-02-10", start_time: "08:00:00" }),
        ev({ id: "b", kind: "교육", title: "와이케이 건기 교육", start_date: "2027-02-10", end_date: "2027-02-11", people: "직원A, 직원D" }),
      ],
      leaves: [leave({ start_date: "2027-02-10", end_date: "2027-02-10", status: "신청" })],
      visits: [visit({ scheduled_on: "2027-02-10" })],
      branchOf: (n) => (n === "직원B" ? "강진" : null),
    });
    expect(map.get("2027-02-07")?.[0]).toMatchObject({ source: "holiday", title: "설날" });
    const day = map.get("2027-02-10")!;
    expect(day.map((i) => i.source)).toEqual(["leave", "event", "event", "visit"]);
    expect(day[0]).toMatchObject({ title: "직원B 연차", dim: true, branch: "강진", sub: "승인 대기" });
    expect(day[1]).toMatchObject({ title: "와이케이 건기 교육", span: { index: 0, total: 2 } });
    expect(day[1].sub).toBe("2/10~2/11 1일째 · 직원A, 직원D");
    expect(day[1].badge).toBe("교육");
    expect(day[2]).toMatchObject({ title: "월례 회의", time: "08:00", timeText: "08:00", badge: "회사" });
    expect(day[2].sub).toBe("전 직원");
    expect(day[0].badge).toBe("휴가");
    expect(day[3]).toMatchObject({ title: "고객가 · YH6140", sub: "직원C · 장흥군 관산읍 · 출장수리" });
    expect(map.get("2027-02-11")!.find((i) => i.id === "b")?.span).toEqual({ index: 1, total: 2 });
  });

  it("skips weekends and holidays inside multi-day leave", () => {
    const map = buildCalendar({ from: "2027-01-01", to: "2027-01-31", leaves: [leave({ start_date: "2027-01-08", end_date: "2027-01-11" })] });
    expect([...map.keys()].filter((d) => map.get(d)!.some((i) => i.source === "leave"))).toEqual(["2027-01-08", "2027-01-11"]);
  });

  it("clips events to the range and places finished visits on their finish day", () => {
    const map = buildCalendar({
      from: "2027-01-01", to: "2027-01-03",
      events: [ev({ start_date: "2026-12-30", end_date: "2027-01-02" })],
      visits: [visit({ id: "x", scheduled_on: null, status: "완료", completed_on: "2027-01-02" }), visit({ id: "y", scheduled_on: null })],
    });
    expect(map.get("2026-12-31")).toBeUndefined();
    expect(map.get("2027-01-02")!.map((i) => i.key)).toEqual(["e:e1:2027-01-02", "v:x"]);
    expect(map.get("2027-01-02")!.find((i) => i.key === "v:x")?.dim).toBe(true);
  });
});

describe("filters and cells", () => {
  const map = buildCalendar({
    from: "2027-01-05", to: "2027-01-05",
    events: [
      ev({ id: "co", kind: "회사", title: "대청소" }),
      ev({ id: "me", kind: "출장", title: "광주 출장", people: "직원A", branch: "강진" }),
      ev({ id: "ot", kind: "개인", title: "병원", people: "직원D" }),
    ],
    leaves: [leave({})],
    visits: [visit({}), visit({ id: "v2", technician: "직원A" })],
  });
  const day = map.get("2027-01-05")!;

  it("hides kinds, other branches and others' items", () => {
    expect(visibleDay(day, { ...DEFAULT_FILTER, hidden: ["방문", "휴가"] }, null).map((i) => i.id)).toEqual(["co", "me", "ot"]);
    expect(visibleDay(day, { ...DEFAULT_FILTER, branch: "장흥" }, null).map((i) => i.id)).toEqual(["l1", "co", "ot", "v1", "v2"]);
    expect(visibleDay(day, { ...DEFAULT_FILTER, mine: true }, "직원A").map((i) => i.id)).toEqual(["co", "me", "v2"]);
  });

  it("여러 날 일정은 주마다 막대 하나로 잇고, 겹치면 아래 줄로 내린다", () => {
    const map = buildCalendar({ from: "2027-01-10", to: "2027-01-23", events: [
      ev({ id: "a", kind: "개인", title: "견학", people: "직원A", start_date: "2027-01-14", end_date: "2027-01-31" }),
      ev({ id: "b", kind: "회사", title: "연수", people: "직원A, 직원B, 직원C", start_date: "2027-01-15", end_date: "2027-01-15" }),
    ], visits: [] });
    const week = (from: string) => Array.from({ length: 7 }, (_, i) => map.get(addDays(from, i)) ?? []);
    const one = weekBars(week("2027-01-10"), 3);
    expect(one.bars.map((b) => [b.item.id, b.from, b.to, b.lane, b.before, b.after])).toEqual([["a", 4, 6, 0, false, true], ["b", 5, 5, 1, false, false]]);
    expect(one.lanes).toBe(2);
    expect(one.bars.map((b) => barText(b.item))).toEqual(["견학 · 직원A", "연수 · 직원A 외 2명"]);
    const two = weekBars(week("2027-01-17"), 3);
    expect(two.bars).toHaveLength(1);
    expect(two.bars[0]).toMatchObject({ from: 0, to: 6, before: true, after: true });
    // 줄이 모자라면 그날에만 몇 개 더 있는지
    expect(weekBars(week("2027-01-10"), 1)).toMatchObject({ lanes: 1, more: [0, 0, 0, 0, 0, 1, 0] });
    expect(monthEvents(map, "2027-01", "2027-01-15", DEFAULT_FILTER, null).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("방문수리는 하루에 한 막대로 묶는다", () => {
    const { bars } = weekBars([day], 9);
    expect(bars.filter((b) => b.visits).map((b) => b.visits)).toEqual([2]);
    expect(bars).toHaveLength(5);
    expect(visitSummary(day)).toBe("방문수리 2건 · 직원C 1, 직원A 1");
  });

  it("lists only days with something", () => {
    const m = buildCalendar({ from: "2027-01-01", to: "2027-01-10", events: [ev({})] });
    expect(agendaDays(m, "2027-01-02", 7, DEFAULT_FILTER, null).map((d) => d.date)).toEqual(["2027-01-05"]);
  });

  it("knows off days", () => {
    expect(isOffDay("2027-01-09", [])).toBe(true); // 토요일
    expect(isOffDay("2027-03-01", [])).toBe(true); // 삼일절
    expect(isOffDay("2027-01-05", [])).toBe(false);
  });
});

describe("event form", () => {
  it("prefills me for personal kinds and checks problems", () => {
    expect(emptyEventForm("2027-01-05", "직원A", "개인").people).toBe("직원A");
    expect(emptyEventForm("2027-01-05", "직원A", "교육").people).toBe("");
    const f = { ...emptyEventForm("2027-01-05", null, "개인"), title: " " };
    expect(eventProblems(f)).toEqual(["무슨 일정인지 적어 주세요", "누구 일정인지 골라 주세요"]);
    expect(eventProblems({ ...f, title: "병원", people: "직원A", end_date: "2027-01-04" })).toEqual(["끝나는 날이 시작 날보다 빨라요"]);
    expect(eventProblems({ ...f, title: "병원", people: "직원A", allDay: false, start_time: "10:00", end_time: "09:00" })).toEqual(["끝나는 시각이 시작 시각보다 늦어야 해요"]);
    expect(eventProblems({ ...f, title: "병원", people: "직원A", end_date: "2027-05-01" })).toEqual(["한 일정은 석 달(92일)까지만 이어져요"]);
  });

  it("builds a clean payload and round-trips", () => {
    const p = eventPayload({ ...emptyEventForm("2027-01-05"), title: " 얀마 교육 ", end_date: "", people: "직원A, 직원A, 직원B", place: "  ", allDay: true });
    expect(p).toEqual({ kind: "교육", title: "얀마 교육", start_date: "2027-01-05", end_date: "2027-01-05", start_time: null, end_time: null, place: null, people: "직원A, 직원B", branch: null, memo: null });
    const back = formFromEvent(ev({ start_time: "09:30:00", end_time: "11:00:00", people: "직원A" }));
    expect(back).toMatchObject({ allDay: false, start_time: "09:30", end_time: "11:00", people: "직원A" });
    expect(eventPayload(back)).toMatchObject({ start_time: "09:30", end_time: "11:00" });
  });

  it("notifies named people except me", () => {
    const m = eventPush(ev({ people: "직원A, 직원B", place: "얀마 본사" }), "직원A");
    expect(m.to).toEqual(["직원B"]);
    expect(m.title).toBe("새 일정 · 교육");
    expect(m.body).toBe("얀마 본사 교육 · 1월 5일 (화) 종일 · 얀마 본사");
  });
});
