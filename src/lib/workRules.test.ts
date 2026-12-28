import { describe, expect, it } from "vitest";
import { clockText, computeWorkMonth, minText, payHours, readClock, toRows, type PersonInput, type WorkRule } from "./workRules";

const RULE: WorkRule = {
  valid_from: "2026-01-01", start_min: 510, end_min: 1050, lunch_from: 720, lunch_to: 780, rest2_from: 1050, rest2_to: 1080, off_dow: 6, off_kind: "휴무일", off_all_ot: true,
  count_early: true, dawn_min: 300, deduct_late: false, unpaid_leaves: ["무급휴가"], period_kind: "last_sunday", monthly_hours: 209, unchecked: [],
};
const NORMAL = ["08:30", "17:30"];
// 2026-11-09(월) ~ 11-15(일): 공휴일 없는 주. 2026-12-21(월) ~ 27: 성탄절(금)이 든 주
const week = (mon: string, over: Record<string, string[]> = {}): PersonInput => {
  const stamps: Record<string, string[]> = {};
  for (let i = 0; i < 7; i++) {
    const d = new Date(Date.parse(`${mon}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10);
    stamps[d] = d === "2026-12-25" ? [] : i < 5 ? NORMAL : [];
  }
  return { until: "2027-12-31", stamps: { ...stamps, ...over }, fixes: {}, answers: {}, leaves: [], reports: [], join: "2020-01-01", resigned: null, branch: "장흥" };
};
const run = (p: PersonInput, from = "2026-11-09", to = "2026-11-15", rules = [RULE]) => computeWorkMonth(p, from, to, rules);
const xmas = (p: PersonInput, rules = [RULE]) => run(p, "2026-12-21", "2026-12-27", rules);
const at = "2026-11-20T00:00:00Z";
const ans = (kind: "time" | "absent" | "off", i: number | null = null, o: number | null = null, lunch = true) => ({ kind, in: i, out: o, lunch, note: null, by: "직원A", at });

describe("보고서 2-2 의 경우를 법 기준으로", () => {
  it("보통 주는 연장이 없다", () => {
    const m = run(week("2026-11-09"));
    expect(m.sums).toMatchObject({ work_days: 5, real_min: 2400, ot_min: 0, hol_min: 0, night_min: 0, absent_min: 0, short_min: 0 });
    expect(m.open).toEqual([]); expect(m.legacyOt).toBe(0);
  });
  it("A. 하루 3시간 연장은 다른 날 늦게 와도 상쇄되지 않는다 (4.5배)", () => {
    const m = run(week("2026-11-09", { "2026-11-09": ["08:30", "21:00"], "2026-11-13": ["13:00", "17:30"] }));
    expect(m.sums).toMatchObject({ ot_min: 180, short_min: 210 }); expect(payHours(m.sums)).toBe(4.5); expect(m.legacyOt).toBe(0);
  });
  it("B. 수요일 조퇴 + 일요일 8시간은 휴일근로 8시간 (12배), 예전 방식은 3.5시간", () => {
    const m = run(week("2026-11-09", { "2026-11-11": ["08:30", "12:00"], "2026-11-15": ["08:30", "17:30"] }));
    expect(m.sums).toMatchObject({ hol_min: 480, hol_over_min: 0, ot_min: 0, short_min: 270 }); expect(payHours(m.sums)).toBe(12); expect(m.legacyOt).toBe(210);
  });
  it("C. 일요일 10시간 (16배)", () => {
    const m = run(week("2026-11-09", { "2026-11-15": ["08:30", "19:30"] }));
    expect(m.sums).toMatchObject({ hol_min: 480, hol_over_min: 120 }); expect(payHours(m.sums)).toBe(16); expect(m.legacyOt).toBe(600);
  });
  it("D. 성탄절 10시간 (16배), 실제 일한 시간은 42시간", () => {
    const m = xmas(week("2026-12-21", { "2026-12-25": ["08:30", "19:30"] }));
    expect(payHours(m.sums)).toBe(16); expect(m.sums.real_min).toBe(42 * 60); expect(m.over52).toEqual([]); expect(m.legacyOt).toBe(600);
  });
  it("E. 17:30~18:00 도 일하면 20:00 까지 2.5시간 (3.75배)", () => {
    const p = week("2026-11-09", { "2026-11-09": ["08:30", "20:00"] });
    expect(payHours(run(p, undefined, undefined, [{ ...RULE, rest2_from: null, rest2_to: null }]).sums)).toBe(3.75);
    expect(payHours(run(p).sums)).toBe(3); expect(run(p).legacyOt).toBe(120);
  });
  it("F. 23:30 까지면 연장 5.5시간 + 야간 1.5시간 (9배)", () => {
    const m = run(week("2026-11-09", { "2026-11-09": ["08:30", "23:30"] }));
    expect(m.sums).toMatchObject({ ot_min: 330, night_min: 90 }); expect(payHours(m.sums)).toBe(9); expect(m.open[0].checkKind).toBe("long");
  });
  it("G. 다음 날 00:40 퇴근은 월요일 것, 화요일은 8시간", () => {
    const m = run(week("2026-11-09", { "2026-11-10": ["00:40", "08:30", "17:30"] , "2026-11-09": ["08:30"] }));
    expect(m.days[0]).toMatchObject({ in_min: 510, out_min: 1480, real_min: 880, ot_min: 400, night_min: 160, checkKind: "dawn" });
    expect(m.days[1]).toMatchObject({ in_min: 510, out_min: 1050, real_min: 480, check: null });
  });
  it("H. 말없이 안 나온 날은 확인을 받고, 결근이면 8시간을 뺀다", () => {
    const p = week("2026-11-09", { "2026-11-11": [] });
    expect(run(p).open.map((d) => d.checkKind)).toEqual(["none"]);
    const m = run({ ...p, answers: { "2026-11-11": ans("absent") } });
    expect(m.open).toEqual([]); expect(m.sums).toMatchObject({ absent_min: 480, short_min: 0, real_min: 1920 });
  });
  it("J. 공휴일 있는 주 48시간은 52시간 위반이 아니다", () => {
    const p = week("2026-12-21", { "2026-12-26": ["08:30", "17:30"] });
    for (const d of ["21", "22", "23", "24"]) p.stamps[`2026-12-${d}`] = ["08:30", "20:00"];
    const m = xmas(p);
    expect(m.sums).toMatchObject({ real_min: 48 * 60, ot_min: 8 * 60 + 480 }); expect(m.over52).toEqual([]); expect(m.legacyOt).toBe(16 * 60);
    expect(m.days[5]).toMatchObject({ day_kind: "휴무일", week_ot_min: 0, off_ot_min: 480 });
  });
});

describe("그 밖의 날", () => {
  it("주 40시간을 넘긴 토요일은 주 초과로, 한 번만 센다", () => {
    const m = run(week("2026-11-09", { "2026-11-14": ["08:30", "12:30"] }));
    expect(m.days[5]).toMatchObject({ week_ot_min: 210, off_ot_min: 0, ot_min: 0 }); expect(m.sums.ot_min).toBe(210);
  });
  it("토요일을 휴일로 정하면 휴일근로로 센다", () => {
    const m = run(week("2026-11-09", { "2026-11-14": ["08:30", "19:30"] }), undefined, undefined, [{ ...RULE, off_kind: "휴일" }]);
    expect(m.days[5]).toMatchObject({ day_kind: "휴일", hol_min: 480, hol_over_min: 120, week_ot_min: 0 });
  });
  it("달이 주 중간에 바뀌어도 40시간 초과를 두 번 세지 않는다", () => {
    const p = week("2026-11-30", { "2026-12-05": ["08:30", "17:30"] });
    const a = run(p, "2026-11-30", "2026-11-30"), b = run(p, "2026-12-01", "2026-12-06");
    expect(a.sums.ot_min).toBe(0); expect(b.sums.ot_min).toBe(480); expect(a.over52.length + b.over52.length).toBe(0);
  });
  it("주 52시간을 넘기면 그 주를 알린다 (쉰 공휴일·유급휴가는 안 센다)", () => {
    const p = week("2026-11-09", { "2026-11-14": ["08:30", "17:30"] });
    for (const d of ["09", "10", "11"]) p.stamps[`2026-11-${d}`] = ["08:30", "20:30"];
    expect(run(p).over52).toEqual([{ from: "2026-11-09", to: "2026-11-15", real: 3330 }]);
  });
  it("반차 날에도 하루 8시간을 넘겨야 연장이다", () => {
    const p = week("2026-11-09", { "2026-11-12": ["13:00", "20:00"] });
    p.leaves = [{ id: "1", kind: "오전반차", from: "2026-11-12", to: "2026-11-12", status: "승인" }];
    expect(run(p).days[3]).toMatchObject({ leave_kind: "오전반차", real_min: 390, paid_off_min: 240, extra_min: 120, ot_min: 0, short_min: 0, check: null });
    p.stamps["2026-11-12"] = ["13:30", "17:30"];
    expect(run(p).days[3]).toMatchObject({ real_min: 240, paid_off_min: 240, extra_min: 0, short_min: 0 });
    p.stamps["2026-11-12"] = ["08:30", "12:00"]; p.leaves[0].kind = "오후반차";
    expect(run(p).days[3]).toMatchObject({ real_min: 210, extra_min: 0, short_min: 0 });
    p.stamps["2026-11-12"] = ["13:00", "23:30"];
    expect(run(p).days[3]).toMatchObject({ real_min: 600, ot_min: 120, extra_min: 240, night_min: 90 });
  });
  it("휴가: 유급은 그대로, 무급은 뺀다. 휴가인데 도장이 있으면 묻고, 승인 전이면 묻는다", () => {
    const p = week("2026-11-09", { "2026-11-12": [], "2026-11-13": [] });
    p.leaves = [{ id: "1", kind: "연차", from: "2026-11-12", to: "2026-11-12", status: "승인" }, { id: "2", kind: "무급휴가", from: "2026-11-13", to: "2026-11-15", status: "승인" }];
    const m = run(p);
    expect(m.open).toEqual([]); expect(m.sums).toMatchObject({ paid_off_min: 480, absent_min: 480, short_min: 0, real_min: 1440 });
    p.stamps["2026-11-12"] = NORMAL;
    expect(run(p).open.map((d) => d.checkKind)).toEqual(["leave"]);
    expect(run({ ...p, answers: { "2026-11-12": ans("off") } }).days[3]).toMatchObject({ paid_off_min: 480, real_min: 0, check: null });
    p.stamps["2026-11-12"] = []; p.leaves[0].status = "신청";
    expect(run(p).open.map((d) => d.checkKind)).toEqual(["pending"]);
  });
  it("도장 하나는 묻고, 답하면 그 시각으로 센다. 점심을 못 쉰 날은 1시간이 더해진다", () => {
    const p = week("2026-11-09", { "2026-11-10": ["08:25"], "2026-11-14": ["08:20"] });
    expect(run(p).open.map((d) => [d.work_date, d.real_min])).toEqual([["2026-11-10", 485], ["2026-11-14", 0]]);
    const m = run({ ...p, answers: { "2026-11-10": ans("time", 505, 1050, false), "2026-11-14": ans("off") } });
    expect(m.open).toEqual([]); expect(m.days[1]).toMatchObject({ real_min: 545, ot_min: 65, source: "답" }); expect(m.days[5].real_min).toBe(0);
  });
  it("나중에 고친 쪽(지문 근태의 고친 시각 · 이 화면의 답)이 이긴다", () => {
    const p = week("2026-11-09");
    p.answers = { "2026-11-10": ans("time", 510, 1140) };
    p.fixes = { "2026-11-10": { in: "08:30", out: "20:00", note: null, at: "2026-11-21T00:00:00Z" } };
    expect(run(p).days[1]).toMatchObject({ out_min: 1200, source: "고침" });
    p.fixes["2026-11-10"].at = "2026-11-19T00:00:00Z";
    expect(run(p).days[1]).toMatchObject({ out_min: 1140, source: "답" });
  });
  it("입사·퇴사 날 밖은 세지 않고, 아직 안 올린 날은 막는다", () => {
    const p = week("2026-11-09");
    expect(run({ ...p, join: "2026-11-11", resigned: "2026-11-13" }).days.map((d) => d.work_date)).toEqual(["2026-11-11", "2026-11-12", "2026-11-13"]);
    expect(run({ ...p, stamps: { "2026-11-09": NORMAL }, until: "2026-11-09" }).open).toHaveLength(6);
  });
  it("회사가 쉬기로 한 날은 묻지 않고 월급에서도 안 뺀다", () => {
    const p = week("2026-11-09", { "2026-11-12": [] });
    const m = computeWorkMonth(p, "2026-11-09", "2026-11-15", [RULE], [{ date: "2026-11-12", title: "창립일", branch: null }]);
    expect(m.open).toEqual([]); expect(m.days[3]).toMatchObject({ paid_off_min: 480, absent_min: 0, note: "창립일" });
  });
  it("직원이 알린 날은 답할 때까지 막는다", () => {
    const p = week("2026-11-09");
    p.reports = [{ id: "r", date: "2026-11-10", in: null, out: 1200, message: "저녁까지 있었어요", status: "보냄", note: null }];
    expect(run(p).open.map((d) => d.checkKind)).toEqual(["report"]);
  });
  it("규칙이 바뀌는 날부터 새 규칙으로 센다", () => {
    const p = week("2026-11-09", { "2026-11-09": ["08:30", "20:00"], "2026-11-12": ["08:30", "20:00"] });
    const m = run(p, undefined, undefined, [RULE, { ...RULE, valid_from: "2026-11-12", rest2_from: null, rest2_to: null }]);
    expect([m.days[0].ot_min, m.days[3].ot_min]).toEqual([120, 150]);
  });
  it("지각·조퇴는 기록만, 규칙을 켜면 뺀다", () => {
    const p = week("2026-11-09", { "2026-11-10": ["09:00", "17:30"] });
    expect(run(p).sums).toMatchObject({ short_min: 30, absent_min: 0 });
    expect(run(p, undefined, undefined, [{ ...RULE, deduct_late: true }]).sums).toMatchObject({ short_min: 30, absent_min: 30 });
  });
  it("공휴일이 토요일이면 휴일근로로 센다 (2026-10-03)", () => {
    const m = run(week("2026-09-28", { "2026-10-03": ["08:30", "17:30"] }), "2026-09-28", "2026-10-04");
    expect(m.days[5]).toMatchObject({ day_kind: "공휴일", hol_min: 480, off_ot_min: 0 });
  });
  it("보낼 줄에는 화면에만 쓰는 값이 없다", () => {
    expect(Object.keys(toRows(run(week("2026-11-09")).days)[0])).not.toContain("check");
  });
});

it("글자", () => {
  expect([clockText(1480), clockText(510), minText(150), minText(0), minText(-90)]).toEqual(["다음 날 00:40", "08:30", "2시간 30분", "0분", "−1시간 30분"]);
  expect([readClock("0830"), readClock("8:30"), readClock("24:10"), readClock("830"), readClock("x")]).toEqual([510, 510, null, 510, null]);
});
