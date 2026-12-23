import { describe, expect, it } from "vitest";
import { billingGap, pickReading, receiptProblems, sumMatches, totalGap, validBizNo, type ReceiptNumbers } from "./receiptCheck";

const today = "2026-12-23";
const line = (description: string, quantity: number | null, unit_price: number | null, amount: number) => ({ description, quantity, unit_price, amount });
const doc = (p: Partial<ReceiptNumbers>): ReceiptNumbers => ({ doc_type: "거래명세서", vendor: "가나상사", business_number: null, date: "2026-12-18", total: null, vat: null, items: [], ...p });
const kinds = (r: ReceiptNumbers, own?: { number?: string; name?: string }[]) => receiptProblems(r, today, own).map((p) => p.kind);

describe("receiptProblems", () => {
  it("맞는 명세서는 문제가 없다 (부가세 포함 / 별도 / 세액 못 읽음)", () => {
    const items = [line("필터", 2, 50_000, 100_000), line("오일", 3, 20_000, 60_000)];
    expect(kinds(doc({ items, total: 160_000, vat: 14_545 }))).toEqual([]);
    expect(kinds(doc({ items, total: 176_000, vat: 16_000 }))).toEqual([]);
    expect(kinds(doc({ items, total: 176_000 }))).toEqual([]);
  });
  it("단가는 공급가, 금액은 부가세 포함으로 적은 줄도 맞는 것으로 본다", () => {
    expect(kinds(doc({ items: [line("벨트", 2, 10_000, 22_000)], total: 22_000, vat: 2_000 }))).toEqual([]);
  });
  it("수량×단가가 금액과 다르거나 합계가 안 맞으면 알려 준다", () => {
    expect(kinds(doc({ items: [line("필터", 2, 50_000, 180_000)], total: 180_000 }))).toEqual(["line"]);
    const r = receiptProblems(doc({ items: [line("필터", 2, 50_000, 100_000)], total: 170_000 }), today);
    expect(r.map((p) => p.kind)).toEqual(["sum"]);
    expect(r[0].text).toContain("100,000원");
    expect(r[0].text).toContain("170,000원");
  });
  it("합계에 부가세가 빠진 값을 적으면 세액이 너무 커서 걸린다 (공급가를 합계로 읽은 경우)", () => {
    expect(kinds(doc({ items: [line("첨가제", 10, 117_600, 1_176_000)], total: 1_176_000, vat: 117_600 }))).toEqual(["vat"]);
    expect(kinds(doc({ items: [line("첨가제", 10, 117_600, 1_176_000)], total: 1_293_600, vat: 117_600 }))).toEqual([]);
  });
  it("반품(음수) 줄, 수량·단가를 모르는 줄은 건너뛰지 않고 합계만 본다", () => {
    expect(kinds(doc({ items: [line("필터", 2, 50_000, 100_000), line("반품", 1, -30_000, -30_000), line("운임", null, null, 5_000)], total: 75_000 }))).toEqual([]);
  });
  it("날짜가 앞날이거나 1년 넘게 지났으면 확인", () => {
    expect(kinds(doc({ date: "2028-12-18" }))).toEqual(["date"]);
    expect(kinds(doc({ date: "2024-12-18" }))).toEqual(["date"]);
    expect(kinds(doc({ date: "2026-12-24" }))).toEqual([]);
    expect(kinds(doc({ date: null }))).toEqual([]);
  });
  it("거래처가 우리 회사로 읽히면 확인", () => {
    const own = [{ name: "주식회사 우리농기", number: "123-45-67891" }];
    expect(kinds(doc({ vendor: "(주)우리농기" }), own)).toEqual(["self"]);
    expect(kinds(doc({ vendor: "다른집", business_number: "1234567891" }), own)).toEqual(["self"]);
    expect(kinds(doc({ vendor: "다른집" }), own)).toEqual([]);
  });
  it("카드명세서는 줄 계산·거래처를 보지 않는다", () => {
    expect(kinds(doc({ doc_type: "카드명세서", vendor: "우리농기", items: [line("주유", 40, 1_500, 58_000)], total: 58_000 }), [{ name: "우리농기" }])).toEqual([]);
  });
});

describe("pickReading / sumMatches / totalGap / billingGap", () => {
  const a = doc({ items: [line("필터", 2, 50_000, 180_000)], total: 100_000 });
  const b = doc({ items: [line("필터", 2, 50_000, 100_000)], total: 100_000 });
  it("문제가 적은 쪽을 쓰고, 같으면 두 번째를 쓴다", () => {
    const pa = receiptProblems(a, today), pb = receiptProblems(b, today);
    expect(pickReading(a, pa, b, pb)).toMatchObject({ read: b, problems: [], same: false });
    expect(pickReading(b, pb, a, pa).read).toBe(b);
    const twice = pickReading(a, pa, { ...a }, pa);
    expect(twice.same).toBe(true);
    expect(twice.problems).toHaveLength(2);
  });
  it("합계를 모르면 맞았다고 하지 않는다", () => {
    expect(sumMatches(doc({ items: [line("필터", 1, 1_000, 1_000)] }))).toBe(false);
    expect(sumMatches(b)).toBe(true);
  });
  it("찍힌 합계와의 차이: 10원까지는 같은 것으로", () => {
    expect(totalGap(1_176_000, 1_293_600)).toBe(-117_600);
    expect(totalGap(100_008, 100_000)).toBe(0);
    expect(totalGap(100_000, null)).toBeNull();
    expect(billingGap([{ labor_cost: 100_000, parts: [{ quantity: 2, unit_price: 15_000 }] }], 130_000)).toBe(0);
    expect(billingGap([{ labor_cost: 100_000, parts: [] }], 130_000)).toBe(-30_000);
    expect(billingGap([], null)).toBeNull();
  });
});

describe("validBizNo", () => {
  it("검사 숫자가 맞는 번호만 (한 자리 틀리면 걸린다)", () => {
    // 지어낸 번호: 앞 9자리 123456789 → 검사 숫자 1
    expect(validBizNo("123-45-67891")).toBe(true);
    expect(validBizNo("123-45-67890")).toBe(false);
    expect(validBizNo("123-45-67801")).toBe(false);
    expect(validBizNo("12345")).toBe(false);
    expect(validBizNo(null)).toBe(false);
  });
});
