import { describe, expect, it } from "vitest";
import { monthSpan, plFlatRows, rowsSheet, spanFor, spanName, vatMonthTotals, vatPeriodOf, vatSplitRows } from "./accountingViews";
import { lastYear, shiftPeriod } from "@/components/ledger/frame/bookPick";
import { addMonth, buildPl, plRange, type GlSums } from "./profitLoss";
import { summarize, vatMonthly, vatPeriodRange, VAT_PERIODS, type VatSummaryData } from "./vatSummary";

describe("monthSpan: 월 손익은 달 단위", () => {
  it("한 달·1월부터·여러 달을 가려요", () => {
    expect(monthSpan("2026-11-01", "2026-11-30")).toMatchObject({ from: "2026-11-01", to: "2026-11-30", snapped: false, months: 1, mode: "month", ym: "2026-11" });
    expect(monthSpan("2026-01-01", "2026-11-30")).toMatchObject({ snapped: false, months: 11, mode: "ytd" });
    expect(monthSpan("2026-01-01", "2026-01-31").mode).toBe("month");
    expect(monthSpan("2026-07-01", "2026-09-30")).toMatchObject({ months: 3, mode: "span" });
    expect(monthSpan("2025-01-01", "2026-01-31").mode).toBe("span");
  });
  it("달 중간을 고르면 그 달 전체로 넓히고 알려요", () => {
    expect(monthSpan("2026-11-10", "2026-12-05")).toMatchObject({ from: "2026-11-01", to: "2026-12-31", snapped: true, months: 2 });
    expect(monthSpan("2028-02-03", "2028-02-03")).toMatchObject({ from: "2028-02-01", to: "2028-02-29", snapped: true, mode: "month" });
  });
  it("예전 화면의 기간·견줄 기간과 같아요 (plRange, 앞 달, 작년)", () => {
    for (const ym of ["2026-12", "2027-01", "2028-02", "2027-03"]) {
      for (const mode of ["month", "ytd"] as const) {
        const [f, t] = plRange(ym, mode);
        expect(spanFor(mode, `${ym}-15`)).toEqual([f, t]);
        expect(lastYear(f, t)).toEqual(plRange(addMonth(ym, -12), mode));
      }
      const [f, t] = plRange(ym, "month");
      expect(shiftPeriod(f, t, -1)).toEqual(plRange(addMonth(ym, -1), "month"));
    }
  });
  it("기간 이름", () => {
    expect(spanName(monthSpan("2026-12-01", "2026-12-31"))).toBe("12월");
    expect(spanName(monthSpan("2026-01-01", "2026-12-31"))).toBe("2026년 1월부터 12월까지");
    expect(spanName(monthSpan("2026-07-01", "2026-09-30"))).toBe("2026년 7월 ~ 9월");
    expect(spanName(monthSpan("2025-11-01", "2026-02-28"))).toBe("2025년 11월 ~ 2026년 2월");
  });
});

const sums = (rows: GlSums["rows"], from = "2027-01-01", start = "2026-12-01", partsFrom: string | null = null): GlSums => ({
  from, to: "2027-01-31", start_on: start, ran_at: null, rows,
  unknown: { machines: 0, parts: 0, machine_price: 0, no_company: { all: 0, n: 0, sales: 0 }, no_branch: 0, pay_hidden: 0, pay_months: [], asset_months: [], adjusts: 0, parts_from: partsFrom, loose: 0, bank_pending: 0 },
});
describe("plFlatRows: 월 손익을 표 한 장으로", () => {
  const rows = [{ ym: "2027-01", grp: "", k: "sales_goods", dr: 0, cr: 1000 }, { ym: "2027-01", grp: "", k: "cogs", dr: 600, cr: 0 }, { ym: "2027-01", grp: "", k: "exp:유류비", dr: 100, cr: 0 }];
  it("판 돈 − 물건 값 = 남은 돈 − 비용 = 번 돈 차례이고 숫자는 buildPl 그대로", () => {
    const pl = buildPl(sums(rows), {}), out = plFlatRows(pl, null, { noPay: true });
    expect(out.filter((r) => r.kind).map((r) => [r.label, r.v])).toEqual([["판 돈", 1000], ["− 물건 값", 600], ["= 남은 돈", 400], ["− 월급·보험", "아직 없음"], ["− 그 밖의 비용", 100], ["= 번 돈", 300]]);
    expect(out.find((r) => r.id === "l:cost:exp:유류비")).toMatchObject({ depth: 1, v: 100, was: null });
    expect(out.every((r) => r.was === null)).toBe(true);
  });
  it("모르는 원가는 0 이 아니라 「모름」", () => {
    const pl = buildPl(sums(rows, "2026-11-01"), {}), out = plFlatRows(pl, null, { noPay: false });
    expect(pl.gross).toBeNull();
    expect(out.find((r) => r.id === "b:cogs")?.v).toBe("모름");
    expect(out.some((r) => r.id.startsWith("l:cogs"))).toBe(false);
    expect(out.find((r) => r.id === "gross")?.v).toBe("모름");
    expect(out.find((r) => r.id === "net")?.v).toBe("모름");
  });
  it("견줄 기간의 값과 그쪽의 모르는 값", () => {
    const pl = buildPl(sums(rows), {}), old = buildPl(sums([{ ym: "2026-11", grp: "", k: "sales_goods", dr: 0, cr: 700 }], "2026-11-01"), {});
    const out = plFlatRows(pl, old, { noPay: false });
    expect(out.find((r) => r.id === "b:sales")?.was).toBe(700);
    expect(out.find((r) => r.id === "b:cogs")?.was).toBe("모름");
    expect(out.find((r) => r.id === "net")?.was).toBe("모름");
    expect(out.find((r) => r.id === "l:cost:exp:유류비")?.was).toBe(0);
  });
});

describe("부가세 집계 표", () => {
  it("vatPeriodOf: 부가세 기간과 꼭 맞을 때만", () => {
    for (const key of VAT_PERIODS) { const [f, t] = vatPeriodRange(2027, key); expect(vatPeriodOf(f, t)).toEqual({ year: 2027, key }); }
    expect(vatPeriodOf("2026-12-01", "2026-12-31")).toBeNull();
    expect(vatPeriodOf("2026-07-01", "2027-06-30")).toBeNull();
  });
  const data: VatSummaryData = {
    switch_date: "2026-12-01", customers: { 과세: 3, 영세: 2 }, discounts: [],
    sales: [{ ym: "2027-01", src: "app", tax_type: "과세", n: 2, supply: 1000, vat: 100, total: 1100 }, { ym: "2027-02", src: "app", tax_type: "영세", n: 1, supply: 500, vat: 0, total: 500 }],
    purchases: [{ ym: "2027-01", invoice: true, is_return: false, n: 1, supply: 400, vat: 40, total: 440, n_no_vat: 0 }, { ym: "2027-01", invoice: false, is_return: false, n: 1, supply: 200, vat: 20, total: 220, n_no_vat: 0 }, { ym: "2027-02", invoice: true, is_return: true, n: 1, supply: 100, vat: 10, total: 110, n_no_vat: 0 }],
    expenses: [{ ym: "2027-02", n: 3, amount: 330, vat: 30, n_no_vat: 1 }],
  };
  it("vatSplitRows: 화면의 줄과 summarize 의 숫자가 같아요", () => {
    const s = summarize(data), rows = vatSplitRows(s), at = (id: string) => rows.find((r) => r.id === id)!;
    expect(rows.filter((r) => r.kind === "group").map((r) => r.label)).toEqual(["매출", "매입", "지출 (매입 전표 밖)"]);
    expect(rows.filter((r) => r.kind === "group").every((r) => r.total === null && r.n === null)).toBe(true);
    expect(at("sales:all")).toMatchObject({ kind: "sub", n: s.salesAll.n, supply: s.salesAll.supply, vat: s.salesAll.vat, total: s.salesAll.total });
    expect(at("buy:deduct").vat).toBe(s.purchases.deduct.vat);
    expect(at("buy:returns")).toMatchObject({ supply: -s.purchases.returns.supply, vat: -s.purchases.returns.vat, total: -s.purchases.returns.total });
    expect(at("buy:net").total).toBe(s.purchases.net.total);
    expect(at("exp:all")).toMatchObject({ n: 3, supply: 300, vat: 30, total: 330, memo: "부가세 안 적힌 지출 1건" });
    expect(vatSplitRows(summarize({ ...data, purchases: data.purchases.slice(0, 2) })).some((r) => r.id === "buy:returns")).toBe(false);
  });
  it("vatMonthTotals: 달별 합계가 집계와 같아요", () => {
    const s = summarize(data), t = vatMonthTotals(vatMonthly(data, "2027-01-01", "2027-06-30"));
    expect(t.salesVat).toBe(s.outputVat);
    expect(t.purchaseVat + t.expenseVat).toBe(s.inputVat);
    expect(t.pendingVat).toBe(s.pendingVat);
    expect(t.payable).toBe(s.payable);
  });
});

describe("rowsSheet", () => {
  it("머리글은 열쇠, 숫자 칸만 숫자 열, 빈 값은 null", () => {
    const sh = rowsSheet("요약", [{ 구분: "매출", 세액: 10, 메모: "" }, { 구분: "지출", 세액: "", 합계: 5 }], [30]);
    expect(sh.cells).toEqual([["구분", "세액", "메모", "합계"], ["매출", 10, "", null], ["지출", "", null, 5]]);
    expect(sh.numCols).toEqual([1, 3]);
    expect(sh.widths[0]).toBe(30);
    expect(rowsSheet("빈", []).cells).toEqual([[]]);
  });
});
