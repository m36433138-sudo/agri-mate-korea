import { describe, expect, it } from "vitest";
import { bookOf, figLabel, filterFigs, sheetName, type BookDiagram } from "./diagramBook";

const d = (id: string, title: string, model: string | null, sort: number, extra: Partial<BookDiagram> = {}): BookDiagram => ({
  id, title, model_name: model, kind: "diagram", sort_order: sort, created_at: "2026-01-01T00:00:00Z", manufacturer: null, ...extra,
});

describe("bookOf", () => {
  const all = [
    d("c", "YH6140 / YH7140 Fig.3. 엔진마운트", "YH6140 / YH7140", 3),
    d("a", "YH6140 / YH7140 Fig.1. 엔진관련", "YH6140 / YH7140", 1),
    d("b", "Fig.2", "YH6140/7140", 2), // 쓰는 방식만 다른 같은 기종
    d("x", "YH5101 Fig.1. 엔진관련", "YH5101", 1),
    d("p", "YH6140 / YH7140 그레인탱크", "YH6140 / YH7140", 0, { kind: "photo" }),
    d("l", "LS 도면", "YH6140 / YH7140", 0, { manufacturer: "LS" }),
  ];
  it("같은 기종·같은 구분·같은 제조사만 책 순서로", () => {
    expect(bookOf(all, all[0]).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("사진은 사진끼리", () => {
    expect(bookOf(all, all[4]).map((x) => x.id)).toEqual(["p"]);
  });
  it("기종이 없으면 책으로 묶지 않는다", () => {
    expect(bookOf(all, d("z", "낱장", null, 0))).toEqual([]);
  });
});

describe("sheetName", () => {
  const name = (t: string) => sheetName({ title: `${t} (YR8D)`, model_name: "YR8D" });
  it("영어를 빼면서 남은 빈 괄호와 짝 없는 괄호를 정리한다", () => {
    expect(name("Fig.111. 식부암조합 좌 (")).toBe("식부암조합 좌");
    expect(name("Fig.118. 히치 앞 ( )")).toBe("히치 앞");
    expect(name("Fig.214. 식부 로터 암 좌측 ( )( 고밀도 묘 )")).toBe("식부 로터 암 좌측 (고밀도 묘)");
    expect(name("Fig.76. 리어데크 (F 사양제외")).toBe("리어데크 (F 사양제외)");
    expect(name("Fig.130. 묘탑재대 조립 ( R")).toBe("묘탑재대 조립 (R)");
    expect(name("Fig.75. 데크 안 -")).toBe("데크 안");
  });
  it("온전한 이름은 그대로 둔다", () => {
    expect(name("Fig.41. H.S.T.")).toBe("H.S.T");
    expect(name("Fig.23. 미션케이스 (1)")).toBe("미션케이스 (1)");
  });
});

describe("figLabel", () => {
  it("앞의 기종명과 그림 번호를 걷어낸다", () => {
    expect(figLabel("AW6114 / AW7114 Fig.5. 연료탱크(2) (계속)", "AW6114 / AW7114")).toEqual({ no: "5", name: "연료탱크(2) (계속)" });
    expect(figLabel("YH6115·YH7115 엔진 Fig.1 실린더블럭", "YH6115 / YH7115")).toEqual({ no: "1", name: "엔진 실린더블럭" });
  });
  it("끝의 (기종)을 걷어낸다", () => {
    expect(figLabel("Fig.1. 회전 (MXK2000,2200)", "MXK2000,2200")).toEqual({ no: "1", name: "회전" });
    expect(figLabel("Fig 4 . (EG83)", "EG83")).toEqual({ no: "4", name: "" });
  });
  it("p.4 · WLZ 1. 같은 번호도", () => {
    expect(figLabel("WMZ4500N / WMZ5000N 입력축 부 p.4", "WMZ4500N / WMZ5000N")).toEqual({ no: "4", name: "입력축 부" });
    expect(figLabel("WLZ 1. 입력축부", "WLZ5700NX / WLZ6100NX / WLZ6500NW")).toEqual({ no: "1", name: "입력축부" });
  });
  it("번호가 없으면 이름만", () => {
    expect(figLabel("EL 로타리 명판", "EL 로타리")).toEqual({ no: null, name: "명판" });
  });
});

describe("filterFigs", () => {
  const rows = [
    { d: { title: "Fig.1 엔진" }, no: "1", name: "엔진" },
    { d: { title: "Fig.12 연료" }, no: "12", name: "연료" },
    { d: { title: "Fig.120 팬" }, no: "120", name: "팬" },
    { d: { title: "Fig.21 팬벨트" }, no: "21", name: "팬벨트" },
  ];
  it("숫자는 같은 번호 먼저, 그 숫자로 시작하는 번호 다음", () => {
    expect(filterFigs(rows, "12").map((r) => r.no)).toEqual(["12", "120"]);
    expect(filterFigs(rows, "fig 1").map((r) => r.no)).toEqual(["1", "12", "120"]);
  });
  it("글자는 이름에서", () => {
    expect(filterFigs(rows, "팬").map((r) => r.no)).toEqual(["120", "21"]);
  });
  it("그림 번호 없는 책은 숫자도 이름에서 찾는다 (존디어 「1103 Valve Cover」)", () => {
    const jd = [{ d: { title: "1103 Valve Cover (6115M)" }, no: null, name: "1103 Valve Cover" }, { d: { title: "1202 Oil Filler Neck (6115M)" }, no: null, name: "1202 Oil Filler Neck" }];
    expect(filterFigs(jd, "1103").map((r) => r.name)).toEqual(["1103 Valve Cover"]);
  });
});
