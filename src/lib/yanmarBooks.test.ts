import { describe, expect, it } from "vitest";
import { bookNoOf, fillPlan, isForeignBook, modelsWithoutBook, parseYanmarList, pickBookMatch, plainModels, samplePages, sheetSource, shelfRows, unnumberedBooks, type NewSheet, type SavedSheet } from "./yanmarBooks";
import { matchesModel, planterModel } from "./diagramModelGroup";
import { machineModelChip, seriesBooks } from "./repairDiagrams";
import { bookModelName, columnModel } from "./yanmarCatalog";
import { extractPageTable, type PageText } from "./pdfDiagramExtract";

const LIST = `YR6DA,D-KR(*)
YR6DA-KR(*)
0CNP7-M00490
WEB
YR60D(*), YR60D-IR
0CNP6-M06950
WEB`;

describe("얀마 책 번호", () => {
  it("표지·파일 이름에서 책 번호만 읽는다 (뒤의 KO·연월은 뺀다)", () => {
    expect(bookNoOf("0CNP7-M00490KO · Nov., 2026")).toBe("0CNP7-M00490");
    expect(bookNoOf("yanmar_0cnp6-m05240.pdf")).toBe("0CNP6-M05240");
    expect(bookNoOf("PC14290 (MY20-)")).toBeNull();
    expect(bookNoOf("1C7100-51013")).toBeNull();
    expect(bookNoOf(null)).toBeNull();
  });
  it("얀마 검색 화면에서 복사한 글: 책 번호 위에 적힌 기종들을 그 책에 묶는다", () => {
    expect(parseYanmarList(LIST)).toEqual([
      { book_no: "0CNP7-M00490", models: ["YR6DA,D-KR", "YR6DA-KR"] },
      { book_no: "0CNP6-M06950", models: ["YR60D", "YR60D-IR"] },
    ]);
    expect(parseYanmarList("FC420V-DG80(*)\tYRM831VH(*)\t0CNP3-M66100\n0CNP3-M66100")).toEqual([{ book_no: "0CNP3-M66100", models: ["FC420V-DG80", "YRM831VH"] }]);
    expect(parseYanmarList("설명만 있는 글 2026년")).toEqual([]);
  });
  it("나라 표시: KR이 없고 다른 나라만 있으면 다른 나라용", () => {
    expect(isForeignBook(["YR60D", "YR60D-IR"])).toBe(true);
    expect(isForeignBook(["YR60D", "YR60D-KR"])).toBe(false);
    expect(isForeignBook(["YRE120"])).toBe(false);
    expect(plainModels(["YR8D", "YR8D,D-KR", "YR8D-KR", "RYN-8D,KR"])).toEqual(["YR8D", "YR8D,D", "RYN-8D"]);
  });
});

describe("표에 적힌 기종 이름", () => {
  it("KR만 떼고 부품이 다른 G·D 사양은 남긴다", () => {
    expect(["YR6DA,G-KR", "YR06-KR", "YT490AR,KR", "RYN-8D,KR"].map(columnModel)).toEqual(["YR6DA,G", "YR06", "YT490AR", "RYN-8D"]);
  });
  it("책 이름은 반 넘는 쪽에 나오는 칸으로 정한다", () => {
    const c = (...m: string[]) => m.map((model, i) => ({ key: "ABCD"[i], model }));
    expect(bookModelName([c("YR06", "YR06,G"), c("YR06", "YR06,G"), c("YR06", "YR06,G", "FT06"), undefined])).toBe("YR06");
    expect(bookModelName([c("YR6DA,G"), c("YR6DA,G")])).toBe("YR6DAG");
    expect(bookModelName([c("YT490AR", "YT5101AR"), c("YT490AR", "YT5101AR")])).toBe("YT490AR / YT5101AR");
    expect(bookModelName([undefined])).toBe("");
  });
  it("레벨 2 부품은 바로 위 레벨 1 조립품에 이어 둔다", () => {
    const t = (str: string, x: number, y: number, w = 4): PageText => ({ str, x, y, w, h: 7 });
    const { hotspots } = extractPageTable([
      t("(A)=YR6DA-KR", 645, 31), t("번호", 451, 56, 12), t("레벨", 476, 56, 12), t("부품번호", 512, 56, 24), t("(A)", 700, 62, 10), t("I", 808, 56), t("R", 820, 56),
      t("1", 455, 72), t("1", 480, 72), t("1C7720-01051", 494, 72, 42), t("서포트", 557, 72, 20), t(",", 578, 72, 2), t("엔진", 583, 72, 12), t("1", 703, 72),
      t("2", 455, 82), t("2", 480, 82), t("1C7720-01061", 494, 82, 42), t("고무", 557, 82, 14), t("4", 703, 82),
    ], 842, 595);
    expect(hotspots.map(h => [h.part_name, h.fitment?.level, h.fitment?.parent])).toEqual([["서포트, 엔진", 1, undefined], ["고무", 2, { no: "1", code: "1C7720-01051" }]]);
    // 줄 전체(번호 칸 ~ R 칸)를 누를 수 있다
    expect(hotspots[0].x).toBeLessThan((455 / 842) * 100);
    expect((hotspots[0].x as number) + (hotspots[0].w as number)).toBeGreaterThan((820 / 842) * 100);
  });
});

describe("이앙기 기종 ↔ 책", () => {
  it("책의 사양 글자가 기계에도 있어야 맞는 책이다", () => {
    expect(planterModel("YR6DZA-F")).toEqual({ series: "YR6D", flags: "A" });
    expect(planterModel("YR8DZTAR-F")).toEqual({ series: "YR8D", flags: "AR" });
    expect(planterModel("YR06,G-KR")).toEqual({ series: "YR06", flags: "G" });
    expect(planterModel("YT5113A")).toBeNull();
    expect(matchesModel("YR6DA", "YR6DZA-F")).toBe(true);
    expect(matchesModel("YR6DA", "YR6DZ-F")).toBe(false);
    expect(matchesModel("YR6D", "YR60DZ-F")).toBe(false);
    expect(matchesModel("YR6D", "YR8D")).toBe(false);
  });
  it("사양이 가장 많이 맞는 책을 고르고, 없으면 가까운 책이라고 알려 준다", () => {
    const chips = ["YR6D", "YR6DA", "YR6DAG", "YR8DA", "YT5113 / YT5101"];
    expect(machineModelChip(chips, "YR6DZAG-F")).toBe("YR6DAG");
    expect(seriesBooks(chips, "YR6DZA-F")).toEqual({ chip: "YR6DA", exact: true, near: ["YR6D", "YR6DAG"] });
    expect(seriesBooks(chips, "YR8DZ-F")).toEqual({ chip: "YR8DA", exact: false, near: [] });
    // 자율주행(R) 책이 없으면 A 책을 열되 똑같은 책은 아니다
    expect(seriesBooks(chips, "YR6DZAR-F")).toMatchObject({ chip: "YR6DA", exact: false });
    expect(seriesBooks(chips, "YT5113A")).toEqual({ chip: "YT5113 / YT5101", exact: false, near: [] });
    expect(seriesBooks(["YH6140 / YH7140"], "YH7140DXK")).toEqual({ chip: "YH6140 / YH7140", exact: true, near: [] });
    expect(seriesBooks(chips, null)).toEqual({ chip: null, exact: false, near: [] });
  });
});

describe("얀마 책 목록", () => {
  const listed = [
    { book_no: "0CNP6-M04331", models: ["YR6D-KR", "YR6D,D-KR"] },
    { book_no: "0CNP7-M00490", models: ["YR6DA,D-KR", "YR6DA-KR"] },
    { book_no: "0CNP6-M05240", models: ["YR60D", "YR60D-KR"] },
    { book_no: "0CNP6-M06950", models: ["YR60D", "YR60D-IR"] },
  ];
  const machines = [{ model: "YR6DZ-F", n: 10 }, { model: "YR6DZA-F", n: 7 }, { model: "YR60DZ-F", n: 2 }, { model: "YT470", n: 5 }, { model: "콤바인", n: 3 }];
  const rows = shelfRows(listed, [
    { edition: "0CNP7-M00490KO · Nov., 2026", model: "YR6DA", file: "YR6D.pdf", n: 237 },
    { edition: null, model: "YR6D", file: "엔진.pdf", n: 20 },
  ], machines);
  it("책마다 등록된 도면과 우리 기계 수를 세고, 기계가 많은 책부터 보여 준다", () => {
    expect(rows.map(r => [r.book_no, r.sheets, r.machines, r.foreign])).toEqual([
      ["0CNP6-M04331", 0, 10, false], ["0CNP7-M00490", 237, 7, false], ["0CNP6-M05240", 0, 2, false], ["0CNP6-M06950", 0, 0, true],
    ]);
    expect(rows[1].name).toBe("YR6DA");
  });
  it("번호 없이 같은 이름으로 등록된 도면은 이 책인지 몰라 따로 알려 준다", () => {
    expect(rows.map(r => r.unnumbered)).toEqual([20, 0, 0, 0]);
    expect(unnumberedBooks([
      { edition: null, model: "YH6140/7140", file: "부품.pdf", n: 380 }, { edition: null, model: "YH6140 / YH7140", file: "엔진.pdf", n: 19 },
      { edition: null, model: "EL 로타리", file: "표.xlsx", n: 19 }, { edition: null, model: "EG83", file: "0CNP5-M81600_ko.pdf", n: 27 }, { edition: null, model: "HV2200", file: null, n: 1 },
    ])).toEqual([{ name: "YH6140 / YH7140", n: 399 }]);
  });
  it("맞는 도면도 책 번호도 없는 기종만 따로 모은다", () => {
    expect(modelsWithoutBook(machines, ["YR6DA"], rows)).toEqual([{ model: "YT470", n: 5 }]);
    expect(modelsWithoutBook(machines, ["YT470 / YT490"], rows)).toEqual([]);
  });
});

describe("등록된 책 채우기", () => {
  const codes = (p: string, n: number) => Array.from({ length: n }, (_, i) => `1C7${p}-0${1000 + i}`);
  it("같은 책인지는 규격 볼트를 빼고 부품이 넉넉한 쪽으로만 묻고, 70%가 맞아야 같은 책이다", () => {
    const figs = Array.from({ length: 30 }, (_, i) => ({ label: String(i + 2), codes: [...codes(String(100 + i), i % 2 ? 6 : 3), "26014-060162"] }));
    const pages = samplePages(figs);
    expect(pages).toHaveLength(12);
    expect(new Set(pages.map(p => p.label)).size).toBe(12);
    expect(pages.every(p => p.codes.length === 6 && !p.codes.includes("26014-060162"))).toBe(true);
    const m = (matched: number) => ({ model_name: "가", file_name: "a.pdf", matched, seen: 12 });
    expect(pickBookMatch([m(4), m(12)], 12)?.matched).toBe(12);
    expect(pickBookMatch([m(5)], 12)).toBeNull();
    expect(pickBookMatch([m(3)], 3)).toBeNull();
    expect(pickBookMatch([], 12)).toBeNull();
  });

  const fit = (no: string) => ({ no, models: [{ key: "A", model: "YR6DA", qty: 1 }] });
  const row = (part_code: string, y: number, no = "1", part_name = "새 이름") => ({ part_code, part_name, callout_no: null, x: 50, y, w: 45, h: 1.7, fitment: fit(no) });
  const figs: NewSheet[] = [
    { label: "10", title: "Fig.2. 에어클리너", spots: [row("1C7100-51013", 12), row("1C7100-51050", 14, "2"), row("1C7100-51050", 16, "3"), row("1C7100-51099", 18, "4"), { ...row("1C7100-51013", 40), callout_no: "1" }] },
    { label: "11", title: "Fig.3. 캡", spots: [] },
  ];
  const spot = (id: string, part_code: string, y: number, extra = {}) => ({ id, part_code, part_name: null, x: 54, y, w: 42, h: 1.7, hasFit: false, ...extra });
  const saved: SavedSheet[] = [
    { id: "d1", title: "Fig.2. 유압 (YR6D)", model_name: "YR6D", label: "10", catalog_edition: null, spots: [spot("s1", "1C7100-51013", 12.1, { part_name: "직원이 적은 이름" }), spot("s2", "1C7100-51050", 14), spot("s3", "1C7100-51050", 60, { x: 11, w: 5 })] },
    { id: "d9", title: "Fig.232 . (YR6D)", model_name: "YR6D", label: "240", catalog_edition: null, spots: [] },
  ];
  it("비어 있는 칸과 어긋난 자리만 채우고 직원이 적은 이름은 그대로 둔다", () => {
    const p = fillPlan(figs, saved);
    expect(p).toMatchObject({ missing: ["11"], names: 2, quantities: 3, moved: 1, added: 1, titles: 1 });
    const d1 = p.items.find(i => i.id === "d1")!;
    expect(d1.title).toBe("Fig.2. 에어클리너 (YR6D)");
    expect(d1.spots[0]).toEqual({ id: "s1", fitment: fit("1") });
    expect(d1.spots[1]).toEqual({ id: "s2", part_name: "새 이름", fitment: fit("2") });
    // 자리가 어긋난 줄은 그 책의 다른 줄과 같은 칸으로
    expect(d1.spots[2]).toMatchObject({ id: "s3", x: 54, w: 42, y: 16 });
    expect(d1.add).toHaveLength(1);
    expect(d1.add[0]).toMatchObject({ part_code: "1C7100-51099", x: 54, w: 42 });
    // 새로 읽을 때 도면으로 치지 않는 쪽도 책 번호를 달기 위해 들어간다
    expect(p.items.find(i => i.id === "d9")).toEqual({ id: "d9", spots: [], add: [] });
  });
  it("기종 이름을 고치면 도면 이름의 괄호도 같이 고치고, 직원이 지은 이름은 두고, 다시 하면 할 일이 없다", () => {
    const p = fillPlan(figs, [...saved.slice(1), { ...saved[0], title: "직원이 지은 이름" }], "YR6DA");
    expect(p.items.map(i => i.title)).toEqual([undefined, "Fig.232 . (YR6DA)"]);
    const filled: SavedSheet[] = [{
      ...saved[0], title: "Fig.2. 에어클리너 (YR6DA)", model_name: "YR6DA",
      spots: figs[0].spots.filter(s => !s.callout_no).map((s, i) => ({ id: `n${i}`, part_code: s.part_code, part_name: s.part_name, x: 54, y: s.y as number, w: 42, h: 1.7, hasFit: true })),
    }];
    expect(fillPlan(figs.slice(0, 1), filled)).toMatchObject({ names: 0, quantities: 0, moved: 0, added: 0, titles: 0, missing: [] });
  });
  it("메모에서 올린 파일과 쪽을 읽는다", () => {
    expect(sheetSource("YR6D.pdf 12쪽 자동 등록")).toEqual({ file: "YR6D.pdf", label: "12" });
    expect(sheetSource("책 이름 (1).pdf 12~13쪽")).toEqual({ file: "책 이름 (1).pdf", label: "12~13" });
    expect(sheetSource("직원 메모")).toBeNull();
  });
});
