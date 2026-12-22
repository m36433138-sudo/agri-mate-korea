import { describe, expect, it } from "vitest";
import { bayRange, buildLocIndex, compareLocText, findLoc, groupSpots, kinds, parseLoc, parseLocQuery, stockedKinds, type LocRow } from "./partLocation";

const row = (part_code: string, location_main: string | null, quantity: number | null = 1, location_sub: string | null = null): LocRow => ({ part_code, quantity, location_main, location_sub });
const sorted = (list: string[]) => [...list].sort(compareLocText);

describe("위치 순서", () => {
  it("글자가 아니라 숫자로 견준다: Q1-4 다음이 Q10-1이 아니다", () => {
    expect(sorted(["Q10-1", "Q2-1", "Q1-10", "Q1-4", "Q1-1", "Q11-2"])).toEqual(["Q1-1", "Q1-4", "Q1-10", "Q2-1", "Q10-1", "Q11-2"]);
  });
  it("열이 다르면 열 이름 순서, 번호 없는 것이 먼저, 글자(F)는 번호 뒤, 안 적은 것과 한글은 맨 뒤", () => {
    expect(sorted(["", "공장", "QT1-1", "Q1-F", "Q1-9", "Q1", "Q", "S1-1", "BK"])).toEqual(["BK", "Q", "Q1", "Q1-9", "Q1-F", "QT1-1", "S1-1", "공장", ""]);
  });
  it("손으로 적은 모양도 같은 틀로 읽는다", () => {
    for (const s of ["Q1-20", "q1-20..", "Q1~20", "Q1_20", "Q 1-20", "Q-1-20", "Q1--20", "Ｑ１－２０"]) expect(parseLoc(s), s).toEqual({ col: "Q", tokens: [1, 20] });
    expect(parseLoc("B.K")).toEqual({ col: "BK", tokens: [] });
    expect(parseLoc("Z열")).toEqual({ col: "Z", tokens: [] });
    expect(parseLoc("X18-ROOF")).toEqual({ col: "X", tokens: [18, "ROOF"] });
    expect(parseLoc("고객가 부품")).toEqual({ col: "", tokens: [] });
    expect(parseLoc("3958")).toEqual({ col: "", tokens: [] });
    expect(parseLoc("  ")).toBeNull();
  });
});

describe("검색칸 글이 위치인지", () => {
  it("열·앞 번호·위치를 알아본다", () => {
    expect(parseLocQuery("q")).toMatchObject({ col: "Q", tokens: [], explicit: false });
    expect(parseLocQuery("Q열")).toMatchObject({ col: "Q", tokens: [], explicit: true });
    expect(parseLocQuery("q1열")).toMatchObject({ col: "Q", tokens: [1], explicit: true });
    expect(parseLocQuery("Q열 1-4")).toMatchObject({ col: "Q", tokens: [1, 4], explicit: true });
    expect(parseLocQuery("q1-")).toMatchObject({ col: "Q", tokens: [1] });
    expect(parseLocQuery("JF 3 12")).toMatchObject({ col: "JF", tokens: [3, 12] });
    expect(parseLocQuery("W-ROOF")).toMatchObject({ col: "W", tokens: ["ROOF"] });
    expect(parseLocQuery("V1-F")).toMatchObject({ col: "V", tokens: [1, "F"] });
  });
  it("품번과 낱말은 위치가 아니다", () => {
    for (const s of ["1X7230-51420", "129961-77200", "RE504836", "JD4045", "YR6D", "오일필터", "OIL SEAL", "", "77200", "행열"]) expect(parseLocQuery(s), s).toBeNull();
  });
});

describe("창고 정리", () => {
  const index = buildLocIndex([
    row("A-1", "Q10-1"), row("A-2", "Q1-4"), row("A-3", "Q1-4..", 0), row("A-4", "Q1-10", 3, "X-1"), row("A-5", "Q2-1"), row("A-6", "Q1-1"),
    row("A-7", "QT1-1"), row("A-8", "X-1"), row("A-9", null), row("B-1", "공장"), row("B-2", "Q"), row("B-3", "Q1-4", 2, "Q1-4"),
  ]);
  it("열·앞 번호가 숫자 순서이고, 위치가 두 곳인 부품은 두 곳에 다 나온다", () => {
    expect(index.columns.map((c) => c.col)).toEqual(["Q", "QT", "X"]);
    const q = index.columns[0];
    expect(q.bays.map((b) => b.name)).toEqual(["번호 없음", "Q1", "Q2", "Q10"]);
    expect(q.bays[1]).toMatchObject({ from: 1, to: 10 });
    expect(bayRange(q)).toBe("Q1 ~ Q10");
    expect([kinds(q.entries), stockedKinds(q.entries)]).toEqual([8, 7]);
    expect(index.columns[2].entries.map((e) => e.code)).toEqual(["A-4", "A-8"]);
    expect(index.columns[2].bays[0].name).toBe("X-1");
    expect([index.none, index.other.length]).toEqual([1, 1]);
  });
  it("같은 위치끼리 묶고, 같은 곳을 두 번 적은 부품은 한 번만", () => {
    expect(groupSpots(index.columns[0].bays[1].entries).map((g) => [g.name, g.entries.map((e) => e.code)])).toEqual([["Q1-1", ["A-6"]], ["Q1-4", ["A-2", "A-3", "B-3"]], ["Q1-10", ["A-4"]]]);
  });
  it("Q1은 Q10을 끌고 오지 않는다", () => {
    const hit = findLoc(index, parseLocQuery("q1")!);
    expect(hit?.kind === "bay" && hit.bay.entries.map((e) => e.code)).toEqual(["A-6", "A-2", "A-3", "B-3", "A-4"]);
  });
  it("위치 하나, 빈 위치, 없는 앞 번호·열", () => {
    const spot = findLoc(index, parseLocQuery("Q1-4")!);
    expect(spot?.kind === "spot" && [spot.name, spot.spot.length]).toEqual(["Q1-4", 3]);
    expect(findLoc(index, parseLocQuery("Q1-7")!)).toMatchObject({ kind: "bay", missing: "Q1-7" });
    expect(findLoc(index, parseLocQuery("Q40")!)).toBeNull();
    expect(findLoc(index, parseLocQuery("JF1-1")!)).toBeNull();
    expect(findLoc(index, parseLocQuery("x1")!)?.kind).toBe("bay");
  });
});
