import { describe, expect, it } from "vitest";
import {
  accountProblem, accountTotals, buildVouchers, exportRange, generalSheetRows, isBalanced, journalSheetRows, normalizeExport,
  resolveAccounts, summarizeVouchers, totalsSheetRows, vatSheetRows, withoutMjBook, type ExportData, type Voucher,
} from "./douzoneExport";

const base = (over: Partial<ExportData> = {}): ExportData => ({
  switch_date: "2026-12-01", sales: [], receipts: [], purchases: [], vendor_payments: [], expenses: [], stock_machines: [], ...over,
});
const sale = (over: Record<string, unknown> = {}) => ({
  d: "2026-12-03", src: "app", origin_type: "repair", origin_id: "r1", customer_id: "c1", customer: "고객가", bizno: null,
  cls: "goods", tax_type: "과세", refund: false, refund_method: null, n: 1, supply: 10000, vat: 1000, total: 11000, items: "필터", ...over,
});
const lines = (v: Voucher) => v.lines.map((l) => `${l.side} ${l.code} ${l.amount}`);
const acc = resolveAccounts([]);
const build = (raw: Record<string, unknown>) => buildVouchers(normalizeExport({ switch_date: "2026-12-01", ...raw }), acc);

describe("계정과목", () => {
  it("관리자가 바꾼 코드만 덮고, 틀린 값은 무시해요", () => {
    const m = resolveAccounts([{ key: "sales_labor", code: "404", name: "공임수입" }, { key: "bank", code: "abc", name: "x" }, { key: "없는키", code: "999", name: "x" }]);
    expect(m.sales_labor).toEqual({ code: "404", name: "공임수입", custom: true });
    expect(m.bank).toEqual({ code: "103", name: "보통예금", custom: false });
    expect(m["exp:식대"].code).toBe("811");
    expect(accountProblem("12", "현금")).toMatch(/숫자/);
    expect(accountProblem("101", " ")).toMatch(/이름/);
    expect(accountProblem("101", "현금")).toBeNull();
  });
});

describe("매출", () => {
  it("과세 매출은 외상매출금 / 상품매출 + 부가세예수금, 유형 11", () => {
    const [v] = build({ sales: [sale()] });
    expect(v.source).toBe("매출");
    expect(lines(v)).toEqual(["차변 108 11000", "대변 401 10000", "대변 255 1000"]);
    expect(v.vat).toMatchObject({ code: "11", supply: 10000, vat: 1000, total: 11000 });
    expect(isBalanced(v)).toBe(true);
  });
  it("영세·면세는 부가세 줄 없이 12·13", () => {
    const [a, b] = build({ sales: [sale({ tax_type: "영세", supply: 5000, vat: 0, total: 5000 }), sale({ origin_id: "r2", tax_type: "면세", supply: 3000, vat: 0, total: 3000 })] });
    expect(lines(a)).toEqual(["차변 108 5000", "대변 401 5000"]);
    expect([a.vat?.code, b.vat?.code]).toEqual(["12", "13"]);
  });
  it("빼기 줄(반품·겹친 거래 취소)은 차변·대변을 바꾸고 매입매출 금액은 음수", () => {
    const [v] = build({ sales: [sale({ supply: -20000, vat: -2000, total: -22000 })] });
    expect(v.source).toBe("매출 취소");
    expect(lines(v)).toEqual(["대변 108 22000", "차변 401 20000", "차변 255 2000"]);
    expect(v.vat).toMatchObject({ supply: -20000, vat: -2000, total: -22000 });
  });
  it("공임·기계는 따로 고른 계정으로", () => {
    const m = resolveAccounts([{ key: "sales_labor", code: "404", name: "공임수입" }]);
    const vs = buildVouchers(normalizeExport({ switch_date: "2026-12-01", sales: [sale({ cls: "labor" }), sale({ cls: "machine", origin_type: "machine", origin_id: "m1" })] }), m);
    expect(vs.map((v) => v.lines[1].code)).toEqual(["404", "401"]);
    expect(vs[0].lines[1].account).toBe("공임수입");
  });
  it("환불 지급은 외상매출금 / 돌려준 돈 (매입매출 아님)", () => {
    const [v] = build({ sales: [sale({ refund: true, refund_method: "현금", supply: 30000, vat: 0, total: 30000, items: "환불 지급(현금)" })] });
    expect(v.source).toBe("환불");
    expect(v.vat).toBeNull();
    expect(lines(v)).toEqual(["차변 108 30000", "대변 101 30000"]);
  });
  it("고객 없는 매출은 확인 표시", () => {
    const [v] = build({ sales: [sale({ customer_id: null, customer: "(고객 없음)" })] });
    expect(v.flags).toContain("고객 없음");
  });
});

describe("입금·할인·대물", () => {
  const rc = (over: Record<string, unknown>) => ({ d: "2026-12-05", src: "app", kind: "payment", origin_type: "payment", customer_id: "c1", customer: "고객가", bizno: null, method: "계좌이체", bank_account: "은행;000", amount: 50000, item: "입금", ...over });
  it("받은 방법에 따라 현금·보통예금·미수금(카드)", () => {
    const vs = build({ receipts: [rc({}), rc({ method: "현금" }), rc({ method: "카드" }), rc({ src: "mj", method: "통장" })] });
    expect(vs.map((v) => v.lines[0].code)).toEqual(["103", "101", "120", "103"]);
    expect(vs.every((v) => v.lines[1].code === "108" && v.lines[1].side === "대변")).toBe(true);
    expect(vs[0].memo).toContain("은행 000");
  });
  it("할인은 매출할인, 대물은 상품", () => {
    const [a, b] = build({ receipts: [rc({ kind: "discount", method: "할인", amount: 1000 }), rc({ origin_type: "machine", method: "대물", amount: 3000000 })] });
    expect([a.source, a.lines[0].code]).toEqual(["할인", "403"]);
    expect([b.source, b.lines[0].code]).toEqual(["대물", "146"]);
  });
  it("융자금·판매금융 입금은 얀마로 바로 간 돈이라 외상매입금과 맞바꾼다", () => {
    const [a, b] = build({ receipts: [rc({ method: "융자금", amount: 5_000_000 }), rc({ method: "판매금융", amount: 7_000_000 })] });
    expect(lines(a)).toEqual(["차변 251 5000000", "대변 108 5000000"]);
    expect(lines(b)).toEqual(["차변 251 7000000", "대변 108 7000000"]);
    expect(a.memo).toContain("얀마로 바로 들어감");
    expect(a.flags).not.toContain("받은 방법 확인");
  });
  it("방법을 모르는 입금은 확인 표시", () => {
    const [v] = build({ receipts: [rc({ method: null })] });
    expect(v.flags).toContain("받은 방법 확인");
  });
});

describe("매입·출금·지출", () => {
  const pu = (over: Record<string, unknown>) => ({ id: "p1", d: "2026-12-07", vendor: "법인가(주)", bizno: null, kind: "parts", supply: 100000, vat: 10000, total: 110000, no_vat: false, method: "외상", tax_invoice: true, is_return: false, card: null, doc_number: null, branch: "장흥", items: "부품", ...over });
  it("외상 매입은 상품 + 부가세대급금 / 외상매입금, 유형 51", () => {
    const [v] = build({ purchases: [pu({})] });
    expect(lines(v)).toEqual(["차변 146 100000", "차변 135 10000", "대변 251 110000"]);
    expect(v.vat?.code).toBe("51");
    expect(v.flags).toEqual([]);
  });
  it("어음·카드·계산서 표시 안 된 매입", () => {
    const [a, b, c] = build({ purchases: [pu({ method: "어음" }), pu({ id: "p2", method: "카드", tax_invoice: false }), pu({ id: "p3", tax_invoice: false, vat: 0, supply: 50000, total: 50000 })] });
    expect(a.lines[2].code).toBe("252");
    expect([b.lines[2].code, b.vat?.code, b.flags.length]).toEqual(["253", "57", 0]);
    expect([c.vat?.code, c.flags]).toEqual(["53", ["계산서 표시 안 됨"]]);
  });
  it("영세율로 적은 매입은 52, 면세는 53 (부가세 줄 없음)", () => {
    const [a, b] = build({ purchases: [pu({ vat_mode: "영세", vat: 0, supply: 50000, total: 50000 }), pu({ id: "p2", vat_mode: "면세", vat: 0, supply: 50000, total: 50000 })] });
    expect([a.vat?.code, a.vat?.name, lines(a)]).toEqual(["52", "영세", ["차변 146 50000", "대변 251 50000"]]);
    expect(b.vat?.code).toBe("53");
  });
  it("매입 반품은 반대로, 매입매출 금액은 음수", () => {
    const [v] = build({ purchases: [pu({ is_return: true })] });
    expect(v.source).toBe("매입 반품");
    expect(lines(v)).toEqual(["대변 146 100000", "대변 135 10000", "차변 251 110000"]);
    expect(v.vat?.total).toBe(-110000);
  });
  it("거래처 출금은 외상매입금 / 보통예금", () => {
    const [v] = build({ vendor_payments: [{ id: "v1", d: "2026-12-09", vendor: "법인가(주)", bizno: null, amount: 70000, method: "계좌이체", bank_account: null, notes: null }] });
    expect(lines(v)).toEqual(["차변 251 70000", "대변 103 70000"]);
  });
  it("지출: 부가세 있으면 매입매출(카과), 없으면 일반전표, 모르는 분류는 잡비", () => {
    const ex = (over: Record<string, unknown>) => ({ id: "e1", d: "2026-12-10", vendor: "식당", bizno: null, category: "식대", description: "점심", amount: 22000, vat: 2000, method: "카드", card: "법인카드A", branch: null, ...over });
    const vs = build({ expenses: [ex({}), ex({ id: "e2", category: "유류비", vat: 0, method: "현금", vendor: "주유소" }), ex({ id: "e3", category: "없는분류", vat: 0, method: null, vendor: "가게" })] });
    expect(vs.map((v) => v.partner)).toEqual(["가게", "식당", "주유소"]);
    const [c, a, b] = vs;
    expect(lines(a)).toEqual(["차변 811 20000", "차변 135 2000", "대변 253 22000"]);
    expect(a.vat?.code).toBe("57");
    expect(b.vat).toBeNull();
    expect(lines(b)).toEqual(["차변 822 22000", "대변 101 22000"]);
    expect(c.lines[0].code).toBe("848");
    expect(c.flags).toContain("결제 방법 없음");
  });
});

describe("시트·요약", () => {
  const data = base({
    sales: normalizeExport({ sales: [sale(), sale({ d: "2026-12-02", origin_id: "r0", src: "mj", supply: 5000, vat: 500, total: 5500 })] }).sales,
    receipts: normalizeExport({ receipts: [{ d: "2026-12-03", src: "app", kind: "payment", origin_type: "payment", customer_id: "c1", customer: "고객가", method: "현금", amount: 11000, item: "입금(현금)" }] }).receipts,
  });
  const vs = buildVouchers(data, acc);
  it("날짜 → 원본 순서, 날짜마다 번호", () => {
    expect(vs.map((v) => [v.date, v.no, v.source])).toEqual([["2026-12-02", 1, "매출"], ["2026-12-03", 1, "매출"], ["2026-12-03", 2, "입금"]]);
  });
  it("일반전표에는 매입매출 전표가 안 들어가요", () => {
    const g = generalSheetRows(vs);
    expect(g).toHaveLength(2);
    expect(g.map((r) => r.구분)).toEqual([3, 4]);
    expect(g[0]).toMatchObject({ 월: 12, 일: 3, 번호: 2, 계정코드: "101", 차변: 11000, 대변: 0 });
    expect(vatSheetRows(vs)).toHaveLength(2);
    expect(journalSheetRows(vs)).toHaveLength(8);
  });
  it("계정별 합계와 차변=대변", () => {
    const t = accountTotals(vs);
    expect(t.find((r) => r.code === "108")).toMatchObject({ debit: 16500, credit: 11000 });
    const last = totalsSheetRows(vs).at(-1)!;
    expect(last["차변−대변"]).toBe(0);
    const s = summarizeVouchers(vs);
    expect([s.sales, s.salesVat, s.received, s.mjSales, s.unbalanced]).toEqual([16500, 1500, 11000, 5500, 0]);
    expect(s.debit).toBe(s.credit);
  });
  it("천년경영 기간 빼기", () => {
    expect(buildVouchers(withoutMjBook(data), acc)).toHaveLength(2);
  });
  it("기간", () => {
    expect(exportRange(2026, 2)).toEqual(["2026-02-01", "2026-02-28"]);
    expect(exportRange(2026, "h2")).toEqual(["2026-07-01", "2026-12-31"]);
    expect(exportRange(2024, "year")).toEqual(["2024-01-01", "2024-12-31"]);
  });
});
