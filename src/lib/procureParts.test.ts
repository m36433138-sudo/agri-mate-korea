import { describe, expect, it } from "vitest";
import { nameCandidates, parseProcureNote, procureNoteText, stockCellText, stockCells, type StockRow } from "./procureParts";

describe("parseProcureNote", () => {
  it("reads full-width codes and quantities", () => {
    expect(parseProcureNote("ＡＢ１２３４５６×１개")).toEqual({ items: [{ code: "AB123456", qty: 1 }], words: [] });
    expect(parseProcureNote("１２Ｋ３４５６×２개")).toEqual({ items: [{ code: "12K3456", qty: 2 }], words: [] });
    expect(parseProcureNote("L123456×１개").items).toEqual([{ code: "L123456", qty: 1 }]);
  });

  it("reads Yanmar codes with bracket or plain quantities", () => {
    expect(parseProcureNote("123456-78901(4)").items).toEqual([{ code: "123456-78901", qty: 4 }]);
    expect(parseProcureNote("1A2345-67890").items).toEqual([{ code: "1A2345-67890", qty: null }]);
    expect(parseProcureNote("1A2345-67890 2개, 9B8765-43210 x3").items).toEqual([
      { code: "1A2345-67890", qty: 2 },
      { code: "9B8765-43210", qty: 3 },
    ]);
  });

  it("drops a JD- prefix and merges the same code", () => {
    expect(parseProcureNote("JD-AB123456 ×1, ab123456 ×2").items).toEqual([{ code: "AB123456", qty: 3 }]);
  });

  it("keeps name words only when there is no code", () => {
    expect(parseProcureNote("각종 체인 및 러그")).toEqual({ items: [], words: ["체인", "러그"] });
    expect(parseProcureNote("오일필터 2개")).toEqual({ items: [], words: ["오일필터"] });
    expect(parseProcureNote("엔진오일 필터 교체 YH6115용 2개", "YH6115").words).toEqual(["엔진오일", "필터"]);
    expect(parseProcureNote("1A2345-67890 오일 필터 ×2").words).toEqual([]);
  });

  it("does not take model names, hours, money, dates or phones as codes", () => {
    expect(parseProcureNote("YH6115 체인", "YH6115").items).toEqual([]);
    expect(parseProcureNote("YT5113A 벨트").items).toEqual([]);
    expect(parseProcureNote("6150R-APT 미러", "6150R-APT").items).toEqual([]);
    expect(parseProcureNote("1500H 점검 50000원").items).toEqual([]);
    expect(parseProcureNote("2026-12-21 010-0000-0000 연락").items).toEqual([]);
  });

  it("round-trips a note written from the diagram picker", () => {
    const text = procureNoteText({ part_code: "1A2345-67890", part_name: "오일 필터", quantity: 2 });
    expect(text).toBe("1A2345-67890 오일 필터 ×2");
    expect(parseProcureNote(text).items).toEqual([{ code: "1A2345-67890", qty: 2 }]);
    expect(procureNoteText({ part_code: "AB123456", part_name: null, quantity: 0 })).toBe("AB123456 ×1");
  });
});

const row = (p: Partial<StockRow>): StockRow => ({
  part_code: "", alt_part_code: null, part_name: null, branch: "장흥", quantity: 0, location_main: null, location_sub: null, ...p,
});

describe("stockCells", () => {
  it("shows both warehouses with location and quantity, exact code first", () => {
    const rows = [
      row({ part_code: "1A2345-67890", branch: "장흥", quantity: 2, location_main: "A-3", location_sub: "2단", part_name: "필터" }),
      row({ part_code: "1A2345-67890-YNK", branch: "장흥", quantity: 5 }),
      row({ part_code: "1A2345-67890-YNK", branch: "Gangjin", quantity: 1, location_main: "B-1" }),
    ];
    const cells = stockCells("1A2345-67890", rows);
    expect(cells).toEqual([
      { branch: "장흥", code: "1A2345-67890", name: "필터", qty: 2, location: "A-3 2단", exact: true },
      { branch: "강진", code: "1A2345-67890-YNK", name: null, qty: 1, location: "B-1", exact: false },
    ]);
    expect(stockCellText(cells[0])).toBe("장흥 A-3 2단 · 2개");
    expect(stockCellText({ ...cells[1], location: "" })).toBe("강진 · 1개");
  });

  it("matches JD- stock codes and alternate codes", () => {
    const rows = [row({ part_code: "JD-AB123456", branch: "강진", quantity: 3 }), row({ part_code: "OTHER-1", alt_part_code: "AB123456", branch: "장흥", quantity: 1 })];
    expect(stockCells("AB123456", rows).map((c) => [c.branch, c.code, c.exact])).toEqual([["장흥", "OTHER-1", true], ["강진", "JD-AB123456", true]]);
    expect(stockCells("ZZ999999", rows)).toEqual([]);
  });
});

describe("nameCandidates", () => {
  it("keeps parts from this model's books and ranks by figure count", () => {
    const diagrams = new Map([
      ["d1", { id: "d1", title: "Fig.1 주행", model_name: "YH6115" }],
      ["d2", { id: "d2", title: "Fig.2 탈곡", model_name: "YH6115" }],
      ["d3", { id: "d3", title: "Fig.9", model_name: "YT5113" }],
    ]);
    const hs = [
      { diagram_id: "d1", part_code: "C-1", part_name: "체인" },
      { diagram_id: "d2", part_code: "C-2", part_name: "체인 (짧은)" },
      { diagram_id: "d1", part_code: "C-2", part_name: "체인 (짧은)" },
      { diagram_id: "d3", part_code: "C-3", part_name: "체인" },
    ];
    const out = nameCandidates(hs, diagrams, "YH6115");
    expect(out.map((c) => [c.code, c.diagrams.length])).toEqual([["C-2", 2], ["C-1", 1]]);
    expect(nameCandidates(hs, diagrams, null)).toEqual([]);
  });
});
