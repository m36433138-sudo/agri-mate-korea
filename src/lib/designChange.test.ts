import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { branchesOf, codeRelation, exactRows, linkedCodes, nameMatch, pickPlan, similarParts, similarPatterns, type StockRow } from "./designChange";

let n = 0;
const row = (part_code: string, part_name: string, branch: string, quantity: number, location_main: string | null = null, extra: Partial<StockRow> = {}): StockRow =>
  ({ id: String(++n), part_code, part_name, part_name_en: null, alt_part_code: null, branch, quantity, location_main, location_sub: null, purchase_price: null, sales_price: null, ...extra });
const codes = (list: { code: string }[]) => list.map((s) => s.code);

describe("번호가 어떻게 다른가", () => {
  it("끝자리·앞 마디·끝 두 자리째·꼬리를 가린다", () => {
    expect(codeRelation("1E6A86-17541", "1E6A86-17543")).toBe("tail");
    expect(codeRelation("1A8061-19370", "1A8061-1937A")).toBe("tail");
    expect(codeRelation("1C7230-63300", "1C723C-63300")).toBe("head");
    expect(codeRelation("1C7520-87550", "1C7510-87551")).toBe("head");
    expect(codeRelation("129907-55801", "129907-55810")).toBe("tens");
    expect(codeRelation("194150-22250", "194150-22250-1")).toBe("suffix");
  });
  it("세 자리 이상 다르거나 얀마 번호가 아니면 비슷하다고 하지 않는다", () => {
    expect(codeRelation("1E6A80-17150", "1E9060-17150")).toBeNull();
    expect(codeRelation("1E6A80-17150", "1E6A80-24150")).toBeNull();
    expect(codeRelation("RE504836", "RE504837")).toBeNull();
    expect(codeRelation("1E6A80-17150", "1E6A80-17150")).toBeNull();
  });
  it("규격품(볼트·링)은 앞 마디가 다르면 다른 종류다", () => {
    expect(codeRelation("26706-100002", "26716-100002")).toBeNull();
    expect(codeRelation("22252-000470", "22252-000471")).toBe("tail");
  });
});

describe("이름이 같은 부품인가", () => {
  it("띄어쓰기·순서·ASSY 는 무시한다", () => {
    expect(nameMatch(["HITCH, DIVIDER RH"], ["HITCH,DIVIDER RH"])).toBe("same");
    expect(nameMatch(["EDGE,REAPING R ASSY"], ["REAPING EDGE ASSY,R"])).toBe("alike");
    expect(nameMatch(["클러치 케이블"], ["클러치케이블조합"])).toBe("alike");
  });
  it("왼쪽·오른쪽, 크기가 다르면 다른 부품", () => {
    expect(nameMatch(["RAIL, EXTENSION 8 L"], ["RAIL, EXTENSION 8 R"])).toBe("different");
    expect(nameMatch(["나이프(왼쪽)"], ["나이프(오른쪽)"])).toBe("different");
    expect(nameMatch(["PIN, SPRING 3.0X30"], ["PIN, SPRING 3.0X32"])).toBe("different");
    // 한글 이름이 같아도 영문에 L/R 이 갈려 있으면 다른 부품
    expect(nameMatch(["브라켓", "BRACKET, L"], ["브라켓", "BRACKET, R"])).toBe("different");
  });
  it("견줄 이름이 없으면 모른다", () => {
    expect(nameMatch([null], ["COVER"])).toBe("unknown");
    expect(nameMatch(["커버"], ["COVER"])).toBe("unknown");
  });
});

describe("같이 보여 줄 번호", () => {
  const base = { code: "1C7230-51420", name: "클러치케이블" };
  it("끝자리만 다른 번호는 이름이 조금 달라도 보여 주고, 앞 마디가 다른 번호는 이름이 맞아야 보여 준다", () => {
    const rows = [
      row("1C7230-51420", "WIRE, CLUTCH", "장흥", 0, "A-1"),
      row("1C7230-51421", "CABLE", "장흥", 2, "A-2"),
      row("1C723C-51420", "WIRE, CLUTCH", "강진", 1, "B-1"),
      row("1C7240-51420", "GEAR, BEVEL", "강진", 5, "B-9"),
      row("1C7230-51450", "BOLT", "장흥", 9),
      row("1C7230-51440", "WIRE, CLUTCH", "장흥", 1, "A-9"),
    ];
    const out = similarParts(base, rows);
    expect(codes(out)).toEqual(["1C7230-51421", "1C723C-51420", "1C7230-51440"]);
    expect(out[0]).toMatchObject({ how: "tail", names: "different", total: 2, branches: [{ branch: "장흥", loc: "A-2", qty: 2 }], diff: [11] });
    expect(out[1].diff).toEqual([5]);
  });
  it("규격품은 치수까지 같을 때만", () => {
    const rows = [row("22351-030030", "PIN, SPRING 3.0X30", "장흥", 4), row("22351-030032", "PIN, SPRING 3.0X32", "장흥", 4), row("22252-000470", "RING, 47", "장흥", 1), row("22252-000471", "RING, 47", "강진", 3)];
    expect(similarParts({ code: "22351-030030" }, rows)).toEqual([]);
    expect(codes(similarParts({ code: "22252-000470" }, rows))).toEqual(["22252-000471"]);
  });
  it("재고의 설계변경코드는 새 번호로 맨 앞에, 창고에 없어도 번호는 알려 준다", () => {
    const rows = [
      row("1A8060-04650", "연료탱크캡", "장흥", 0, "C-1", { alt_part_code: "1A8060-04600" }),
      row("1A8060-04600", "연료탱크캡조합", "장흥", 0, "C-2", { alt_part_code: "1A8060-04601" }),
      row("1A8060-04651", "BOLT", "장흥", 0),
    ];
    const out = similarParts({ code: "1A8060-04650" }, rows);
    expect(out.map((s) => [s.code, s.turn, s.branches.length])).toEqual([["1A8060-04600", "new", 1], ["1A8060-04601", "new", 0], ["1A8060-04651", null, 1]]);
    expect(similarParts({ code: "1A8060-04600" }, rows).find((s) => s.code === "1A8060-04650")?.turn).toBe("old");
  });
  it("도면이 자동으로 이은 짝은 번호도 이름도 딴판이면 뺀다. 직원이 이은 것은 그대로", () => {
    const rows = [row("119125-77010", "SENSOR", "장흥", 1), row("22117-080000", "WASHER", "장흥", 7)];
    const link = (source: string) => [{ old_code: "119125-77010", new_code: "22117-080000", kind: "설계변경", source }];
    expect(similarParts({ code: "119125-77010" }, rows, link("도면"))).toEqual([]);
    expect(codes(similarParts({ code: "119125-77010" }, rows, link("수동")))).toEqual(["22117-080000"]);
  });
  it("-YNK·-W 꼬리만 다른 번호도 같이, 재고 있는 것이 먼저", () => {
    const rows = [row("1A0750-40670", "BELT", "장흥", 0), row("1A0750-40671", "BELT", "장흥", 0), row("1A0750-40670-YNK", "BELT", "강진", 6, "D-3")];
    const out = similarParts({ code: "1A0750-40670" }, rows);
    expect(codes(out)).toEqual(["1A0750-40670-YNK", "1A0750-40671"]);
    expect(out[0].diff).toEqual([12, 13, 14, 15]);
  });
  it("존디어 번호는 꼬리와 이어 둔 번호만 (숫자가 비슷해도 딴 부품)", () => {
    const rows = [row("JD-RE504836", "OIL FILTER", "장흥", 3, "J-1"), row("RE504837", "SEAL", "장흥", 1), row("RE504836-A", "OIL FILTER", "강진", 1)];
    expect(exactRows("RE504836", rows).map((r) => r.part_code)).toEqual(["JD-RE504836"]);
    expect(codes(similarParts({ code: "RE504836" }, rows))).toEqual(["RE504836-A"]);
    expect(similarPatterns("RE504836")).toEqual([]);
  });
  it("이어진 번호는 돌고 돌아도 멈춘다", () => {
    const l = (o: string, w: string) => ({ old_code: o, new_code: w, kind: "설계변경", source: "수동" });
    expect([...linkedCodes("A-1", [l("A-1", "A-2"), l("A-2", "A-3"), l("A-3", "A-1")])]).toEqual([["A-2", "new"], ["A-3", "new"]]);
  });
  it("찾는 조건: 끝 두 자리·앞 마디, 규격품은 끝자리만", () => {
    expect(similarPatterns("1C7230-51420-YNK")).toEqual(["1C7230-514*", "*-5142*"]);
    expect(similarPatterns("22252-000470")).toEqual(["22252-00047*"]);
  });
});

describe("위치 순으로 모아 보기", () => {
  it("창고마다 위치 이름 순(숫자는 크기대로), 위치 없는 것은 맨 뒤", () => {
    const rows = [row("A0001-11111", "가", "장흥", 1, "J-10"), row("A0002-22222", "나", "장흥", 2, "J-2"), row("A0003-33333", "다", "장흥", 3), row("A0002-22222", "나", "강진", 1, "K-1")];
    const plan = pickPlan([{ code: "A0001-11111", need: 2 }, { code: "A0002-22222" }, { code: "A0003-33333" }], () => rows, () => []);
    expect(plan.branches.map((b) => [b.branch, b.spots.map((s) => s.loc)])).toEqual([["장흥", ["J-2", "J-10", ""]], ["강진", ["K-1"]]]);
    expect(plan.branches[0].spots[1]).toMatchObject({ need: 2, qty: 1, instead: null });
  });
  it("고른 번호가 없으면 재고 있는 바뀐 번호로, 그것도 없으면 없는 부품으로", () => {
    const rows = [row("1C7230-51420", "WIRE", "장흥", 0, "A-1"), row("1C7230-51421", "WIRE", "강진", 2, "B-1")];
    const plan = pickPlan([{ code: "1C7230-51420", name: "와이어" }, { code: "1C9999-00000", name: "없는 것" }], () => rows, (c) => similarParts({ code: c }, rows));
    expect(plan.branches).toEqual([{ branch: "강진", spots: [expect.objectContaining({ code: "1C7230-51421", loc: "B-1", instead: "1C7230-51420" })] }]);
    expect(codes(plan.missing)).toEqual(["1C9999-00000"]);
  });
  it("같은 창고에 두 줄이면 합치고 위치는 같이 적는다", () => {
    expect(branchesOf([row("X", "x", "장흥", 1, "A"), row("X", "x", "장흥", 2, "B"), row("X", "x", "강진", 0)])).toEqual([
      { branch: "장흥", qty: 3, loc: "A, B", price: null }, { branch: "강진", qty: 0, loc: "", price: null }]);
  });
});
