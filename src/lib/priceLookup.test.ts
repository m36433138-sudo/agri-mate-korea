import { describe, expect, it } from "vitest";
import { baseCode, buildPriceRows, parsePastedParts, priceSheetRows, priceSummary, type PriceRow } from "./priceLookup";
import type { DiagramInventoryRow } from "./diagramInventory";

const inv = (part_code: string, branch: string, quantity: number, sales_price: number | null, extra: Partial<DiagramInventoryRow> = {}): DiagramInventoryRow => ({
  id: `${part_code}-${branch}`, part_code, alt_part_code: null, part_name: null, branch, quantity, location_main: null, location_sub: null,
  purchase_price: null, sales_price, ...extra,
});
const part = (rows: PriceRow[], i: number) => rows[i] as Extract<PriceRow, { kind: "part" }>;

describe("parsePastedParts", () => {
  it("엑셀 칸(번호 ⇥ 이름 ⇥ 메모), 번호 없는 줄은 묶음 제목, 빈 줄은 건너뜀", () => {
    const rows = parsePastedParts([
      "1A0000-11005\t프레임\t다른 번호 차이??",
      "스프레더 묶음\t\t",
      "",
      "\t\t",
      "1a0000-11700 핀",
      "1B0000-48100-2 구멍난 것\t아래 커버",
      "2C0000-18250-7 \t헤드",
    ].join("\n"));
    expect(rows).toEqual([
      { kind: "part", line: 1, code: "1A0000-11005", name: "프레임", note: "다른 번호 차이??" },
      { kind: "heading", line: 2, text: "스프레더 묶음" },
      { kind: "part", line: 5, code: "1A0000-11700", name: "핀", note: "" },
      { kind: "part", line: 6, code: "1B0000-48100-2", name: "아래 커버", note: "구멍난 것" },
      { kind: "part", line: 7, code: "2C0000-18250-7", name: "헤드", note: "" },
    ]);
  });

  it("볼트·와셔 같은 두 마디 번호와 -YNK도 읽는다", () => {
    expect(parsePastedParts("22217-060000\t와셔\n1S0000-32100-YNK").map((r) => r.kind === "part" && r.code)).toEqual(["22217-060000", "1S0000-32100-YNK"]);
  });
});

describe("baseCode", () => {
  it("앞 두 마디", () => {
    expect(baseCode("1e0000-13480-1")).toBe("1E0000-13480");
    expect(baseCode("22217-060000")).toBe("22217-060000");
  });
});

describe("buildPriceRows", () => {
  it("부품관리 판매가가 먼저, 없으면 공급가 × 1.1 × 1.35", () => {
    const rows = buildPriceRows(
      parsePastedParts("1A0000-11700\t핀\n1A0000-11800\t테이프"),
      [inv("1A0000-11700", "Jangheung", 12, 60800, { location_main: "JE7", location_sub: "6" }), inv("1A0000-11700", "강진", 13, 60800)],
      [{ part_code: "1A0000-11700", part_name: "PIN ASSY", supply_price: 41720 }, { part_code: "1A0000-11800", part_name: "TAPE", supply_price: 6650 }],
      [],
    );
    expect(part(rows, 0)).toMatchObject({ price: 60800, source: "재고", supply: 41720, englishName: "PIN ASSY" });
    expect(part(rows, 0).stock).toEqual([
      { branch: "장흥", qty: 12, location: "JE7/6", code: "1A0000-11700" },
      { branch: "강진", qty: 13, location: "", code: "1A0000-11700" },
    ]);
    expect(part(rows, 1)).toMatchObject({ price: 9900, source: "공급가표", stock: [] });
  });

  it("정확한 번호가 없으면 끝번호 없는 번호 값을 「비슷한 번호」로 쓰고, 다른 끝번호·얀마코리아는 비고에", () => {
    const rows = buildPriceRows(
      parsePastedParts("1E0000-17551-2\t받침\n1E0000-38510\t급치"),
      [inv("1E0000-17551", "장흥", 61, 58100), inv("1E0000-38510", "강진", 47, 17900)],
      [
        { part_code: "1E0000-17551", part_name: "EDGE", supply_price: 39850 },
        { part_code: "1E0000-38510", part_name: "TEETH", supply_price: 12250 },
        { part_code: "1E0000-38510-YNK", part_name: "TEETH", supply_price: 6610 },
      ],
      [],
    );
    expect(part(rows, 0)).toMatchObject({ price: 58100, source: "비슷한 번호", usedCode: "1E0000-17551" });
    expect(part(rows, 0).stock[0].qty).toBe(61);
    expect(part(rows, 0).notes).toContain("1E0000-17551-2는 따로 없어 1E0000-17551 값을 씀");
    expect(part(rows, 1).notes).toContain("1E0000-38510-YNK(얀마코리아) 공급가 6,610원");
  });

  it("정확한 번호 공급가가 있으면 다른 끝번호 재고는 비고로만", () => {
    const rows = buildPriceRows(
      parsePastedParts("1E0000-13480-1\t릴바"),
      [inv("1E0000-13480-W", "장흥", 1, 16300, { location_main: "JDD4-1" })],
      [{ part_code: "1E0000-13480-1", part_name: "BAR", supply_price: 12300 }, { part_code: "1E0000-13480", part_name: "BAR", supply_price: 8860 }],
      [],
    );
    expect(part(rows, 0)).toMatchObject({ price: 18300, source: "공급가표", stock: [] });
    expect(part(rows, 0).notes).toEqual(["장흥에 1E0000-13480-W 1개(JDD4-1), 판매가 16,300원", "1E0000-13480 공급가 8,860원"]);
  });

  it("예전 번호로 등록된 재고는 그 번호 줄보다 뒤, 번호 변경·다른 번호·메모", () => {
    const rows = buildPriceRows(
      parsePastedParts("1E0000-17530\t볼트\tL쪽"),
      [
        inv("26000-100403", "장흥", 0, 2600, { alt_part_code: "1E0000-17530" }),
        inv("1E0000-17530", "강진", 4, 2900, { alt_part_code: "1E9999-00001" }),
      ],
      [],
      [{ old_code: "1E0000-17530", new_code: "1E0000-17531" }, { old_code: "26000-100403", new_code: "1E0000-17530" }],
    );
    const r = part(rows, 0);
    expect(r).toMatchObject({ price: 2900, source: "재고" });
    expect(r.notes).toEqual([
      "메모: L쪽", "다른 번호 1E9999-00001", "장흥은 26000-100403로 등록(판매가 2,600원)", "바뀐 새 번호 1E0000-17531", "예전 번호 26000-100403",
    ]);
    expect(r.stock.map((s) => [s.branch, s.qty])).toEqual([["장흥", 0], ["강진", 4]]);
  });

  it("앞자리를 고친 번호와 못 찾은 번호, 요약·엑셀 줄", () => {
    const rows = buildPriceRows(
      parsePastedParts("묶음\nE0000-27683\t슬랫\n9Z0000-00000\t없는 것"),
      [inv("1E0000-27683", "강진", 58, 28700)],
      [],
      [],
      new Map([["E0000-27683", "1E0000-27683"]]),
    );
    expect(part(rows, 1)).toMatchObject({ code: "1E0000-27683", asked: "E0000-27683", price: 28700, no: 1 });
    expect(part(rows, 1).notes[0]).toBe("적어 주신 E0000-27683 → 1E0000-27683로 찾음");
    expect(part(rows, 2)).toMatchObject({ price: null, source: null, no: 2 });
    expect(priceSummary(rows)).toEqual({ total: 2, exact: 1, similar: 0, missing: 1 });
    const sheet = priceSheetRows(rows);
    expect(sheet[0]).toEqual(["묶음"]);
    expect(sheet[1].slice(0, 6)).toEqual([1, "1E0000-27683", "슬랫", "", 28700, "재고"]);
    expect(sheet[2][5]).toBe("없음");
  });
});
