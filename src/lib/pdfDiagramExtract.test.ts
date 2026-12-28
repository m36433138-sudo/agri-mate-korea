import { describe, it, expect } from "vitest";
import { extractPageHotspots, extractPageTable, diagnosePdf, mergeKerning, drawingArea, figureHeading, isIndexPage, jdCover, joinTitle, leadTitle, pageDocId, planFigures, stackHotspot, pageSlice, type PageText, type PlanPage, figureLabel, importedLabels, importMinutes } from "./pdfDiagramExtract";

const t = (str: string, x: number, y: number, w = 40, h = 7): PageText => ({ str, x, y, w, h });

describe("도면 제목 잇기", () => {
  const fig = t("Fig.4.", 19.6, 29, 29.5, 12);
  it("덩어리 사이에 얹어 찍힌 괄호를 제자리에 끼운다", () => {
    expect(joinTitle([t("호퍼 좌측", 56.7, 29, 45.7, 12), fig, t("(", 77.2, 29, 4.6, 12), t(")", 102.4, 29, 4.6, 12)])).toBe("Fig.4. 호퍼 (좌측)");
    expect(joinTitle([fig, t("스테이 폴딩 서포트", 63.2, 29, 90.5, 12), t("(", 94.1, 29, 4.6, 12), t(")", 153.8, 29, 4.6, 12)])).toBe("Fig.4. 스테이 (폴딩 서포트)");
    expect(joinTitle([fig, t("커버 앞 왼쪽 위", 60, 29, 80, 12), t("(", 90, 29, 4, 12), t(")", 120, 29, 4, 12)])).toBe("Fig.4. 커버 앞 (왼쪽) 위");
  });
  it("따로 찍힌 괄호와 괄호 없는 제목은 그대로", () => {
    expect(joinTitle([fig, t("드라이브 키트", 63.2, 29, 65.3, 12), t("(YRD)", 128.6, 29, 31.7, 12)])).toBe("Fig.4. 드라이브 키트 (YRD)");
    expect(joinTitle([fig, t("클러치조작", 56.7, 29, 51, 12)])).toBe("Fig.4. 클러치조작");
  });
});

describe("PDF 부품표 읽기", () => {
  const page = [
    t("번호", 440, 60, 14), t("부품번호", 500, 60, 28),
    t("1", 446, 80, 4), t("1C7100-51013", 495, 80), t("컨트롤레버", 560, 80),
    t("2", 446, 90, 4), t("1C7100-51050", 495, 90), t("칼러", 560, 90),
    t("2", 300, 300, 5, 8), // 그림 속 번호
  ];
  it("번호표·표 왼쪽 끝·글자 높이를 알려 준다 (그림 아래 문서번호가 있어도 표 왼쪽은 그대로)", () => {
    const r = extractPageTable([...page, t("0CNP7-M01460", 20, 20, 50)], 842, 595);
    expect([...r.refs]).toEqual([["1", "1C7100-51013"], ["2", "1C7100-51050"]]);
    expect(r.tableLeft).toBe(436);
    expect(r.textHeight).toBe(7);
    expect(r.textCallouts).toBe(1);
  });
  it("부품번호 옆 이름과 같은 줄을 붙인다", () => {
    const h = extractPageHotspots(page, 842, 595).filter((x) => !x.callout_no);
    expect(h.map((x) => [x.part_code, x.part_name])).toEqual([["1C7100-51013", "컨트롤레버"], ["1C7100-51050", "칼러"]]);
  });
  it("그림 속 번호 2는 부품표 2번 부품으로 연결된다", () => {
    const c = extractPageHotspots(page, 842, 595).filter((x) => x.callout_no);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ callout_no: "2", part_code: "1C7100-51050" });
  });
  it("타사 번호(하이픈 없는 8자리)는 「타사 형식」을 켰을 때 머리글 칸에서만 읽는다", () => {
    const ls = [t("부품번호", 500, 60, 28), t("40250012", 495, 80), t("오일필터", 560, 80), t("2026", 100, 20)];
    expect(extractPageHotspots(ls, 842, 595)).toHaveLength(0);
    expect(extractPageHotspots(ls, 842, 595, { loose: true }).map((x) => x.part_code)).toEqual(["40250012"]);
  });
  it("끝에 나라 글자가 붙은 규격품 번호(41851-000110CN)도 읽고, 책 번호(0CNP6-M04331KO)는 부품으로 읽지 않는다", () => {
    const h = extractPageTable([...page, t("3", 446, 100, 4), t("41851-000110CN", 495, 100), t("O 링", 560, 100), t("0CNP6-M04331KO", 495, 110)], 842, 595).hotspots.filter((x) => !x.callout_no);
    expect(h.map((x) => x.part_code)).toEqual(["1C7100-51013", "1C7100-51050", "41851-000110CN"]);
  });
  it("글자 없는 스캔본이면 스캔본이라고 알려 준다", () => {
    expect(diagnosePdf([{ page: 1, textCount: 0, yanmarCodes: 0, looseCodes: 0 }, { page: 2, textCount: 1, yanmarCodes: 0, looseCodes: 0 }]).kind).toBe("scan");
  });
  it("타사 형식 번호만 있으면 몇 쪽인지 같이 알려 준다", () => {
    const r = diagnosePdf([{ page: 1, textCount: 80, yanmarCodes: 0, looseCodes: 6 }, { page: 2, textCount: 40, yanmarCodes: 0, looseCodes: 0 }]);
    expect(r.kind).toBe("format");
    expect(r.loosePages).toBe(1);
  });
});

/**
 * 존디어 부품 카탈로그 모양: 세로 쪽(612×792), 위에 제목 「1103 Valve Cover」, 가운데 그림(글자 없음), 아래 부품표.
 * 글자가 낱말로 나뉘고(「Part」「No.」) 자간 때문에 한 낱말도 조각난다(「V」「alve」). 번호는 가짜 값.
 */
describe("존디어 형식 부품표", () => {
  const W = 612, H = 792;
  const jd = [
    t("100", 424, 44, 13, 8), t("Engine", 441, 44, 27, 8),
    t("1", 28.7, 55.5, 4.4, 8), t("103", 32.7, 55.5, 13.3, 8), t("V", 48.6, 55.5, 5.3, 8), t("alve", 53.5, 55.5, 15.5, 8), t("Cover", 71.6, 55.5, 22.6, 8),
    t("CDP00001B", 28.7, 68.5, 38.8, 7), t("A.1", 69.8, 68.5, 10.5, 7),
    t("Key", 28.7, 369, 12, 7), t("Part", 65.6, 369, 12.8, 7), t("No.", 80.6, 369, 10.9, 7), t("Part", 120.4, 369, 12.8, 7), t("Name", 135.4, 369, 18.6, 7),
    t("Qty", 257.7, 369, 10.9, 7), t("Remarks", 385.4, 369, 27.9, 7),
    t("1", 28.7, 383.2, 4.3, 7.8), t("H10001", 48.6, 383.2, 27.2, 7.8), t("Plug", 120.4, 383.2, 15.5, 7.8), t("4", 267.5, 383.2, 4.3, 7.8),
    t("2", 28.7, 390.4, 4.3, 7.8), t("RE10002", 48.6, 390.4, 32.4, 7.8), t("V", 120.4, 390.4, 5.2, 7.8), t("alve", 125, 390.4, 14.2, 7.8), t("Cover", 141.7, 390.4, 20.7, 7.8),
    t("1", 267.5, 390.4, 4.3, 7.8), t("(Sub", 348.5, 390.4, 16.4, 7.8), t("For", 367.4, 390.4, 11.6, 7.8), t("R10003)", 381.5, 390.4, 31.5, 7.8),
    t("3", 28.7, 397.6, 4.3, 7.8), t("A120R", 48.6, 397.6, 24, 7.8), t("Dowel", 120.4, 397.6, 22, 7.8), t("Pin", 144.6, 397.6, 12, 7.8), t("2", 267.5, 397.6, 4.3, 7.8),
    t("PC10000", 28.7, 752.6, 30, 7.5), t("(A.1)", 62, 752.6, 18, 7.5), t("ST100001(C.1)", 540, 761.6, 50, 6),
  ];
  it("조각난 낱말은 붙이고, 띄어 쓴 낱말은 그대로 둔다", () => {
    expect(mergeKerning([t("V", 48.6, 55.5, 5.3, 8), t("alve", 53.5, 55.5, 15.5, 8), t("Cover", 71.6, 55.5, 22.6, 8)]).map((i) => i.str)).toEqual(["Valve", "Cover"]);
  });
  it("「Part」「No.」 머리글 아래 번호·여러 낱말 이름·Key 번호를 읽고, 비고 칸 번호와 꼬리말 책 번호는 뺀다", () => {
    const r = extractPageTable(jd, W, H, { loose: true });
    const parts = r.hotspots.filter((h) => !h.callout_no).map((h) => [h.part_code, h.part_name]);
    expect(parts).toEqual([["H10001", "Plug"], ["RE10002", "Valve Cover"], ["A120R", "Dowel Pin"]]);
    expect([...r.refs]).toEqual([["1", "H10001"], ["2", "RE10002"], ["3", "A120R"]]);
  });
  it("타사 형식을 안 켜면 얀마처럼 아무것도 읽지 않는다 (얀마 책 읽기는 그대로)", () => {
    expect(extractPageTable(jd, W, H).hotspots).toHaveLength(0);
  });
  it("그림은 제목 아래 ~ 부품표 위 (얀마는 부품표 왼쪽)", () => {
    const a = drawingArea(extractPageTable(jd, W, H, { loose: true }), W, H);
    expect(a.x0).toBe(0);
    expect(a.x1).toBe(W);
    expect(a.y0).toBeGreaterThan(70);
    expect(a.y0).toBeLessThan(80);
    expect(a.y1).toBeGreaterThan(355);
    expect(a.y1).toBeLessThan(369);
    expect(drawingArea({ tableLeft: 436, tableTop: 50, headTop: 20 }, 842, 595)).toEqual({ x0: 0, y0: 0, x1: 436, y1: 595 });
  });
  it("왼쪽 위 「번호 이름」 줄을 제목으로, 쪽 맨 아래 문서 번호를 읽는다", () => {
    expect(leadTitle(jd, W, H)).toBe("1103 Valve Cover");
    expect(leadTitle([t("16G3", 28.7, 55.5, 20, 8), t("Fuel", 51, 55.5, 16, 8), t("Pump", 69, 55.5, 20, 8)], W, H)).toBe("16G3 Fuel Pump");
    expect(leadTitle([t("100", 424, 44, 13, 8), t("Engine", 441, 44, 27, 8)], W, H)).toBeNull();
    expect(pageDocId(jd, H)).toBe("ST100001(C.1)");
  });
});

describe("쪽 묶기 (planFigures)", () => {
  const p = (n: number, codes: number, title: string | null, docId: string | null, textCount = 50): PlanPage => ({ n, codes, spots: codes, title, docId, textCount });
  it("문서 번호 없는 책(얀마)은 지금처럼 부품 영역 2개 이상인 쪽과 스캔 쪽을 한 장씩", () => {
    const f = planFigures([p(1, 0, null, null, 0), p(2, 5, null, null), p(3, 1, null, null), p(4, 0, null, null)], { keepImages: true });
    expect(f).toEqual([{ pages: [1], titlePage: null, crop: false }, { pages: [2], titlePage: 2, crop: false }]);
  });
  it("존디어: 그림 쪽 + 같은 번호 부품표 쪽은 한 도면, 빈 쪽·목차·색인은 뺀다, 부품 하나뿐인 도면도 올린다", () => {
    const pages = [
      p(1, 0, null, null, 2), p(2, 0, "100 Engine ....", null), // 빈 쪽, 목차
      p(3, 7, "1103 Rocker Arm Cover", "ST1(C.1)"),
      p(4, 3, "1328 Crankshaft Pulley", "ST2(B.2)"), p(5, 0, null, "ST2(B.2)"), // 뒷면 빈 쪽
      p(6, 0, "1456 Flywheel Housing", "ST3(C.1)"), p(7, 6, null, "ST3(C.1)"),
      p(8, 0, "7606 Oil Pressure Switch", "ST4(A.1)"), p(9, 1, null, "ST4(A.1)"),
      p(10, 85, null, null), // 색인
    ];
    expect(planFigures(pages, { keepImages: true }).map((f) => [f.pages, f.titlePage, f.crop])).toEqual([
      [[3], 3, true], [[4], 4, true], [[6, 7], 6, true], [[8, 9], 8, true],
    ]);
  });
  it("묶은 그림에서 부품 영역 위치를 옮기고, 부품표 아래 빈칸·꼬리말은 잘라 낸다", () => {
    // 쪽 높이 1000px, 둘째 쪽(오프셋 900)에서 y=10% 높이 2% 영역 → 전체 1800px 중
    expect(stackHotspot({ x: 5, y: 10, w: 20, h: 2 }, { vh: 1000, y0: 0, offset: 900 }, 1800)).toEqual({ x: 5, y: 55.56, w: 20, h: 1.11 });
    expect(pageSlice({ vh: 792, codes: 3, bottom: 420 }, true).y1).toBeCloseTo(431.9, 0);
    expect(pageSlice({ vh: 792, codes: 0, bottom: 80 }, true).y1).toBeCloseTo(748.4, 0);
    expect(pageSlice({ vh: 792, codes: 3, bottom: 420 }, false)).toEqual({ y0: 0, y1: 792 });
  });
});

describe("존디어 그림 쪽 이름·표지·색인", () => {
  const W = 612, H = 792;
  it("새 책: 묶음 이름(오른쪽 위) 아래 왼쪽 영어 이름 줄을 그림 이름으로, 번역 줄이 이어져야 한다", () => {
    const drawing = [
      t("RI", 484, 34, 10, 8), t("Rear", 496, 34, 18, 8), t("Implement", 517, 34, 40, 8),
      t("Inlet", 29, 56, 17, 8), t("V", 48, 56, 5, 8), t("alve", 53, 56, 16, 8), t("/", 71, 56, 3, 8), t("Priority", 76, 56, 30, 8), t("1,", 108, 56, 6, 8),
      t("Soupape", 29, 64, 30, 8), t("d'entrée", 61, 64, 30, 8),
      t("ETN78943BR2", 29, 84, 44, 6), t("A.1", 75, 84, 10, 6),
    ];
    expect(figureHeading(drawing, W, H)).toBe("Inlet Valve / Priority 1,");
    // 부품표가 이어지는 쪽: 머리글이 먼저 나오면 이름 없음
    expect(figureHeading([t("RI", 511, 34, 10, 8), t("Key", 56, 74, 14, 7), t("Part", 92, 74, 16, 7), t("No.", 107, 74, 12, 7), t("1", 56, 89, 4, 7), t("AL222304", 75, 89, 34, 7)], W, H)).toBeNull();
  });
  it("옛 책: 대문자 이름 + 번역 줄, 메모 빈 쪽·색인 쪽은 그림 이름이 아니다", () => {
    expect(figureHeading([t("28-38", 264, 48, 24, 8), t("OIL COOLER", 24, 83, 50, 7), t("REFROIDISSEUR D’HUILE", 24, 91, 90, 7), t("RE516523PCDG02", 24, 110, 60, 7), t("-UN-", 109, 110, 16, 7)], W, H)).toBe("OIL COOLER");
    expect(figureHeading([t("MEMORANDA", 24, 83, 50, 7), t("MEMORANDA", 24, 91, 50, 7)], W, H)).toBeNull();
    expect(isIndexPage([t("1K18", 280, 24, 20, 8), t("NUMERICAL INDEX - CONTINUED", 230, 60, 150, 8)], H)).toBe(true);
    expect(isIndexPage([t("OIL COOLER", 24, 83, 50, 7)], H)).toBe(false);
  });
  it("표지에서 책에 적힌 기종과 책 번호를 읽는다 (자간 때문에 쪼개진 글자도)", () => {
    const cover = [
      t("6090M", 150, 48, 40, 16), t("T", 195, 48, 8, 16), t("ractor", 203, 48, 40, 16),
      t("(Final", 60, 82, 30, 16), t("(MY20-", 300, 82, 40, 16), t(")", 342, 82, 4, 16),
      t("P", 200, 300, 9, 16), t("ARTS", 209, 300, 36, 16), t("CA", 250, 300, 18, 16), t("T", 268, 300, 8, 16), t("ALOG", 276, 300, 36, 16),
      t("PC14290", 150, 500, 50, 12), t("(Sep-20)", 205, 500, 40, 12),
      t("John", 200, 600, 22, 10), t("Deere", 224, 600, 26, 10), t("Werk", 252, 600, 22, 10),
    ];
    expect(jdCover(cover, H)).toEqual({ models: ["6090M"], edition: "PC14290 (MY20-)" });
    const old = [t("5220 and 5320", 200, 60, 90, 16), t("Tractors", 210, 80, 60, 16), t("PARTS CATALOG", 200, 120, 100, 16), t("PC9424 (Aug-04)", 200, 140, 90, 12), t("John Deere Augusta", 200, 400, 100, 10)];
    expect(jdCover(old, H)).toEqual({ models: ["5220", "5320"], edition: "PC9424" });
    expect(jdCover([t("YT5113", 100, 100), t("PARTS CATALOG", 100, 120)], H)).toBeNull();
  });
  it("문서 번호는 판 기호가 두 글자여도 읽는다", () => {
    expect(pageDocId([t("ST275044(AE.1)", 56, 764, 50, 6)], H)).toBe("ST275044(AE.1)");
  });
});

describe("존디어 쪽 묶기: 그림 쪽이 빠지지 않게", () => {
  const p = (n: number, codes: number, title: string | null, docId: string | null, extra: Partial<PlanPage> = {}): PlanPage => ({ n, codes, spots: codes, title, docId, textCount: 50, ...extra });
  it("새 책: 이름 있는 그림 쪽 + 같은 번호 부품표 쪽을 잇고, 이름을 못 읽은 그림 쪽도 다음 부품표와 번호가 같으면 잇는다", () => {
    const pages = [
      p(1, 6, "Inlet Valve", "ST1(M.1)"), p(2, 0, null, "ST1(M.1)"), // 그림+표 한 쪽, 뒷면 빈 쪽
      p(3, 0, "Fittings / Hoses", "ST2(A.5)"), p(4, 18, null, "ST2(A.5)"),
      p(5, 0, null, "ST3(B.1)"), p(6, 17, null, "ST3(B.1)"), // 이름 못 읽은 그림 쪽
      p(7, 0, null, "ST4(AE.1)"), p(8, 0, "Crankshaft", "ST5(A.1)"), p(9, 9, null, "ST5(A.1)"), // 빈 쪽 다음 그림
      p(10, 80, null, null, { index: true }),
    ];
    expect(planFigures(pages, { keepImages: true }).map((f) => [f.pages, f.titlePage])).toEqual([
      [[1], 1], [[3, 4], 3], [[5, 6], null], [[8, 9], 8],
    ]);
  });
  it("옛 책(문서 번호 없음): 이름 있는 그림 쪽 → 이름 없는 부품표 쪽을 한 도면으로, 메모 쪽·맨 뒤 색인은 뺀다", () => {
    const pages = [
      p(1, 0, null, null), // 표지
      p(2, 0, "OIL COOLER", null), p(3, 17, null, null),
      p(4, 4, "ALTERNATOR BRACKET", null), // 그림+표 한 쪽
      p(5, 0, "TURBOCHARGER", null), p(6, 9, null, null), p(7, 3, null, null),
      p(8, 0, null, null), // MEMORANDA (이름으로 안 봄)
      p(9, 0, "FAN", null), p(10, 12, null, null),
      p(11, 68, null, null, { index: true }), p(12, 68, null, null, { index: true }),
    ];
    expect(planFigures(pages, { keepImages: true }).map((f) => [f.pages, f.titlePage, f.crop])).toEqual([
      [[2, 3], 2, true], [[4], 4, true], [[5, 6, 7], 5, true], [[9, 10], 9, true],
    ]);
  });
});

describe("다시 올리기 (이어서)", () => {
  it("쪽 표시", () => {
    expect(figureLabel([14])).toBe("14");
    expect(figureLabel([14, 15, 16])).toBe("14~16");
  });
  it("같은 파일 이름으로 등록된 쪽만 모은다", () => {
    const got = importedLabels([
      "책A.pdf 14~15쪽 자동 등록",
      "책A.pdf 9쪽 · 글자 없는 쪽(스캔) — 번호는 영역 편집으로 지정",
      "책A 2.pdf 20쪽 자동 등록",
      "책B.pdf 3쪽 자동 등록",
      null,
      "손으로 적은 메모",
    ], "책A.pdf");
    expect([...got].sort()).toEqual(["14~15", "9"]);
  });
  it("걸리는 시간은 1분 이상, OCR을 켜면 더 걸린다", () => {
    expect(importMinutes(10, 5, false)).toBe(1);
    expect(importMinutes(1700, 800, true)).toBeGreaterThan(importMinutes(1700, 800, false));
    expect(importMinutes(1700, 800, true)).toBe(22);
  });
});
