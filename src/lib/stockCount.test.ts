import { describe, expect, it } from "vitest";
import * as C from "./stockCount";

const part = (code: string, main: string | null, qty = 1, over: Partial<C.CountPart> = {}): C.CountPart => ({ code, name: `부품 ${code}`, qty, main, sub: null, alt: null, ...over });
const entry = (code: string, over: Partial<C.CountEntry> = {}): C.CountEntry => ({
  id: 1, code, key: "k", spot: null, system: 1, counted: 1, mainBefore: null, subBefore: null, mainAfter: null, subAfter: null, made: false, userId: "u", who: "직원가", at: "2026-12-10T01:00:00Z", memo: null, undone: false, name: code, ...over,
});
const outline = (plan: C.PlanColumn[]) => plan.map((c) => `${c.key}: ${c.bays.map((b) => `${b.name}[${b.spots.map((s) => `${s.name}(${s.items.map((i) => (i.role === "home" ? i.code : `${i.role}:${i.code}`)).join(",")})`).join(" ")}]`).join(" ")}`);

describe("세는 순서", () => {
  it("열 → 앞 번호 → 자리를 숫자로 늘어놓는다 (Q1-4 → Q1-10 → Q2-1 → Q10-1)", () => {
    const plan = C.buildPlan([part("a", "Q10-1"), part("b", "Q2-1"), part("c", "Q1-10"), part("d", "Q1-4"), part("e", "JA1-1"), part("f", "바닥"), part("g", null)]);
    expect(outline(plan)).toEqual(["JA: JA1[JA1-1(e)]", "Q: Q1[Q1-4(d) Q1-10(c)] Q2[Q2-1(b)] Q10[Q10-1(a)]", "기타: 기타[바닥(f)]", "위치 없음: 위치 없음[(g)]"]);
    expect(plan[1].bays[0].range).toBe("4~10");
  });
  it("위치도 수량도 없는 부품은 셀 것이 없다. 마이너스는 센다", () => {
    expect(C.buildPlan([part("a", null, 0), part("b", null, -2)])[0].codes).toEqual(["b"]);
    expect(C.buildPlan([part("a", null, 0)], [entry("a", { system: 2, counted: 0 })])[0].codes).toEqual(["a"]); // 세어서 0이 된 것은 남긴다
  });
  it("위치가 두 곳이면 첫 위치에서 한 번만 세고, 둘째 위치에는 안내로", () => {
    const plan = C.buildPlan([part("a", "Q1-4", 3, { sub: "S3-2" }), part("b", "S3-2")]);
    expect(outline(plan)).toEqual(["Q: Q1[Q1-4(a)]", "S: S3[S3-2(b,also:a)]"]);
    expect(plan.flatMap((c) => c.codes)).toEqual(["a", "b"]);
    expect(C.buildPlan([part("a", null, 1, { sub: "S3-2" })])[0].codes).toEqual(["a"]); // 둘째 위치만 적힌 것
  });
  it("세다가 옮긴 부품은 옛 자리에 흔적이 남고, 새 자리에서 센 것으로 친다", () => {
    const moved = entry("a", { mainBefore: "S3-2", mainAfter: "Q1-4" });
    const plan = C.buildPlan([part("a", "Q1-4"), part("b", "S3-2")], [moved]);
    expect(outline(plan)).toEqual(["Q: Q1[Q1-4(a)]", "S: S3[S3-2(b,moved:a)]"]);
    expect(outline(C.buildPlan([part("a", "Q1-4")], [entry("a", { mainAfter: "Q1-4" })]))[1]).toBe("위치 없음: 위치 없음[(moved:a)]");
    expect(outline(C.buildPlan([part("a", "Q1-4")], [entry("a", { made: true, mainAfter: "Q1-4" })]))).toEqual(["Q: Q1[Q1-4(a)]"]);
  });
  it("고른 열만", () => expect(C.buildPlan([part("a", "Q1-1"), part("b", "S1-1"), part("c", null)], [], ["S", C.NONE_COL]).map((c) => c.key)).toEqual(["S", "위치 없음"]));
  it("위치 없는 부품은 30개씩 끊는다", () => {
    const plan = C.buildPlan(Array.from({ length: 65 }, (_, i) => part(`p${String(i).padStart(2, "0")}`, null)));
    expect(plan[0].bays.map((b) => [b.name, b.codes.length])).toEqual([["1~30번째", 30], ["31~60번째", 30], ["61~65번째", 5]]);
  });
  it("다음 칸은 뒤에서 먼저, 없으면 건너뛴 앞 칸. 다음 열은 내 열 먼저", () => {
    const [q, s, t] = C.buildPlan([part("a", "Q1-1"), part("b", "Q2-1"), part("c", "Q3-1"), part("d", "S1-1"), part("e", "T1-1")]);
    const done = (list: string) => (c: string) => list.includes(c);
    expect(C.nextBay(q, null, done(""))?.name).toBe("Q1");
    expect(C.nextBay(q, "Q|2", done("b"))?.name).toBe("Q3");
    expect(C.nextBay(q, "Q|3", done("bc"))?.name).toBe("Q1");
    expect(C.nextBay(q, "Q|3", done("abc"))).toBeNull();
    expect(C.nextColumn([q, s, t], "Q", done("abc"))?.key).toBe("S");
    expect(C.nextColumn([q, s, t], "Q", done("abc"), ["T"])?.key).toBe("T");
    expect(C.nextColumn([q, s, t], "T", done("e"))?.key).toBe("Q");
    expect(C.nextColumn([q, s, t], "Q", done("abcde"))).toBeNull();
  });
  it("5,000개도 금방 짠다", () => {
    const many = Array.from({ length: 5000 }, (_, i) => part(`c${i}`, `${"ABCDEFGHJK"[i % 10]}${i % 33}-${i % 20}`));
    const t = performance.now();
    expect(C.buildPlan(many).flatMap((c) => c.codes)).toHaveLength(5000);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe("열 고르기", () => {
  const order = ["A", "AA", "B", "C", "JA", "JB", "JC", "기타"];
  it("범위는 화면에 보이는 순서 그대로", () => {
    expect(C.pickRange(order, "A", "C")).toEqual(["A", "AA", "B", "C"]);
    expect(C.pickRange(order, "JC", "JA")).toEqual(["JA", "JB", "JC"]);
    expect(C.pickRange(order, "A", "없음")).toEqual([]);
  });
  it("글로 줄이기", () => {
    expect([C.columnsText(null, order), C.columnsText([...order].reverse(), order)]).toEqual(["전체 열", "전체 열"]);
    expect(C.columnsText(["A", "AA", "B", "JA", "JB", "Z"], order)).toBe("A~B, JA, JB, Z");
  });
  it("맡은 열", () => {
    const people = [{ name: "직원가", user_id: "u1", columns: ["A", "B"] }, { name: "직원나", user_id: "u2", columns: null }, { name: "직원다", user_id: null, columns: ["A"] }];
    expect([C.myColumns(people, "u1"), C.myColumns(people, "u2"), C.myColumns(people, "u9"), C.myColumns(people, null)]).toEqual([["A", "B"], null, undefined, undefined]);
    expect(C.ownersOf(people, "A")).toEqual(["직원가", "직원다"]);
  });
});

describe("기간과 권하기", () => {
  it("이름과 남은 날", () => {
    expect([C.defaultTitle("2026-06-30"), C.defaultTitle("2026-07-01")]).toEqual(["2026년 상반기 재고 실사", "2026년 하반기 재고 실사"]);
    const c = { starts_on: "2026-12-10", ends_on: "2026-12-20" };
    expect(["2026-12-08", "2026-12-10", "2026-12-20", "2026-12-23"].map((d) => C.periodState(c, d).text)).toEqual(["2일 뒤 시작", "10일 남음", "오늘까지", "3일 지남"]);
  });
  it("6개월이 지났거나 한 번도 없으면 권하고, 진행 중이면 권하지 않는다", () => {
    const closed = { branch: "강진" as const, status: "closed" as const, closed_at: "2026-06-20T16:00:00Z" }; // 한국 6월 21일
    expect(C.suggestCount([closed], "강진", "2026-12-20")).toBeNull();
    expect(C.suggestCount([closed], "강진", "2026-12-21")).toEqual({ last: "2026-06-21" });
    expect(C.suggestCount([closed], "장흥", "2026-12-20")).toEqual({ last: null });
    expect(C.suggestCount([closed, { branch: "강진", status: "open", closed_at: null }], "강진", "2027-12-20")).toBeNull();
    expect(C.suggestCount([{ ...closed, closed_at: "2026-08-31T03:00:00Z" }], "강진", "2027-02-27")).toBeNull();
    expect(C.suggestCount([{ ...closed, closed_at: "2026-08-31T03:00:00Z" }], "강진", "2027-02-28")).not.toBeNull();
  });
});

describe("찾기와 위치 적기", () => {
  const parts = [part("1A8062-12345", "Q1-4"), part("1A8062-12346", "Q1-5", 0), part("22217-160000", "Q1-10", 3, { name: "평와셔 16" }), part("X12345", "S3-2"), part("120252", "바닥", 1, { alt: "1A8062-99999" })];
  it("하이픈 없이, 뒷자리만, 이름으로", () => {
    expect(C.findParts(parts, "1a806212345").map((p) => p.code)).toEqual(["1A8062-12345"]);
    expect(C.findParts(parts, "12345").map((p) => p.code)).toEqual(["1A8062-12345", "X12345"]);
    expect(C.findParts(parts, "와셔 16").map((p) => p.code)).toEqual(["22217-160000"]);
    expect(C.findParts(parts, "1A8062-99999").map((p) => p.code)).toEqual(["120252"]);
    expect(C.findParts(parts, "1")).toEqual([]);
  });
  it("위치 추천은 앞뒤 자리, 치면 그걸로 시작하는 자리", () => {
    const names = C.spotNames(parts);
    expect(names).toEqual(["Q1-4", "Q1-5", "Q1-10", "S3-2", "바닥"]);
    expect(C.suggestSpots(names, "", "Q1-5")).toEqual(["Q1-4", "Q1-10", "S3-2", "바닥"]);
    expect(C.suggestSpots(names, "", "Q1-5", 2)).toEqual(["Q1-4", "Q1-10"]);
    expect(C.suggestSpots(["B2-1", "B2-2", "Q1-1", "Q1-3", "Q1-9"], "", "Q1-1", 2)).toEqual(["Q1-3", "Q1-9"]); // 바로 앞이어도 다른 열은 나중
    expect(C.suggestSpots(names, "q1-", null)).toEqual(["Q1-4", "Q1-5", "Q1-10"]);
    expect(C.suggestSpots(names, "Q1-5", null)).toEqual([]);
    expect(C.typeLoc("ｑ1-4")).toBe("Q1-4");
    expect([C.locProblem("Q1-4-55-6"), C.locProblem("Q1-4-5-6")]).toEqual(["위치는 8자까지예요 (얀마 전산 규칙)", null]);
  });
});

describe("결과", () => {
  const raw = (over: Record<number, unknown>): C.ResultRaw => Object.assign(["A-1", "볼트", "Q1-4", 5, 5, 0, "Q1-4", "Q1-4", null, null, false, "직원가", "2026-12-10T01:30:00Z", null, 1000, null], over) as C.ResultRaw;
  const rows = [raw({}), raw({ 0: "A-2", 4: 3, 5: -2, 15: 600 }), raw({ 0: "A-3", 4: 9, 5: 4, 7: "Q1-5", 14: 100 }), raw({ 0: "A-4", 7: "S1-1" }), raw({ 0: "A-5", 3: 0, 4: 2, 5: 2, 6: null, 10: true, 14: 50 })].map(C.readResult);
  it("맞음·수량·위치·새로 찾음과 금액", () => {
    expect(C.sumResult(rows)).toEqual({ same: 1, qty: 2, moved: 2, made: 1, up: 6, down: 2, upAmount: 500, downAmount: 2000, upCost: 0, downCost: 1200, noCost: 2 });
    expect(C.worstFirst(rows).map((r) => r.code)).toEqual(["A-2", "A-3", "A-5", "A-4"]);
    expect(rows.map(C.resultKind)).toEqual(["맞음", "수량 다름", "수량 다름 · 위치 다름", "위치 다름", "새로 찾음"]);
  });
  it("엑셀 표: 원가는 볼 수 있을 때만, 안 센 부품도 같이", () => {
    const a = C.resultSheet(rows, [part("Z", "Z1-1", 7)], false), b = C.resultSheet(rows, [], true);
    expect(a.every((r) => r.length === 14)).toBe(true); expect(b.every((r) => r.length === 16)).toBe(true);
    expect(a[2].slice(0, 11)).toEqual(["수량 다름", "A-2", "볼트", "Q1-4", 5, 3, -2, "Q1-4", "Q1-4", 1000, -2000]);
    expect(a.at(-1)!.slice(0, 5)).toEqual(["안 셈", "Z", "부품 Z", "Z1-1", 7]);
    expect(a[1][12]).toBe("2026-12-10 10:30");
    expect(a[0].join()).not.toContain("원가");
  });
  it("한 일을 글로", () => {
    expect(["Q1-4", "Q1-3", "S6", "Q10", "B.K", "바닥", "선반대", "창틀"].map(C.ro)).toEqual(["Q1-4로", "Q1-3으로", "S6으로", "Q10으로", "B.K로", "바닥으로", "선반대로", "창틀로"]);
    expect(["S3-2", "S3-13", "Q1", "B.K"].map(C.ieyo)).toEqual(["S3-2예요", "S3-13이에요", "Q1이에요", "B.K예요"]);
    expect(C.entryText(entry("a", { mainBefore: "Q1", mainAfter: "Q1" }))).toBe("1개 맞음");
    expect(C.entryText(entry("a", { system: 5, counted: 3, mainBefore: null, mainAfter: "Q1-4" }))).toBe("5 → 3개 · 위치 없음 → Q1-4");
    expect(C.entryText(entry("a", { made: true, counted: 2 }))).toBe("새로 넣음 2개");
  });
});
