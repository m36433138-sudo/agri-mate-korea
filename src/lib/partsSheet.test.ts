import { describe, expect, it } from "vitest";
import type { SimilarPart, StockRow } from "./designChange";
import { partsSheetHtml } from "./partsSheet";

const row = (part_code: string, branch: string, quantity: number, location_main: string | null) => ({ id: part_code + branch, part_code, alt_part_code: null, part_name: "부품<가>", part_name_en: null, branch, quantity, location_main, location_sub: null, purchase_price: 7777, sales_price: 9999 }) as unknown as StockRow;
const near = { code: "1X7230-51421", name: "케이블", turn: "new", branches: [{ branch: "강진", qty: 2, loc: "K-12" }], total: 2 } as unknown as SimilarPart;
const base = { title: "고른 부품", date: "2026.12.29", parts: [{ code: "1X9100-20010", need: 2 }, { code: "1X7230-51420", name: "케이블", need: 1 }], rows: [row("1X9100-20010", "장흥", 4, "J-1")], similarOf: (c: string) => (c === "1X7230-51420" ? [near] : []) };
describe("고른 부품 인쇄", () => {
  it("위치, 재고, 설계 변경 번호가 한 장에 나오고 가격은 없다", () => {
    const html = partsSheetHtml(base);
    for (const t of ["J-1", "재고 4개", "1X7230-51421", "새 번호", "강진 K-12 2개", "2가지", "부품&#60;가&#62;"]) expect(html).toContain(t);
    expect(html).not.toMatch(/7777|9999|7,777|9,999/);
  });
  it("위치 순은 창고별로 모으고, 없는 부품은 비슷한 번호의 자리를 적는다", () => {
    const html = partsSheetHtml({ ...base, view: "place" });
    expect(html.indexOf("장흥 1곳")).toBeLessThan(html.indexOf("강진 1곳"));
    expect(html).toContain("1X7230-51420의 비슷한 번호 · 도면 확인");
  });
});
