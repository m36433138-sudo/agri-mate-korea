import { describe, expect, it } from "vitest";
import { bookOf } from "./diagramBook";
import { searchDiagrams } from "./diagramSearch";
import { bookSeq, buildSeries, findModel, inBookOrder, inSeries, seriesBase, severalBooks, splitFiles, type SeriesSheet } from "./diagramSeries";

type Sheet = SeriesSheet & { id: string; title: string; kind: "diagram" };
let n = 0;
/** 한 권: 쪽 번호 from~to, at초부터 1초에 한 장씩 올림 */
const book = (model: string | null, from: number, to: number, at: number, extra: Partial<Sheet> = {}): Sheet[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    id: `s${n++}`, title: `Fig.${i + 1}. (${model})`, kind: "diagram", model_name: model, manufacturer: "얀마", sort_order: from + i,
    created_at: new Date(1_800_000_000_000 + (at + i) * 1000).toISOString(), ...extra,
  }));
/** useDiagrams가 주는 순서: 쪽 → 나중에 올린 것 → id */
const asList = (rows: Sheet[]) => [...rows].sort((a, b) => a.sort_order - b.sort_order || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
const runs = (rows: { model_name: string | null; catalog_edition?: string | null }[]) => rows.reduce<string[]>((out, r) => {
  const name = `${r.model_name}${r.catalog_edition ? "*" : ""}`;
  return out[out.length - 1] === name ? out : [...out, name];
}, []);

describe("seriesBase", () => {
  it("뒤에 붙은 사양 글자만 뗀다", () => {
    for (const m of ["YR8D", "YR8DA", "YR8DAG"]) expect(seriesBase(m)).toBe("YR8D");
    for (const m of ["VP60", "VP60DX", "VP60SDX"]) expect(seriesBase(m)).toBe("VP60");
    expect(seriesBase("YT490AR / YT5101AR / YT5113AR")).toBe("YT490 / YT5101 / YT5113");
  });
  it("다른 기계는 섞지 않는다", () => {
    expect(new Set(["VP6", "VP8", "VP60", "VP80DX", "YR06", "YR08", "YR6D", "YR8D", "YR60D"].map(seriesBase)).size).toBe(9);
    // 존디어 M·R은 다른 기계다
    expect(["6140M", "6140R", "6120E"].map(seriesBase)).toEqual(["6140M", "6140R", "6120E"]);
    expect(seriesBase("EL 로타리")).toBe("EL 로타리");
  });
});

it("책 번호로 나온 차례를 안다", () => {
  const eds = ["0CNP7-M02480KO · Nov., 2026", "0CNP6-M04321KO · Aug., 2026", "0CNP7-M00500KO · Nov., 2026"];
  expect([...eds].sort((a, b) => bookSeq(a)! - bookSeq(b)!)).toEqual([eds[1], eds[2], eds[0]]);
  expect(bookSeq("PC4689")!).toBeLessThan(bookSeq("PC14295 (MY20-)")!);
  expect(bookSeq("")).toBeNull();
});

const yr8 = asList([
  ...book("YR8D", 4, 9, 0), // 엔진 책 (번호 없음)
  ...book("YR8DA", 9, 28, 100, { catalog_edition: "0CNP7-M00500KO · Nov., 2026" }),
  ...book("YR8DAG", 9, 28, 200, { catalog_edition: "0CNP7-M02480KO · Nov., 2026" }),
  ...book("YR8D", 9, 28, 300, { catalog_edition: "0CNP6-M04321KO · Aug., 2026" }),
]);

describe("buildSeries", () => {
  it("YR8D 계열은 버튼 하나, 모델은 먼저 나온 책부터", () => {
    const [s, ...rest] = buildSeries(yr8);
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ label: "YR8D", brand: "얀마", categories: ["이앙기"], models: ["YR8D", "YR8DA", "YR8DAG"] });
    expect(s.choices.map((c) => c.label)).toEqual(["YR8D", "YR8DA", "YR8DAG"]);
  });
  it("책 번호를 모르면 기본형부터, 하나뿐이면 이름 그대로", () => {
    const s = buildSeries([...book("VP60SDX", 1, 2, 0), ...book("VP60DX", 1, 2, 9), ...book("VP60", 1, 2, 19), ...book("VP80DX", 1, 2, 29)]);
    expect(s.map((x) => x.label)).toEqual(["VP60", "VP80DX"]);
    expect(s[0].models).toEqual(["VP60", "VP60DX", "VP60SDX"]);
    expect(s[1].choices).toHaveLength(1);
  });
  it("같은 모델의 책이 두 권이면 책마다 고른다 (존디어 6140M)", () => {
    const jd = { manufacturer: "존디어", machine_type: "트랙터" };
    const sheets = [...book("6140M", 1, 3, 0, { ...jd, catalog_edition: "PC14295 (MY20-)" }), ...book("6140M", 1, 3, 9, { ...jd, catalog_edition: "PC4689" }), ...book("6140R", 1, 3, 19, { ...jd, catalog_edition: "PC4678" })];
    const s = buildSeries(sheets);
    expect(s.map((x) => x.label)).toEqual(["6140M", "6140R"]);
    expect(s[0].choices.map((c) => c.label)).toEqual(["6140M · PC4689", "6140M · PC14295 (MY20-)"]);
    expect(sheets.filter((d) => inSeries(d, s[0], s[0].choices[1])).every((d) => d.catalog_edition === "PC14295 (MY20-)")).toBe(true);
    // 책이 두 권인 모델만 카드에 책 번호를 보인다
    expect([...new Set(sheets.filter(severalBooks(s)).map((d) => d.model_name))]).toEqual(["6140M"]);
    expect(yr8.some(severalBooks(buildSeries(yr8)))).toBe(false);
  });
  it("살포기 같은 얇은 책은 분류의 맨 뒤에", () => {
    const s = buildSeries([...book("PS6D,PS8D", 1, 50, 0, { machine_type: "이앙기" }), ...book("VP6", 1, 120, 60), ...book("YR8D", 1, 120, 200)]);
    expect(s.map((x) => x.label)).toEqual(["VP6", "YR8D", "PS6D / PS8D"]);
  });
  it("제조사 → 분류 → 숫자 순서", () => {
    const s = buildSeries([...book("6090M", 1, 1, 0, { manufacturer: "존디어", machine_type: "트랙터" }), ...book("YT357", 1, 1, 1), ...book("YR60D", 1, 1, 2), ...book("YR8D", 1, 1, 3), ...book("VP6", 1, 1, 4)]);
    expect(s.map((x) => x.label)).toEqual(["VP6", "YR8D", "YR60D", "YT357", "6090M"]);
  });
});

describe("목록 순서", () => {
  it("책마다 모아서: 본체 → 엔진 → 다음 모델", () => {
    const out = inBookOrder(yr8, buildSeries(yr8));
    expect(runs(out)).toEqual(["YR8D*", "YR8D", "YR8DA*", "YR8DAG*"]);
    expect(out).toHaveLength(yr8.length);
    expect(new Set(out.map((d) => d.id)).size).toBe(yr8.length);
  });
  it("번호 없는 본체와 엔진이 한 장씩 섞이지 않는다", () => {
    const sheets = asList([...book("VP60SDX", 8, 40, 0), ...book("VP60SDX", 4, 23, 1200, { machine_type: "엔진" })]);
    const out = inBookOrder(sheets, buildSeries(sheets));
    expect(out.map((d) => d.machine_type ?? "")).toEqual([...Array(33).fill(""), ...Array(20).fill("엔진")]);
    // 도면 보기의 이전·다음도 같은 순서
    expect(bookOf(sheets, sheets[0]).map((d) => d.id)).toEqual(out.map((d) => d.id));
  });
  it("여러 계열이 함께 쓰는 커터 책은 자기 책 뒤에", () => {
    const sheets = asList([...book("YH470 / YH570 / YH5101", 1, 3, 0), ...book("YH5101", 5, 20, 9), ...book("YH470 / YH570", 30, 50, 40)]);
    const series = buildSeries(sheets), out = inBookOrder(sheets, series);
    for (const s of series) expect(runs(out.filter((d) => inSeries(d, s)))).toEqual([s.label, "YH470 / YH570 / YH5101"]);
  });
  it("검색 점수가 같으면 책 순서를 지킨다", () => {
    const out = inBookOrder(yr8, buildSeries(yr8));
    const hits = searchDiagrams(out, "fig 3", new Map(), { kind: "diagram", model: "전체" });
    expect(runs(hits.filter((h) => h.matchedFig).map((h) => h.diagram))).toEqual(["YR8D*", "YR8D", "YR8DA*", "YR8DAG*"]);
  });
});

describe("splitFiles", () => {
  it("쪽이 겹치지 않으면 한 권", () => expect(splitFiles(asList([...book("AW695", 1, 5, 9), ...book("AW695", 10, 12, 0)]))).toHaveLength(1));
  it("나중에 채운 빠진 쪽은 그 쪽이 빈 책에", () => {
    const body = book("VP8", 8, 40, 0).filter((d) => d.sort_order !== 12 && d.sort_order !== 30);
    const sheets = asList([...body, ...book("VP8", 4, 23, 100), ...book("VP8", 12, 12, 500), ...book("VP8", 30, 30, 501)]);
    const files = splitFiles(sheets);
    expect(files.map((f) => f.length)).toEqual([33, 20]);
    expect(files[0].map((d) => d.sort_order)).toEqual(Array.from({ length: 33 }, (_, i) => i + 8));
  });
  it("빈 목록", () => expect(splitFiles([])).toEqual([]));
});

it("기계에 맞는 모델로 계열과 모델을 함께 고른다", () => {
  const series = buildSeries(yr8);
  expect(findModel(series, "YR8DA")).toMatchObject({ series: { label: "YR8D" }, choice: { label: "YR8DA" } });
  expect(findModel(series, "YH5101")).toBeNull();
  expect(findModel(series, null)).toBeNull();
});
