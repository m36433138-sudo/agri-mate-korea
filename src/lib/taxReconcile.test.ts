import { describe, expect, it } from "vitest";
import { EXPENSE_CATEGORIES } from "./expenses";
import { compareSales, compareTotals, expenseLeft, expenseMismatch, issueDrafts, leftOf, purchaseLeft, suggestCategory, suggestPurchases, summarizeInvoices, type CompareRow, type PurchaseCand, type TaxInvoice } from "./taxReconcile";

const inv = (o: Partial<TaxInvoice> = {}): TaxInvoice => ({
  id: "i1", company_id: "A", doc_kind: "세금계산서", direction: "purchase", tax_type: "과세", nts_confirm_num: null, write_date: "2026-12-31", issue_date: null, nts_send_date: null, purpose_type: null,
  counterparty_id_type: "biz_no", counterparty_biz_no: "0000000031", counterparty_name: "(주)업체A", counterparty_ceo: null, counterparty_email: null, customer_id: null, vendor_id: null,
  supply_amount: 100000, vat_amount: 10000, total_amount: 110000, is_modified: false, reconcile_status: "unmatched", ignore_reason: null, raw_summary: null, tax_invoice_links: [], tax_invoice_items: [], ...o,
});
const buy = (id: string, date: string, total: number, o: Partial<PurchaseCand> = {}): PurchaseCand => ({ id, purchase_date: date, vendor_id: null, vendor_name: "업체 A", business_number: "000-00-00031", total_amount: total, is_return: false, tax_invoice: false, ...o });
const link = (target_id: string, allocated_amount: number) => ({ id: `l${target_id}`, target_type: "purchase", target_id, allocated_amount, created_expense: false });

describe("매입 추천", () => {
  it("같은 거래처·금액·가까운 날짜가 맨 앞, 이미 받은 매입은 뺀다", () => {
    const s = suggestPurchases(inv(), [buy("a", "2026-12-05", 110000), buy("b", "2026-12-29", 110000), buy("c", "2026-12-30", 110000, { tax_invoice: true }), buy("d", "2026-12-30", 110000, { vendor_name: "업체B", business_number: "0000000032" })]);
    expect(s.map((x) => x.ids[0])).toEqual(["b", "a", "d"]);
    expect(s[2].reason).toContain("거래처 이름이 달라요");
  });
  it("월합산: 그 달 매입 합계가 같으면 묶어서", () => {
    const s = suggestPurchases(inv(), [buy("a", "2026-12-05", 60000), buy("b", "2026-12-20", 50000), buy("x", "2026-11-30", 1000)]);
    expect(s[0]).toMatchObject({ ids: ["a", "b"], total: 110000, reason: "12월 매입 2건 합계와 같아요" });
  });
  it("사업자번호가 둘 다 있으면 이름보다 번호, 없으면 정리한 상호로", () => {
    expect(suggestPurchases(inv(), [buy("a", "2026-12-30", 110000, { business_number: "0000000099" })])[0].reason).toContain("거래처 이름이 달라요");
    expect(suggestPurchases(inv(), [buy("a", "2026-12-30", 110000, { business_number: null })])[0].score).toBeGreaterThan(90);
  });
  it("음수 수정세금계산서는 반품하고만 짝이 된다", () => {
    const minus = inv({ supply_amount: -100000, vat_amount: -10000, total_amount: -110000 });
    expect(suggestPurchases(minus, [buy("a", "2026-12-30", 110000), buy("r", "2026-12-30", 110000, { is_return: true })]).map((s) => s.ids)).toEqual([["r"]]);
    expect(suggestPurchases(inv(), [buy("r", "2026-12-30", 110000, { is_return: true })])).toEqual([]);
  });
  it("이미 이은 금액은 뺀 나머지로 본다", () => {
    const part = inv({ tax_invoice_links: [link("a", 60000)] });
    expect(leftOf(part)).toBe(50000);
    expect(suggestPurchases(part, [buy("b", "2026-12-30", 110000)], purchaseLeft([{ tax_invoice_links: [link("b", 60000)] }]))[0]).toMatchObject({ ids: ["b"], total: 50000 });
  });
  it("근거가 없으면 비운다, 매출 계산서는 추천하지 않는다", () => {
    expect(suggestPurchases(inv(), [buy("a", "2026-12-30", 5, { vendor_name: "업체B", business_number: null })])).toEqual([]);
    expect(suggestPurchases(inv({ direction: "sales" }), [buy("a", "2026-12-30", 110000)])).toEqual([]);
  });
  it("지출 분류 추천은 모두 지출 관리에 있는 이름", () => {
    for (const n of ["한국전력", "통신사가", "임대인가", "보험사가", "주유소가", "택배사가", "세무사가", "광고사가", "공구상가", "타이어가", "문구점가"]) expect(EXPENSE_CATEGORIES as readonly string[]).toContain(suggestCategory(n, ""));
    expect(suggestCategory("업체A", "품목")).toBeNull();
  });
});

it("합계는 제외를 빼고, 대사 전 금액은 남은 금액으로", () => {
  const s = summarizeInvoices([inv(), inv({ id: "2", reconcile_status: "partial", tax_invoice_links: [link("a", 100000)] }), inv({ id: "3", tax_type: "영세", vat_amount: 0, total_amount: 100000, reconcile_status: "matched" }), inv({ id: "4", reconcile_status: "ignored" })]);
  expect(s.byType.과세).toEqual({ n: 2, supply: 200000, vat: 20000, total: 220000 });
  expect(s.byType.영세.total).toBe(100000);
  expect(s.open).toEqual({ n: 2, total: 120000 });
  expect(s.ignored).toBe(1);
});

describe("매출 비교와 일괄발급", () => {
  const vat = (tax: string, total: number) => (tax === "과세" ? total - Math.round(total / 1.1) : 0);
  const r = (id: string | null, tax: string, ledger: number, invoice: number, o: Partial<CompareRow> = {}): CompareRow => ({ customer_id: id, customer: id && `고객${id}`, biz_no: "0000000021", address: null, email: null, tax_type: tax,
    ledger_supply: ledger - vat(tax, ledger), ledger_vat: vat(tax, ledger), ledger_total: ledger, invoice_n: invoice ? 1 : 0, invoice_supply: invoice - vat(tax, invoice), invoice_vat: vat(tax, invoice), invoice_total: invoice, ...o });
  const cs = compareSales([r("가", "과세", 110000, 0), r("나", "과세", 110000, 50000), r("나", "영세", 0, 60000), r("다", "과세", 100, 95), r("라", "면세", 5000, 0), r(null, "과세", 0, 7000), r("마", "영세", 100, 100)]);
  it("합계만 맞고 과세 구분이 엇갈린 고객도 차이로 본다", () => {
    expect(Object.fromEntries(cs.map((c) => [c.name, c.state]))).toEqual({ 고객가: "missing", 고객나: "missing", 고객다: "rounding", 고객라: "missing", "고객 미확인 계산서·매출": "over", 고객마: "ok" });
    expect(cs.find((c) => c.name === "고객나")!.diff).toBe(0);
    expect(compareTotals(cs).과세).toMatchObject({ ledger: 220100, invoice: 57095, diff: 163005 });
  });
  it("발급이 부족한 만큼만, 고객 미확인·끝수·면세는 빼고, 다른 구분에 초과 발급이 있으면 검토로", () => {
    const { drafts, exempt, review } = issueDrafts(cs);
    expect(drafts.map((d) => [d.name, d.taxType, d.supply, d.vat])).toEqual([["고객가", "과세", 100000, 10000]]);
    expect(review).toEqual([{ name: "고객나", taxType: "과세", reason: "다른 과세 구분에 초과 발급이 있어요" }]);
    expect(exempt).toBe(1);
  });
  it("합계가 같아도 공급가액·세액이 다르면 「세액 불일치」, 몇 원은 끝수", () => {
    const [c] = compareSales([r("가", "과세", 110000, 110000, { invoice_supply: 105000, invoice_vat: 5000 })]);
    expect([c.state, c.lines[0].diffSupply, c.lines[0].diffVat]).toEqual(["vat", -5000, 5000]);
    expect(compareTotals([c]).과세).toMatchObject({ diff: 0, diffVat: 5000 });
    expect(compareSales([r("가", "과세", 110000, 110000, { invoice_supply: 100001, invoice_vat: 9999 })])[0].state).toBe("rounding");
    expect(issueDrafts([c])).toEqual({ drafts: [], exempt: 0, review: [] });
  });
  it("초안은 공급가액·세액의 실제 차이를 쓰고, 모양이 이상하면 검토로 넘긴다", () => {
    const ok = issueDrafts(compareSales([r("가", "과세", 220007, 110000, { ledger_supply: 200006, ledger_vat: 20001 })]));
    expect(ok.drafts.map((d) => [d.supply, d.vat])).toEqual([[100006, 10001]]);
    const odd = issueDrafts(compareSales([r("나", "과세", 220000, 110000, { invoice_supply: 110000, invoice_vat: 0 })])); // 부족한 세액이 공급가의 10%가 아니다
    expect([odd.drafts, odd.review.map((x) => x.reason)]).toEqual([[], ["공급가액과 세액 차이가 맞지 않아요"]]);
  });
});

describe("이미 적어 둔 지출", () => {
  const e = (vendor: string | null, business_number: string | null) => ({ vendor, business_number });
  it("번호가 둘 다 있으면 번호로, 아니면 정리한 상호로 견준다", () => {
    expect([expenseMismatch(inv(), e("다른 이름", "000-00-00031")), expenseMismatch(inv(), e("업체 A", null))]).toEqual([null, null]);
    expect([expenseMismatch(inv(), e("업체A", "0000000099")), expenseMismatch(inv(), e("업체B", null)), expenseMismatch(inv(), e(null, null))]).toEqual(["사업자번호가 달라요", "거래처 이름이 달라요", "지출에 거래처가 없어요"]);
  });
  it("남은 금액", () => expect(expenseLeft({ amount: 110000, allocated: 60000 })).toBe(50000));
});
