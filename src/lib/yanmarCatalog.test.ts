import { describe, expect, it } from "vitest";
import { extractPageTable, planFigures, type PageText } from "./pdfDiagramExtract";
import { changes, compareProduction, continueConditions, coverEdition, relatedRows, thresholdLabel, usageNote } from "./yanmarCatalog";
import { resolveDiagramQty } from "./insuranceEstimate";

const t = (str: string, x: number, y: number, w = 4): PageText => ({ str, x, y, w, h: 7 });
const header = [
  t("(C)=YT5113AR,KR", 645, 45), t("(B)=YT5101AR,KR", 645, 38), t("(A)=YT490AR,KR", 645, 31),
  t("번호", 451, 56, 12), t("부품번호", 512, 56, 24), t("I", 808, 56), t("R", 820, 56),
  t("(C)", 736, 62, 10), t("(A)", 700, 62, 10), t("(B)", 718, 62, 10), t("(D)", 754, 62, 10),
];
const rows = [
  t("10", 454, 72), t("1A8061-99050", 494, 72, 42), t("슈라우드", 557, 72), t("1", 703, 72),
  t("10-1", 451, 82), t("1A8061-99051", 494, 82, 42), t("슈라우드", 557, 82),
  t("1", 703, 82), t("2", 739, 82), t("F", 808, 82), t("2", 820, 82),
  t("(A=*2026.01)", 471, 92), t("(C=F740691)", 589, 92),
  t("비고", 26, 540), t("세트 교체", 114, 550), t("(2)No.10-1", 26, 550), t("Fig.231 No.16", 70, 550),
];
const table = () => extractPageTable([...header, ...rows], 842, 595);
describe("얀마 공용 부품표", () => {
  it("수량 공란을 유지하고 별도 행의 조건과 I·R 열의 기호 및 비고를 연결한다", () => {
    const { hotspots, refs } = table();
    expect(refs.get("10-1")).toBe("1A8061-99051");
    expect(hotspots[0].fitment?.models[0].from).toBeUndefined();
    const fit = hotspots[1].fitment!;
    expect(fit).toMatchObject({ no: "10-1", change: "F", remark: "2", detail: "(2)No.10-1 Fig.231 No.16 세트 교체" });
    expect(fit.models).toEqual([
      { key: "A", model: "YT490AR", qty: 1, from: "*2026.01" },
      { key: "B", model: "YT5101AR", qty: null },
      { key: "C", model: "YT5113AR", qty: 2, from: "F740691" },
    ]);
    const note = usageNote(fit);
    expect(resolveDiagramQty(note, "YT5113AR").qty).toBe(2);
    expect(resolveDiagramQty(note, "YT5113").qty).toBeNull();
    expect(resolveDiagramQty(note, "YT5101AR").notUsed).toBe(true);
  });
  it("비고 글 속의 번호는 그림 번호로 보지 않는다", () => {
    const text = [t("10", 200, 300), t("및", 90, 560), t("10-1", 102, 560, 12), t("은 세트로 교체", 116, 560, 40)];
    const page = extractPageTable([...header, ...rows, ...text], 842, 595);
    expect(page.hotspots.filter(h => h.callout_no).map(h => h.callout_no)).toEqual(["10"]);
    expect(page.textCallouts).toBe(1);
  });
  it("다음 쪽 첫 조건은 동일한 모델 구성에만 잇는다", () => {
    const { hotspots, columns } = table();
    const row = hotspots[0].fitment!;
    const items = [...header, t("0CNP7-M02220", 20, 10), t("(A=F000001)", 475, 72), t("1A8061-99050", 494, 82), t("(B=F000002)", 530, 92)];
    continueConditions(row, items, columns!.slice(1));
    expect(row.models[0].from).toBeUndefined();
    continueConditions(row, items, columns);
    expect(row.models.map(m => m.from)).toEqual(["F000001", undefined, undefined]);
  });
  it("생산 기준이 두 쪽에 걸치면 기존 값은 보존하고 빈 모델만 채운다", () => {
    const { hotspots, columns } = table();
    const row = hotspots[1].fitment!;
    continueConditions(row, [...header, t("(A=F000001)", 475, 72), t("(B=F000002)", 530, 72), t("1A8061-99052", 494, 82)], columns);
    expect(row.models.map(m => m.from)).toEqual(["*2026.01", "F000002", "F740691"]);
  });
  it("수량표와 스캔이 섞인 책에서는 표지를 빼고 스캔 포함 설정을 따른다", () => {
    const page = { n: 1, codes: 0, spots: 0, title: null, docId: null, textCount: 4 };
    const book = [
      { ...page, cover: true },
      { ...page, n: 2, yanmarTable: true, codes: 1, spots: 1, textCount: 20 },
      { ...page, n: 3, textCount: 0 },
      { ...page, n: 4, textCount: 2 },
    ];
    expect(planFigures(book, { keepImages: true }).flatMap(f => f.pages)).toEqual([2, 3, 4]);
    expect(planFigures(book, { keepImages: false }).flatMap(f => f.pages)).toEqual([2]);
  });
  it("같은 품번이 여러 위치에 나오면 누른 번호의 변경 이력만 찾는다", () => {
    const a = table().hotspots.map(h => ({ code: h.part_code, data: h.fitment! }));
    const all = [...a, { ...a[0], data: { ...a[0].data, no: "11" } }];
    expect(relatedRows(all, a[0].code, "10")).toEqual(a);
    expect(relatedRows(all, a[1].code)).toEqual(a);
    expect(relatedRows(all, a[0].code)).toHaveLength(3);
  });
  it("월·제조번호 기준은 그 값부터 포함하고 불완전하면 비교하지 않는다", () => {
    expect(thresholdLabel("*2026.01.")).toBe("2026년 01월 생산분부터");
    expect(compareProduction("*2026.01", "740691", "2025-12")).toBe("기준 이전");
    expect(compareProduction("*2026.01", "", "2026-01")).toBe("기준 이상");
    expect(compareProduction("F740691", "YT5113AR-F740691", "")).toBe("기준 이상");
    expect(compareProduction("F740691", "740690", "")).toBe("기준 이전");
    expect(compareProduction("F740691", "74069", "2026-01")).toBeNull();
    expect(compareProduction("F740691", "", "")).toBeNull();
    expect(changes.N).toContain("신품을 구형");
    expect(changes.Q).toContain("구품을 신형");
    expect(changes.S).toContain("불가");
  });
  it("표지에서 판본을 읽고 한 줄짜리 부품표는 살리며 색인은 건너뛴다", () => {
    expect(coverEdition([t("Last update", 30, 780), t("Dec., 2026", 135, 780), t("0CNP7-M02220KO", 450, 300)])).toBe("0CNP7-M02220KO · Dec., 2026");
    const page = { n: 1, codes: 1, spots: 1, title: "Fig.1", docId: null, textCount: 22, yanmarTable: true };
    expect(planFigures([page, { ...page, n: 2, codes: 100, spots: 100, title: null, yanmarTable: false }], { keepImages: true }).map(f => f.pages)).toEqual([[1]]);
  });
});
