import { describe, expect, it } from "vitest";
import { groupPaymentSlips, quickRanges, roundingDiscount, slipSummary, slipTotals } from "./paymentSlips";

const row = (o: Partial<Parameters<typeof groupPaymentSlips>[0][number]>) => ({
  id: "x", amount: 0, paid_date: "2026-11-30", method: null, notes: null, customer_id: "c1", customer_name: "이용남", ...o,
});

describe("입금전표", () => {
  it("한 번 받은 돈은 미수금 여러 건에 나뉘어도 한 줄 (입금·할인 따로 합계)", () => {
    const slips = groupPaymentSlips([
      row({ id: "a", batch_id: "b1", amount: 2000000, method: "계좌이체", bank_account: "농협 301-0151", created_at: "2026-11-30T05:00:00Z" }),
      row({ id: "b", batch_id: "b1", amount: 50000, method: "할인", is_discount: true, created_at: "2026-11-30T05:00:00Z" }),
      row({ id: "c", batch_id: "b1", amount: 30000, method: "계좌이체", created_at: "2026-11-30T05:00:00Z" }),
      row({ id: "d", amount: 1360000, method: "현금", customer_id: "c2", customer_name: "고동길", created_at: "2026-11-30T06:00:00Z" }),
      row({ id: "e", batch_id: "b2", amount: 190, is_discount: true, customer_id: "c3", customer_name: "채용백", paid_date: "2026-11-29" }),
    ]);
    expect(slips.map((s) => [s.key, s.customer_name, s.amount, s.discount, s.method, s.bank])).toEqual([
      ["d", "고동길", 1360000, 0, "현금", null],
      ["b1", "이용남", 2030000, 50000, "계좌이체", "농협 301-0151"],
      ["b2", "채용백", 0, 190, "할인", null],
    ]);
    expect(slipTotals(slips)).toEqual({ count: 3, amount: 3390000, discount: 50190 });
  });

  it("끝전 할인·입금합계·현미수", () => {
    expect(roundingDiscount(3164190, 3000000)).toBe(4190);
    expect(roundingDiscount(1000000, 1000000)).toBe(0);
    expect(slipSummary(3164190, 3000000, 164190)).toEqual({ total: 3164190, after: 0, over: false });
    expect(slipSummary(100, 90, 20).over).toBe(true);
  });

  it("기간 빠른 고르기 (월요일부터 한 주)", () => {
    expect(quickRanges("2026-11-30")).toEqual([
      { label: "오늘", from: "2026-11-30", to: "2026-11-30" },
      { label: "어제", from: "2026-11-29", to: "2026-11-29" },
      { label: "이번 주", from: "2026-11-30", to: "2026-11-30" },
      { label: "이번 달", from: "2026-11-01", to: "2026-11-30" },
    ]);
    expect(quickRanges("2026-12-03")[2]).toEqual({ label: "이번 주", from: "2026-11-30", to: "2026-12-03" });
  });
});
