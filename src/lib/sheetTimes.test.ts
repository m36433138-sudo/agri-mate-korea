import { describe, expect, it } from "vitest";
import {
  compareMode, compareSheetToFp, deltaText, fpSide, parseSheetDate, parseSheetTab, parseSheetTime, sheetRuleOvertime,
} from "./sheetTimes";

const HEAD = ["날짜", "출근 시간", "퇴근 시간", "오전 초과", "오후 초과", "일일 합계", "", "연도별 초과근무 합계"];

describe("parseSheetDate", () => {
  it("reads the shapes staff type", () => {
    expect(parseSheetDate("2025-10-31")).toEqual({ y: 2025, m: 10, d: 31 });
    expect(parseSheetDate("25-11-14")).toEqual({ y: 2025, m: 11, d: 14 });
    expect(parseSheetDate("10-2")).toEqual({ y: null, m: 10, d: 2 });
    expect(parseSheetDate("04-18")).toEqual({ y: null, m: 4, d: 18 });
    expect(parseSheetDate("10/31")).toEqual({ y: null, m: 10, d: 31 });
    expect(parseSheetDate("9/5")).toEqual({ y: null, m: 9, d: 5 });
    expect(parseSheetDate("11월 7일")).toEqual({ y: null, m: 11, d: 7 });
    expect(parseSheetDate("2026. 11. 7.")).toEqual({ y: 2026, m: 11, d: 7 });
  });
  it("rejects headers and impossible dates", () => {
    expect(parseSheetDate("날짜")).toBeNull();
    expect(parseSheetDate("13-1")).toBeNull();
    expect(parseSheetDate("11-31")).toBeNull();
    expect(parseSheetDate("")).toBeNull();
  });
});

describe("parseSheetTime", () => {
  it("reads 24h, seconds and 오전/오후", () => {
    expect(parseSheetTime("6:20")).toBe(380);
    expect(parseSheetTime("07:12")).toBe(432);
    expect(parseSheetTime("18:00:00")).toBe(1080);
    expect(parseSheetTime("오전 8:00:00")).toBe(480);
    expect(parseSheetTime("오후 6:30:00")).toBe(1110);
    expect(parseSheetTime("오전 12:10:00")).toBe(10);
    expect(parseSheetTime("0:00")).toBe(0);
  });
  it("ignores text", () => {
    expect(parseSheetTime("")).toBeNull();
    expect(parseSheetTime("반차")).toBeNull();
    expect(parseSheetTime("25:00")).toBeNull();
  });
});

describe("parseSheetTab", () => {
  it("fills missing years from the rows around and finds the settled line", () => {
    const values = [
      HEAD,
      ["2025-11-20", "08:00", "21:00", "", "", "", "", "월", "2025년"],
      ["11-21", "오전 8:00:00", "22:00", "", "", "", "", "1월", "0:00:00"],
      ["3-2", "8:00", "18:00", "", "", "", "", "합계", "54:30:00"],
      ["10-27", "08:30", "18:30", "", "", "", "165:08:00"],
      ["10-28", "08:00", "18:00"],
      ["09-18", "08:07", "18:06"], // 늦게 적은 줄 (같은 해)
      ["11-07", "08:20", "18:00", "", "", "", "", "34.5"],
      ["11-10", "08:30", "18:00", "", "", "", "대체휴일근무"],
      [],
      ["11-12", "08:15"],
    ];
    const tab = parseSheetTab(values, "2026-12-16");
    expect(tab.days.map((d) => d.date)).toEqual([
      "2025-11-20", "2025-11-21", "2026-03-02", "2026-10-27", "2026-10-28", "2026-09-18", "2026-11-07", "2026-11-10", "2026-11-12",
    ]);
    expect(tab.days[1].inAt).toBe("08:00");
    expect(tab.cutoffs.map((c) => [c.date, c.text])).toEqual([["2026-10-27", "165:08:00"], ["2026-11-07", "34.5"]]);
    expect(tab.settledRow).toBe(8);
    expect(tab.days.find((d) => d.date === "2026-11-10")?.note).toBe("대체휴일근무");
    expect(tab.days.at(-1)).toMatchObject({ inAt: "08:15", outAt: null, row: 11 });
  });
  it("anchors a tab without any year to the latest year not after today", () => {
    const tab = parseSheetTab([HEAD, ["12-30", "08:00", "18:00"], ["1-2", "08:00", "18:00"]], "2026-01-05");
    expect(tab.days.map((d) => d.date)).toEqual(["2025-12-30", "2026-01-02"]);
    const later = parseSheetTab([HEAD, ["11-28", "08:00", "18:00"], ["12-20", "08:00", "18:00"]], "2026-12-16");
    expect(later.days.map((d) => d.date)).toEqual(["2025-11-28", "2025-12-20"]);
  });
});

describe("fpSide", () => {
  it("first and last stamp, single stamp split at noon, fixes win", () => {
    expect(fpSide(["07:09", "12:30", "18:08"])).toMatchObject({ inAt: "07:09", outAt: "18:08" });
    expect(fpSide(["08:35"])).toMatchObject({ inAt: "08:35", outAt: null });
    expect(fpSide(["17:52", "17:55"])).toMatchObject({ inAt: null, outAt: "17:52" });
    expect(fpSide([])).toMatchObject({ inAt: null, outAt: null });
    expect(fpSide(["08:35"], { in_at: "08:00", out_at: "19:00" })).toMatchObject({ inAt: "08:00", outAt: "19:00", fixed: true });
  });
});

describe("sheetRuleOvertime", () => {
  it("weekday: before 08:30 only when out after 17:00, plus after 18:00", () => {
    expect(sheetRuleOvertime("2026-11-04", "08:10", "19:00")).toBe(20 + 60); // 수
    expect(sheetRuleOvertime("2026-06-30", "08:20", "17:00")).toBe(0);
    expect(sheetRuleOvertime("2026-07-03", "08:10", "17:10")).toBe(20);
    expect(sheetRuleOvertime("2026-11-04", "08:30", "0:00")).toBe(6 * 60); // 자정까지
  });
  it("weekend and holiday: the whole day", () => {
    expect(sheetRuleOvertime("2026-11-07", "08:20", "18:00")).toBe(580); // 토
    expect(sheetRuleOvertime("2026-11-04", "08:20", null)).toBeNull();
  });
});

describe("compareSheetToFp", () => {
  const sheet = parseSheetTab([
    HEAD,
    ["2026-10-29", "07:10", "18:00"],
    ["2026-10-30", "06:00", "18:00", "", "", "", "12:30:00"],
    ["2026-11-02", "08:30", "18:00"],
    ["2026-11-03", "08:30", "18:00"],
    ["2026-11-04", "08:00", "18:00"],
    ["2026-11-05", "08:20", "20:00"],
    ["2026-11-05", "08:20", "21:00"],
    ["2026-11-09", "07:40"],
    ["2026-11-10", "07:40"],
  ], "2026-12-16");
  const stamps = new Map<string, string[]>([
    ["2026-10-29", ["07:09", "18:08"]],
    ["2026-10-30", ["06:00", "18:16"]],
    ["2026-10-31", ["08:35", "16:00"]],
    ["2026-11-02", ["08:35"]],
    ["2026-11-03", []],
    ["2026-11-04", ["08:15", "17:52"]],
    ["2026-11-05", ["08:20", "21:05"]],
    ["2026-11-06", ["08:30", "18:00"]],
    ["2026-11-09", ["07:41", "18:21"]],
    ["2026-11-10", ["07:41"]],
  ]);
  const rows = compareSheetToFp({ sheet, stamps, from: "2026-10-26", to: "2026-11-29", covered: { from: "2026-10-29", to: "2026-11-10" }, tolerance: 10 });
  const byDate = new Map(rows.map((r) => [r.date, r]));
  it("classifies each day", () => {
    expect(byDate.get("2026-10-29")?.kind).toBe("same");
    expect(byDate.get("2026-10-30")).toMatchObject({ kind: "diff", dIn: 0, dOut: 16, settled: true, sheetOt: 150, fpOt: 166 });
    expect(byDate.get("2026-10-31")?.kind).toBe("noSheet");
    expect(byDate.get("2026-11-02")).toMatchObject({ kind: "oneStamp", dIn: 5, dOut: null, settled: false, missing: { fp: ["out"], sheet: [] } });
    expect(byDate.get("2026-11-03")?.kind).toBe("noStamp");
    expect(byDate.get("2026-11-04")).toMatchObject({ kind: "diff", dIn: 15, dOut: -8, sheetOt: 30, fpOt: 15 });
    expect(byDate.get("2026-11-05")).toMatchObject({ kind: "same", dupRows: [7, 8] });
    expect(byDate.get("2026-11-06")?.kind).toBe("noSheet");
    // 시트에 출근만 적고 퇴근을 안 적은 날 = 시트에 없음 / 둘 다 출근만이면 같음
    expect(byDate.get("2026-11-09")).toMatchObject({ kind: "noSheet", missing: { fp: [], sheet: ["out"] } });
    expect(byDate.get("2026-11-10")?.kind).toBe("same");
    expect(rows.every((r) => r.date >= "2026-10-29" && r.date <= "2026-11-10")).toBe(true);
  });
  it("summarises who can be compared", () => {
    expect(compareMode(rows)).toMatchObject({ mode: "both" });
    const sheetOnly = compareSheetToFp({ sheet, stamps: new Map(), from: "2026-10-26", to: "2026-11-29", covered: { from: "2026-10-29", to: "2026-11-06" }, tolerance: 10 });
    expect(compareMode(sheetOnly).mode).toBe("sheetOnly");
    const stampOnly = compareSheetToFp({ sheet: null, stamps, from: "2026-10-26", to: "2026-11-29", covered: { from: "2026-10-29", to: "2026-11-06" }, tolerance: 10 });
    expect(compareMode(stampOnly).mode).toBe("stampOnly");
    expect(compareSheetToFp({ sheet, stamps, from: "2026-10-26", to: "2026-11-29", covered: null, tolerance: 10 })).toEqual([]);
  });
});

describe("deltaText", () => {
  it("formats minutes", () => {
    expect(deltaText(12)).toBe("+12분");
    expect(deltaText(-65)).toBe("-1시간 5분");
    expect(deltaText(120)).toBe("+2시간");
    expect(deltaText(0)).toBe("같음");
    expect(deltaText(null)).toBe("");
  });
});
