import { describe, expect, it } from "vitest";
import { addDays, areaCounts, dayLabel, dueDetail, dueGroups, dueProblems, duePayload, dueToForm, dueTone, emptyDue, homeRows, homeSummary, moveChoices, repeatLabel, ruleGroups, ruleWhen, shiftedNote, whenLabel, DUE_EXAMPLES, FORM_AREAS, NOTIFY_CHOICES, type DueItem, type DueRule } from "./due";

const today = "2026-12-28";
const item = (x: Partial<DueItem>): DueItem => ({ source: "item", id: "i", area: "사내", title: "할 일", due_on: today, days: 0, url: null, kind: "own", ...x });
const staff = [{ name: "직원A", user_id: "a" }, { name: "직원B", user_id: "b" }, { name: "직원C", user_id: null }];

describe("날짜 말", () => {
  it("요일까지 적고, 먼 내년만 해를 적는다", () => {
    expect(dayLabel("2027-01-11", today)).toBe("1월 11일(월)");
    expect(dayLabel("2027-07-12", today)).toBe("2027년 7월 12일(월)");
    expect([-3, 0, 1, 5].map(whenLabel)).toEqual(["3일 지남", "오늘", "내일", "5일 뒤"]);
    expect([-1, 0, 3, 4].map(dueTone)).toEqual(["late", "today", "soon", "later"]);
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
  it("쉬는 날이라 밀린 것만 알려 준다", () => {
    expect(shiftedNote({ legal_on: "2027-01-10", due_on: "2027-01-11" })).toBe("1월 10일(일)이 쉬는 날이라 1월 11일(월)까지");
    expect(shiftedNote({ legal_on: "2027-01-10", due_on: "2027-01-15", moved: 1 })).toBeNull();
    expect(shiftedNote({ legal_on: "2027-01-12", due_on: "2027-01-12" })).toBeNull();
  });
});

describe("홈 카드", () => {
  it("일주일 안 것만, 차량·대출은 한 달 앞부터, 이자는 이틀 앞부터", () => {
    const rows = [{ source: "vehicle", days: 25 }, { source: "loan", days: 31 }, { source: "loan_interest", days: 3 }, { source: "loan_interest", days: 2 }, { source: "item", days: 8 }, { source: "promise", days: -4 }];
    expect(homeRows(rows)).toEqual([rows[5], rows[3], rows[0]]);
    expect(homeRows([-11, -4, 3, 0, 1].map((days) => ({ source: "item", days }))).map((r) => r.days)).toEqual([0, -4, -11, 1, 3]);
  });
  it("예전 띠처럼 무엇을 할지까지 적는다", () => {
    expect(dueDetail({ source: "loan_interest", due_on: "2026-12-29", area: "대출" }, today)).toContain("통장 잔액");
    expect(dueDetail({ source: "loan", due_on: "2027-01-05", area: "대출" }, today)).not.toBe("");
    expect(dueDetail({ source: "vehicle", due_on: "2026-12-20", area: "차량" }, today)).toContain("과태료");
    expect(dueDetail({ source: "item", due_on: "2026-12-29", area: "사내" }, today)).toBe("12월 29일(화) · 사내");
  });
  it("제목 옆 한마디", () => {
    expect(homeSummary([{ days: -1 }, { days: 0 }, { days: 3 }])).toBe("지난 것 1 · 오늘 1");
    expect(homeSummary([{ days: 2 }, { days: 3 }])).toBe("2가지");
  });
});

describe("목록 나누기", () => {
  it("달 끝이면 셋째 칸은 다음 달", () => {
    const g = dueGroups([item({ id: "1", days: -2, due_on: "2026-12-26" }), item({ id: "2", days: 7, due_on: "2027-01-04" }), item({ id: "3", days: 14, due_on: "2027-01-11" }), item({ id: "4", days: 40, due_on: "2027-02-06" })], today);
    expect(g.map((x) => [x.label, x.items.map((i) => i.id)])).toEqual([["지난 것", ["1"]], ["이번 주", ["2"]], ["다음 달", ["3"]], ["그 뒤", ["4"]]]);
  });
  it("달 앞이면 이번 달", () => {
    expect(dueGroups([item({ days: 20, due_on: "2027-01-25" })], "2027-01-05").map((x) => [x.label, x.items.length])).toEqual([["지난 것", 0], ["이번 주", 0], ["이번 달", 1], ["그 뒤", 0]]);
  });
  it("분야는 정한 순서로 센다", () => {
    expect(areaCounts([{ area: "사내" }, { area: "세금" }, { area: "세금" }, { area: "새 분야" }])).toEqual([{ value: "세금", count: 2 }, { value: "사내", count: 1 }, { value: "새 분야", count: 1 }]);
  });
});

describe("직접 적기", () => {
  it("빠진 것을 말로 알려 준다", () => {
    expect(dueProblems({ ...emptyDue("i", ""), who: "pick" }, today, staff)).toHaveLength(3);
    expect(dueProblems({ ...emptyDue("i", "2026-12-27"), title: "가" }, today, staff)[0]).toContain("이미 지났어요");
    expect(dueProblems({ ...emptyDue("i", today), title: "가", who: "pick", people: "직원A, 직원C" }, today, staff)).toEqual(["직원C 님은 전산 계정이 없어 알림을 받을 수 없어요"]);
    expect(dueProblems({ ...emptyDue("i", today), title: "가" }, today, staff)).toEqual([]);
  });
  it("보내는 값과 다시 읽은 값이 같다", () => {
    for (const f of [{ who: "me" as const }, { who: "pick" as const, people: "직원A, 직원B" }, { who: "staff" as const }, { who: "admin" as const }]) {
      const form = { ...emptyDue("i", today), title: "보험", repeat: "yearly" as const, notify_days: 14, ...f };
      const p = duePayload(form, "a", staff);
      expect(dueToForm(item({ ...p, title: p.title, repeat: p.repeat, note: p.note, url: p.url }), "a", staff)).toEqual(form);
    }
    expect(duePayload({ ...emptyDue("i", today), title: " 보험 " }, "a", staff)).toMatchObject({ title: "보험", people: ["a"], audience: "staff", repeat: null });
  });
  it("보기 단추는 있는 분야와 알림 날짜만 쓴다", () => {
    for (const e of DUE_EXAMPLES) { expect(FORM_AREAS).toContain(e.set.area); expect(e.set.due_on).toBeUndefined(); expect([...NOTIFY_CHOICES.map((n) => n.v), 60]).toContain(e.set.notify_days); }
  });
  it("미루기는 오늘과 기한 중 늦은 날에서, 말일은 말일로", () => {
    expect(moveChoices("2026-12-20", today).map((c) => c.date)).toEqual(["2026-12-29", "2026-12-31", "2027-01-04", "2027-01-28"]);
    expect(moveChoices("2027-01-31", today)[3].date).toBe("2027-02-28");
  });
  it("되풀이", () => {
    expect(repeatLabel("monthly", "2027-01-31")).toBe("매달 31일");
    expect(repeatLabel("yearly", "2027-03-02")).toBe("매년 3월 2일");
    expect(repeatLabel(null)).toBe("");
  });
});

describe("회사 기한", () => {
  const rule = (x: Partial<DueRule>): DueRule => ({ key: "k", title: "t", area: "세금", months: [1], day: 10, audience: "admin", law: null, source_url: null, checked_on: null, hint: null, on: false, pick_one: null, notify_days: 7, entity: null, starts_on: null, ends_on: null, covered: false, by: null, next_on: null, ...x });
  it("언제인지 말로", () => {
    expect(ruleWhen({ months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], day: 10 })).toBe("매달 10일");
    expect(ruleWhen({ months: [1, 7], day: 25 })).toBe("1월·7월 25일");
    expect(ruleWhen({ months: [1, 7], day: 31 })).toBe("1월·7월 말일");
    expect(ruleWhen({ months: [4], day: 30 })).toBe("4월 말일");
  });
  it("아직 안 고른 것은 따로, 하나를 고르면 나머지는 꺼진 것으로, 세무 달력이 맡은 것은 숨긴다", () => {
    const a = rule({ key: "a", pick_one: "w" }), b = rule({ key: "b", pick_one: "w" }), c = rule({ key: "c", on: true }), d = rule({ key: "d" }), e = rule({ key: "e", covered: true, on: true });
    expect(ruleGroups([a, b, c, d, e])).toEqual({ pick: [a, b], on: [c], off: [d] });
    const on = { ...a, on: true };
    expect(ruleGroups([on, b, c])).toEqual({ pick: [], on: [on, c], off: [b] });
  });
});
