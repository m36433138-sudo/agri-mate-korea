import { describe, it, expect } from "vitest";
import { bundleReceipts, bundleText, groupBundles, isBuying, receiptToRows, totalsByCategory, expenseSheet, type Expense } from "./expenses";

const extra = { receipt_path: "a/b.jpg", receipt_group: "g1" };

describe("영수증 → 지출 표", () => {
  it("품목마다 한 줄, 0원 안내 줄은 뺀다", () => {
    const rows = receiptToRows({
      vendor: "농협주유소", business_number: null, date: "2026-11-10", payment_method: "카드", total: 85000, vat: null,
      items: [
        { description: "경유", quantity: 50, unit_price: 1700, amount: 85000, category: "유류비" },
        { description: "적립 안내", quantity: null, unit_price: null, amount: 0, category: "기타" },
      ],
    }, "2026-11-17", extra);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ expense_date: "2026-11-10", category: "유류비", amount: 85000, receipt_group: "g1" });
  });
  it("날짜를 못 읽으면 오늘, 목록에 없는 분류는 기타", () => {
    const rows = receiptToRows({ vendor: null, business_number: null, date: "11월", payment_method: null, total: null, vat: null,
      items: [{ description: "볼트", quantity: 1, unit_price: 500, amount: 500, category: "잡화" }] }, "2026-11-17", extra);
    expect(rows[0]).toMatchObject({ expense_date: "2026-11-17", category: "기타" });
  });
  it("줄이 없으면 합계로 한 줄", () => {
    const rows = receiptToRows({ vendor: "한식당", business_number: null, date: null, payment_method: null, total: 32000, vat: null, items: [] }, "2026-11-17", extra);
    expect(rows).toEqual([expect.objectContaining({ amount: 32000, description: "한식당 결제" })]);
  });
  it("분류별 합계는 큰 순", () => {
    expect(totalsByCategory([{ category: "식대", amount: 10000 }, { category: "유류비", amount: 50000 }, { category: "식대", amount: 5000 }]))
      .toEqual([{ category: "유류비", amount: 50000 }, { category: "식대", amount: 15000 }]);
  });
  it("엑셀 마지막 줄은 금액 합계", () => {
    const r = (amount: number) => ({ expense_date: "2026-11-01", category: "기타", description: "", amount } as Expense);
    const sheet = expenseSheet([r(1000), r(2500)]);
    expect(sheet[sheet.length - 1][7]).toBe(3500);
  });
});

describe("카드명세서", () => {
  it("줄마다 이용일·가맹점을 쓴다", async () => {
    const { receiptToRows } = await import("./expenses");
    const rows = receiptToRows({
      doc_type: "카드명세서", vendor: "농협카드", business_number: null, date: "2026-11-25", payment_method: "카드", total: 63000, vat: null,
      items: [
        { date: "2026-11-03", merchant: "장흥주유소", description: "장흥주유소", quantity: null, unit_price: null, amount: 50000, category: "유류비" },
        { date: null, merchant: null, description: "연회비", quantity: null, unit_price: null, amount: 13000, category: "세금·수수료" },
      ],
    }, "2026-11-29", { receipt_path: null, receipt_group: "g" });
    expect(rows.map((r) => [r.expense_date, r.vendor])).toEqual([["2026-11-03", "장흥주유소"], ["2026-11-25", "농협카드"]]);
  });
});

describe("영수증 묶기", () => {
  const r = (id: string, o: Partial<Expense>) => ({ id, expense_date: "2026-12-29", vendor: "식당가", category: "식대", description: id, quantity: null, amount: 1000, payment_method: "카드", source: "ai", receipt_group: "g1", receipt_path: null, used_by: "직원A", card_id: null, ...o } as Expense);
  it("매입 전표에서 온 줄만 매입으로 본다", () => {
    expect(isBuying({ category: "작업기 매입", source: "purchase" })).toBe(true);
    expect(isBuying({ category: "기타", source: "yanmar" })).toBe(true);
    expect(isBuying({ category: "식대", source: "ai" })).toBe(false);
  });
  it("한 영수증은 하나로, 가맹점이 다른 카드 명세서 줄은 따로", () => {
    const list = bundleReceipts([r("찌개", { amount: 44000 }), r("만두", { amount: 24000 }), r("주유", { vendor: "주유소" }), r("혼자", { receipt_group: null }), r("혼자2", { receipt_group: null })]);
    expect(list.map((b) => [b.rows.length, b.total])).toEqual([[2, 68000], [1, 1000], [1, 1000], [1, 1000]]);
    expect(bundleText(list[0])).toBe("찌개 외 1가지");
  });
  it("날짜별은 최근 날, 사람별은 많이 쓴 사람 먼저이고 안 적힌 것은 맨 뒤", () => {
    const list = bundleReceipts([r("a", { receipt_group: "a", used_by: null, amount: 9000 }), r("b", { receipt_group: "b", expense_date: "2026-12-30" }), r("c", { receipt_group: "c", used_by: "직원B", amount: 5000 })]);
    expect(groupBundles(list, "day").map((g) => [g.label, g.total])).toEqual([["12월 30일 (수)", 1000], ["12월 29일 (화)", 14000]]);
    expect(groupBundles(list, "person").map((g) => g.label)).toEqual(["직원B", "직원A", "쓴 사람 안 적음"]);
  });
});
