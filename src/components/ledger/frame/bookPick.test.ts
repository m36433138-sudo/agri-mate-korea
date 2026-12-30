import { describe, expect, it } from "vitest";
import { fixRange, lastYear, periodKind, periodRange, periodText, readPickParams, shiftPeriod, tabParams, writePickParams } from "./bookPick";
import { money, parseMoney } from "./Money";
import { keyName } from "./shortcuts";

const today = "2026-12-30";
describe("조회 기간", () => {
  it("이번 달·지난달·분기·올해", () => {
    expect(periodRange("month", today)).toEqual(["2026-12-01", "2026-12-31"]);
    expect(periodRange("last", "2026-01-15")).toEqual(["2025-12-01", "2025-12-31"]);
    expect(periodRange("quarter", "2026-05-02")).toEqual(["2026-04-01", "2026-06-30"]);
    expect(periodRange("year", today)).toEqual(["2026-01-01", "2026-12-31"]);
    expect(periodKind("2026-11-01", "2026-11-30", today)).toBe("last");
    expect(periodKind("2026-11-01", "2026-11-29", today)).toBe("custom");
  });
  it("앞뒤 기간: 달로 맞으면 달만큼, 아니면 날수만큼", () => {
    expect(shiftPeriod("2026-03-01", "2026-03-31", -1)).toEqual(["2026-02-01", "2026-02-28"]);
    expect(shiftPeriod("2026-10-01", "2026-12-31", 1)).toEqual(["2027-01-01", "2027-03-31"]);
    expect(shiftPeriod("2026-01-01", "2026-12-31", -1)).toEqual(["2025-01-01", "2025-12-31"]);
    expect(shiftPeriod("2026-12-10", "2026-12-16", 1)).toEqual(["2026-12-17", "2026-12-23"]);
  });
  it("지난해 같은 기간은 달 끝을 따라간다", () => {
    expect(lastYear("2024-02-01", "2024-02-29")).toEqual(["2023-02-01", "2023-02-28"]);
    expect(lastYear("2026-01-01", "2026-12-30")).toEqual(["2025-01-01", "2025-12-30"]);
  });
  it("뒤집힌 날짜는 바로잡고 400일을 넘기지 않는다", () => {
    expect(fixRange("2026-12-31", "2026-12-01")).toEqual(["2026-12-01", "2026-12-31"]);
    expect(fixRange("2025-01-01", "2026-12-31")).toEqual(["2025-01-01", "2026-02-04"]);
  });
  it("읽는 글", () => {
    expect(periodText("2026-12-01", "2026-12-31")).toBe("2026년 12월");
    expect(periodText("2026-10-01", "2026-12-31")).toBe("2026년 4분기");
    expect(periodText("2026-01-01", "2026-12-31")).toBe("2026년");
    expect(periodText("2026-12-01", "2026-12-15")).toBe("2026.12.01 ~ 12.15");
    expect(periodText("2025-12-20", "2026-01-10")).toBe("2025.12.20 ~ 2026.01.10");
    expect(periodText("2026-12-30", "2026-12-30")).toBe("2026.12.30");
  });
});
describe("주소와 조건", () => {
  it("주소가 먼저, 없으면 지난번 것, 그것도 없으면 처음 기간", () => {
    expect(readPickParams(new URLSearchParams("co=c1&br=장흥&from=2026-11-01&to=2026-11-30"), { company: "c9" }, today)).toEqual({ company: "c1", branch: "장흥", from: "2026-11-01", to: "2026-11-30" });
    expect(readPickParams(new URLSearchParams(), { company: "c9", kind: "year" }, today)).toEqual({ company: "c9", branch: "", from: "2026-01-01", to: "2026-12-31" });
    expect(readPickParams(new URLSearchParams(), { kind: "custom", from: "2026-12-05", to: "2026-12-07" }, today).from).toBe("2026-12-05");
    expect(readPickParams(new URLSearchParams("from=x&to=2026-13-40&br=서울"), {}, today, "year")).toEqual({ company: "", branch: "", from: "2026-01-01", to: "2026-12-31" });
  });
  it("이번 달이면 날짜를 주소에 적지 않는다", () => {
    expect(writePickParams(new URLSearchParams("tab=trial&acc=108"), { company: "", branch: "", from: "2026-12-01", to: "2026-12-31" }, today).toString()).toBe("tab=trial&acc=108");
    expect(writePickParams(new URLSearchParams("tab=trial"), { company: "c1", branch: "강진", from: "2026-01-01", to: "2026-12-31" }, today).toString()).toBe("tab=trial&co=c1&br=%EA%B0%95%EC%A7%84&from=2026-01-01&to=2026-12-31");
  });
  it("탭을 바꾸면 조회 조건만 남는다", () => {
    const prev = new URLSearchParams("tab=account&co=c1&from=2026-11-01&to=2026-11-30&acc=108&q=고객가");
    expect(tabParams(prev, "trial", "entry").toString()).toBe("tab=trial&co=c1&from=2026-11-01&to=2026-11-30");
    expect(tabParams(prev, "entry", "entry").toString()).toBe("co=c1&from=2026-11-01&to=2026-11-30");
    expect(tabParams(prev, "account", "entry", { acc: "251", q: null }).get("acc")).toBe("251");
  });
});
describe("금액과 키", () => {
  it("음수는 −, 0 은 -, 모르면 빈칸", () => {
    expect([money(1234567), money(-500), money(0), money(null), money(0, "0"), money(0.4)]).toEqual(["1,234,567", "−500", "-", "", "0", "-"]);
    expect([parseMoney("1,234,567원"), parseMoney("−500"), parseMoney(" 12 000 "), parseMoney(""), parseMoney("12a"), parseMoney("1.5")]).toEqual([1234567, -500, 12000, null, null, null]);
  });
  it("키 이름", () => {
    expect(keyName({ key: "s", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe("Ctrl+S");
    expect(keyName({ key: "Enter", ctrlKey: false, metaKey: true, altKey: false, shiftKey: false })).toBe("Ctrl+Enter");
    expect(keyName({ key: "F2", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBe("F2");
    expect(keyName({ key: "/", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBe("/");
  });
});
