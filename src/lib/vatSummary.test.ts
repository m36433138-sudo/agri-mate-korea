import { describe, expect, it } from "vitest";
import { currentVatPeriod, monthsBetween, summarize, vatMonthly, vatPeriodRange, type VatSummaryData } from "./vatSummary";
import { taxSplit, taxTypeOfLines } from "./taxType";

const data: VatSummaryData = {
  switch_date: "2026-12-01",
  sales: [
    { ym: "2026-11", src: "mj", tax_type: "과세", n: 3, supply: 1000, vat: 100, total: 1100 },
    { ym: "2026-11", src: "mj", tax_type: "영세", n: 2, supply: 500, vat: 0, total: 500 },
    { ym: "2026-12", src: "app", tax_type: "과세", n: 4, supply: 2000, vat: 200, total: 2200 },
    { ym: "2026-12", src: "app", tax_type: "면세", n: 1, supply: 300, vat: 0, total: 300 },
  ],
  discounts: [{ ym: "2026-12", src: "app", n: 2, amount: 70 }],
  purchases: [
    { ym: "2026-11", invoice: true, is_return: false, n: 1, supply: 800, vat: 80, total: 880, n_no_vat: 0 },
    { ym: "2026-12", invoice: false, is_return: false, n: 2, supply: 400, vat: 40, total: 440, n_no_vat: 1 },
    { ym: "2026-12", invoice: true, is_return: true, n: 1, supply: 100, vat: 10, total: 110, n_no_vat: 0 },
  ],
  expenses: [{ ym: "2026-12", n: 5, amount: 550, vat: 50, n_no_vat: 3 }],
  customers: { 과세: 10, 영세: 4 },
};

describe("부가세 집계", () => {
  it("매출을 과세 구분·출처별로 모은다", () => {
    const s = summarize(data);
    expect(s.sales.과세).toEqual({ n: 7, supply: 3000, vat: 300, total: 3300 });
    expect(s.sales.영세.total).toBe(500);
    expect(s.sales.면세.total).toBe(300);
    expect(s.salesAll.total).toBe(4100);
    expect(s.salesBySrc.mj.total).toBe(1600);
    expect(s.salesBySrc.app.total).toBe(2500);
    expect(s.discounts).toEqual({ mj: 0, app: 70, n: 2 });
  });

  it("계산서·카드로 산 매입만 공제하고, 반품은 빼고 지출 부가세를 더한다", () => {
    const s = summarize(data);
    expect(s.purchases.net).toEqual({ n: 3, supply: 1100, vat: 110, total: 1210 });
    expect(s.purchases.returns.vat).toBe(10);
    expect(s.purchases.nNoVat).toBe(1);
    expect(s.purchases.deduct.vat).toBe(80);
    expect(s.purchases.pending.vat).toBe(40);
    expect(s.inputVat).toBe(80 - 10 + 50);
    expect(s.pendingVat).toBe(40);
    expect(s.outputVat).toBe(300);
    expect(s.payable).toBe(180);
    expect(s.customers).toEqual({ 과세: 10, 영세: 4, 면세: 0 });
  });

  it("서버가 보낸 공제 여부(카드 매입)를 계산서 표시보다 먼저 본다", () => {
    const s = summarize({ ...data, purchases: [
      { ym: "2026-12", invoice: false, deduct: true, is_return: false, n: 1, supply: 100, vat: 10, total: 110, n_no_vat: 0 },
      { ym: "2026-12", invoice: false, deduct: false, is_return: true, n: 1, supply: 50, vat: 5, total: 55, n_no_vat: 0 },
    ], expenses: [] });
    expect([s.inputVat, s.pendingVat, s.purchases.net.vat]).toEqual([10, -5, 5]);
  });

  it("빈 결과도 0으로", () => {
    const s = summarize(null);
    expect(s.payable).toBe(0);
    expect(s.salesAll.n).toBe(0);
  });

  it("달마다 한 줄, 기록 없는 달도 나온다", () => {
    const m = vatMonthly(data, "2026-10-01", "2026-12-31");
    expect(m.map((r) => r.ym)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(m[0].payable).toBe(0);
    expect(m[1]).toMatchObject({ salesSupply: 1000, salesVat: 100, zeroSales: 500, purchaseVat: 80, payable: 20 });
    expect(m[2]).toMatchObject({ salesVat: 200, exemptSales: 300, purchaseVat: -10, pendingVat: 40, expenseVat: 50, payable: 160 });
  });
});

describe("기간", () => {
  it("부가세 기·분기 날짜", () => {
    expect(vatPeriodRange(2026, "h2")).toEqual(["2026-07-01", "2026-12-31"]);
    expect(vatPeriodRange(2026, "q1")).toEqual(["2026-01-01", "2026-03-31"]);
    expect(vatPeriodRange(2028, "h1")).toEqual(["2028-01-01", "2028-06-30"]);
    expect(currentVatPeriod("2026-12-20")).toEqual({ year: 2026, key: "h2" });
    expect(currentVatPeriod("2027-03-02")).toEqual({ year: 2027, key: "h1" });
  });
  it("달 목록은 해를 넘어간다", () => {
    expect(monthsBetween("2026-11-15", "2027-02-01")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsBetween("2027-01-01", "2026-01-01")).toEqual([]);
  });
});

describe("과세 구분", () => {
  it("과세만 1.1로 나눈다", () => {
    expect(taxSplit(110000)).toEqual({ supply: 100000, vat: 10000 });
    expect(taxSplit(55555, "과세")).toEqual({ supply: 50505, vat: 5050 });
    expect(taxSplit(110000, "영세")).toEqual({ supply: 110000, vat: 0 });
    expect(taxSplit(-22000, "과세")).toEqual({ supply: -20000, vat: -2000 });
  });
  it("명세서 구분: 모두 영세율일 때만 영세율", () => {
    expect(taxTypeOfLines([{ tax_type: "영세", total: 100 }, { tax_type: "영세", total: 50 }, { tax_type: "과세", total: 0 }])).toBe("영세");
    expect(taxTypeOfLines([{ tax_type: "영세", total: 100 }, { tax_type: "과세", total: 50 }])).toBe("과세");
    expect(taxTypeOfLines([{ tax_type: null, total: 100 }])).toBe("과세");
  });
});
