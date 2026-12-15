import { describe, expect, it } from "vitest";
import { computeDay, computeWeeks, mergeSheets, monthPeriod, parseFingerprintSheet, parseStamps, weekMonth, DEFAULT_FP_RULES } from "./fingerprintAttendance";

const sheet = (period: string, people: { no: string; name: string; days: string[]; stamps: string[] }[]) => {
  const rows: unknown[][] = [["근태기록표"], [], ["출근 일자", "", `${period}\t( 광문 )`]];
  for (const p of people) {
    rows.push(p.days);
    rows.push(["사원번호", "", p.no, "", "", "", "", "", "성명", "", p.name, "", "", "", "", "", "", "", "부서"]);
    rows.push(p.stamps);
  }
  return rows;
};

describe("지문 출퇴근 엑셀 읽기", () => {
  it("도장 칸", () => {
    expect(parseStamps("07:09\n18:08\n")).toEqual(["07:09", "18:08"]);
    expect(parseStamps("08:33\n08:33\n17:47\n")).toEqual(["08:33", "17:47"]);
    expect(parseStamps("")).toEqual([]);
  });

  it("달이 넘어가는 기간과 없는 날(11/31)", () => {
    const s = parseFingerprintSheet(sheet("2026/10/30 ~ 11/02", [
      { no: "1", name: "직원A", days: ["30", "31", "1", "2"], stamps: ["08:20\n18:30\n", "", "09:00\n", "08:25\n17:31\n"] },
      { no: "2", name: "직원B", days: ["30", "31", "1", "2"], stamps: [] },
    ]));
    expect(s.from).toBe("2026-10-30");
    expect(s.to).toBe("2026-11-02");
    expect(s.people.map((p) => p.name)).toEqual(["직원A", "직원B"]);
    expect(s.people[0].days.get("2026-11-01")).toEqual(["09:00"]);
    expect(s.people[1].days.get("2026-10-30")).toEqual([]);
    const nov = parseFingerprintSheet(sheet("2026/11/01 ~ 11/31", [{ no: "1", name: "직원A", days: ["29", "30", "31"].map(String), stamps: ["", "", "08:00\n"] }]));
    expect([...nov.people[0].days.keys()]).toEqual(["2026-11-29", "2026-11-30"]);
  });
});

describe("하루 인정 시간", () => {
  it("08:30 전에 온 시간도 치고(끌 수 있다) 저녁은 18:00 뒤만", () => {
    const d = computeDay("2026-11-02", ["07:26", "20:24"]); // 월
    expect(d.regular).toBe(480);
    expect(d.evening).toBe(144);
    expect(d.early).toBe(64);
    expect(d.total).toBe(688);
    const off = computeDay("2026-11-02", ["07:26", "20:24"], { ...DEFAULT_FP_RULES, countEarly: false });
    expect([off.early, off.total]).toEqual([0, 624]);
  });
  it("17:30~18:00 은 안 친다", () => {
    expect(computeDay("2026-11-02", ["08:30", "17:55"]).total).toBe(480);
  });
  it("도장 없거나 하나뿐이면 기본 시각", () => {
    expect(computeDay("2026-11-02", []).total).toBe(480);
    expect(computeDay("2026-11-02", []).note).toBe("도장 없음");
    const am = computeDay("2026-11-03", ["06:15"]);
    expect([am.inAt, am.outAt, am.total, am.note]).toEqual(["06:15", "17:30", 480 + 135, "퇴근 도장 없음"]);
    const pm = computeDay("2026-11-03", ["19:30"]);
    expect([pm.inAt, pm.outAt, pm.total]).toEqual(["08:30", "19:30", 570]);
    expect(computeDay("2026-11-03", ["07:51", "07:51"]).note).toBe("퇴근 도장 없음");
  });
  it("일찍 퇴근하면 그만큼 빠진다", () => {
    expect(computeDay("2026-11-02", ["08:17", "13:44"]).total).toBe(267); // 08:17~12:00 + 13:00~13:44
  });
  it("주말·공휴일은 실제 나온 시간(점심만 뺀다)", () => {
    expect(computeDay("2026-11-07", []).total).toBe(0); // 토
    expect(computeDay("2026-11-14", ["07:44", "11:02"]).total).toBe(198); // 토 07:44~11:02 그대로
    expect(computeDay("2026-11-14", ["07:00", "17:50"]).total).toBe(650 - 60); // 토 점심 1시간만 뺀다 (17:30~18:00도 친다)
    expect(computeDay("2026-12-25", []).total).toBe(480); // 성탄절(금) 쉬어도 8시간
    expect(computeDay("2026-12-25", ["09:00", "12:00"]).total).toBe(480 + 180);
    expect(computeDay("2026-11-08", ["10:00"]).total).toBe(0); // 일요일 도장 하나 → 확인 필요
  });
  it("직접 고친 출근·퇴근이 도장보다 먼저", () => {
    const d = computeDay("2026-11-03", ["10:00"], DEFAULT_FP_RULES, { in_at: "07:50", out_at: "19:30", note: "도장 고장" });
    expect([d.inAt, d.outAt, d.defaulted, d.early, d.regular, d.evening, d.total]).toEqual(["07:50", "19:30", [], 40, 480, 90, 610]);
    expect(d.note).toBe("직접 고침 · 도장 고장");
    expect(d.fixed?.in_at).toBe("07:50");
    expect(computeDay("2026-11-08", ["10:00"], DEFAULT_FP_RULES, { in_at: "09:00", out_at: "15:00" }).total).toBe(300); // 일요일
    expect(computeDay("2026-11-04", undefined, DEFAULT_FP_RULES, { in_at: "08:30", out_at: "17:30" }).noData).toBeUndefined();
  });
});

describe("주 40시간", () => {
  it("넘긴 시간이 연장, 짧은 날이 있으면 상쇄", () => {
    const days = new Map<string, string[]>([
      ["2026-11-02", ["08:20", "20:00"]], // 8h + 2h
      ["2026-11-03", ["08:20", "19:00"]], // 8h + 1h
      ["2026-11-04", ["08:20", "15:30"]], // 6h
      ["2026-11-05", ["08:20", "17:40"]], // 8h
      ["2026-11-06", ["08:20", "17:40"]], // 8h
      ["2026-11-07", ["08:30", "12:00"]], // 토 3.5h
      ["2026-11-08", []],
    ]);
    const [w] = computeWeeks(days, "2026-11-02", "2026-11-08");
    expect(w.total).toBe(10 * 60 + 9 * 60 + 6 * 60 + 8 * 60 + 8 * 60 + 210 + 5 * 10); // 평일 08:20 출근 10분씩
    expect(w.overtime).toBe(w.total - 2400);
    expect(w.evening).toBe(180);
    expect(weekMonth(w)).toBe("2026-11");
  });
  it("파일에 없는 평일은 보통 하루로 보고 표시", () => {
    const w = computeWeeks(new Map([["2026-11-01", []]]), "2026-11-01", "2026-11-01", DEFAULT_FP_RULES, { from: "2026-11-01", to: "2026-11-01" })[0];
    expect(w.monday).toBe("2026-10-26");
    expect(w.noDataDays).toBe(5);
    expect(w.total).toBe(2400);
    expect(w.overtime).toBe(0);
  });
  it("마지막으로 올린 날 뒤는 8시간으로 채우지 않고, 그 뒤 주는 뺀다", () => {
    const days = new Map([["2026-12-14", ["08:30", "17:30"]]]);
    const ws = computeWeeks(days, "2026-12-14", "2026-12-27", DEFAULT_FP_RULES, undefined, "2026-12-14");
    expect(ws).toHaveLength(1);
    expect(ws[0].laterDays).toBe(6);
    expect(ws[0].noDataDays).toBe(0);
    expect(ws[0].total).toBe(480);
    expect(ws[0].overtime).toBe(0);
    // 고친 날은 마지막 기록 뒤라도 들어간다
    const fixed = computeWeeks(days, "2026-12-14", "2026-12-20", DEFAULT_FP_RULES, undefined, "2026-12-14", new Map([["2026-12-15", { in_at: "08:30", out_at: "17:30" }]]));
    expect([fixed[0].laterDays, fixed[0].total]).toEqual([5, 960]);
  });
  it("두 지점 파일을 이름으로 합친다", () => {
    const a = { from: "2026-11-02", to: "2026-11-02", people: [{ no: "1", name: "직원A", days: new Map([["2026-11-02", ["08:00"]]]) }] };
    const b = { from: "2026-11-02", to: "2026-11-03", people: [{ no: "9", name: "직원A", days: new Map([["2026-11-02", ["19:00"]], ["2026-11-03", []]]) }] };
    const m = mergeSheets([a, b]);
    expect(m.people.get("직원A")!.get("2026-11-02")).toEqual(["08:00", "19:00"]);
    expect(m.to).toBe("2026-11-03");
  });
});

describe("달 나누기: 마지막 일요일에서 끊는다", () => {
  it("걸친 주는 일요일이 든 달", () => {
    expect(weekMonth({ monday: "2026-10-26" })).toBe("2026-11"); // 10/26~11/1
    expect(weekMonth({ monday: "2026-11-23" })).toBe("2026-11"); // 11/23~11/29
    expect(weekMonth({ monday: "2026-11-30" })).toBe("2026-12"); // 11/30~12/6
  });
  it("그 달 계산 기간", () => {
    expect(monthPeriod("2026-11")).toEqual({ from: "2026-10-26", to: "2026-11-29" });
    expect(monthPeriod("2026-01")).toEqual({ from: "2025-12-29", to: "2026-01-25" });
    expect(monthPeriod("2026-05").to).toBe("2026-05-31"); // 말일이 일요일
    expect(monthPeriod("2026-06").from).toBe("2026-06-01");
  });
});
