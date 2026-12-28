import { describe, expect, it } from "vitest";
import { diffLabel, monthlyZero, taxPack, vatKeys, vatLabel, vatLines, type VatReady, type ZeroRow } from "./vatPrep";

const ready = (v: Partial<VatReady> = {}): VatReady => ({
  company: "a", from: "2026-07-01", to: "2026-12-31", key: "2026h2", has_rules: true,
  sales: { n: 2, tax: { n: 2, supply: 4_000_000, vat: 400_000 }, zero: { n: 0, supply: 0 }, free: { n: 0, supply: 0 }, inter: { n: 1, supply: 1_000_000, vat: 100_000 }, no_customer: 0, uploaded: null, last: null },
  loose: { n: 1, supply: 2_000_000, vat: 200_000, over_n: 0, ask_n: 0 },
  buys: { n: 4, open: 4, invoice: { n: 3, supply: 50_290_000, vat: 5_029_000 }, card: { n: 4, vat: 29_000 }, no_deduct: 8_000, no_deduct_n: 1, ask: 16_000, ask_n: 2, only_book: { n: 0, vat: 0 }, ok: 0, card_no_vat: 1, uploaded: null, last: null },
  out_vat: 600_000, in_vat: 5_034_000, diff: -4_434_000, zero_book: 4_522_000, unknown: 1, mj_unknown: 0, farm_n: 2, zero_unconfirmed: 6, prepaid: 0, task: null, ...v,
});
const zero = (v: Partial<ZeroRow>): ZeroRow => ({ d: "2026-12-04", src: "app", customer_id: "c", name: "고객가", branch: "장흥", item: "부품", qty: 5, supply: 500_000, company_id: "a", cls: "부품 판매", model: null, serial: null, proof: true, ...v });

describe("부가세 준비", () => {
  it("한 줄씩 더하면 예상 금액이 된다", () => {
    const r = ready();
    expect(vatLines(r).reduce((s, l) => s + l.sign * l.value, 0)).toBe(r.diff);
    expect(diffLabel(r.diff)).toBe("돌려받을 돈 (예상)");
    expect([diffLabel(1), diffLabel(0)]).toEqual(["낼 돈 (예상)", "낼 돈이 없어요 (예상)"]);
  });
  it("신고 기간은 가까운 기한부터", () => {
    expect(vatKeys("2026-12-28")).toEqual(["2026h2", "2026h1", "2025h2", "2025h1"]);
    expect(vatKeys("2027-01-20")[0]).toBe("2026h2"); // 1월 25일까지는 지난 기간
    expect(vatKeys("2027-02-01")[0]).toBe("2027h1");
    expect(vatKeys("2027-07-10")[0]).toBe("2027h1");
    expect(vatKeys("2026-12-28", true).slice(0, 3)).toEqual(["2026h2", "2026q4", "2026q3"]);
    expect([vatLabel("2026h2"), vatLabel("2026q4")]).toEqual(["2026년 2기", "2026년 10~12월"]);
  });
  it("달마다 품목마다 모은다", () => {
    expect(monthlyZero([zero({}), zero({ qty: null, supply: 22_000 }), zero({ d: "2026-09-01", cls: "공임", qty: 1, supply: 150_000 })])).toEqual([
      { 달: "2026-09", 종류: "공임", 건수: 1, 수량: 1, 금액: 150_000 }, { 달: "2026-12", 종류: "부품 판매", 건수: 2, 수량: 6, 금액: 522_000 }]);
  });
  it("세무사 엑셀: 다른 사업자·모르는 거래는 빼고, 주민번호 꼴은 가린다", () => {
    const sheets = taxPack("법인가(주)", ready(), {
      buys: [{ src: "계산서", id: "1", d: "2026-10-31", party: "거래처가", biz_no: "1238500041", item: null, supply: 100, vat: 10, state: "공제", reason: null, category: null, linked: false },
        { src: "카드", id: "2", d: "2026-11-05", party: "주유소사", biz_no: null, item: "메모 900101-1234567", supply: 50, vat: 5, state: "확인 필요", reason: null, category: "유류비", linked: false }],
      free_buys: [], sales: [{ d: "2026-11-20", party: "고객다", biz_no: null, tax_type: "영세", supply: 10, vat: 0, inter: true }], diffs: [],
    }, { rows: [zero({}), zero({ company_id: null }), zero({ company_id: "b" })], monthly: [], people: [], proofs: [], rules: [{ item_class: "공임", zero_ok: true, basis: null, valid_from: "2000-01-01", by: null }] });
    const by = Object.fromEntries(sheets.map((s) => [s.name, s.rows]));
    expect(sheets.map((s) => s.name)).toHaveLength(11);
    expect(by["영세율 판매"]).toHaveLength(1);
    expect(by["매입 계산서"]).toHaveLength(1);
    expect(JSON.stringify(sheets)).not.toContain("1234567");
    expect(by["매출 계산서"][0]).toMatchObject({ 과세구분: "영세율", 비고: "우리 사업자끼리" });
    expect(by["면세 매입"]).toEqual([{ 안내: "해당하는 것이 없어요" }]);
    expect(by["안내"]).toEqual(expect.arrayContaining([expect.objectContaining({ 항목: "부가세가 안 적힌 카드 지출", 내용: 1 }), expect.objectContaining({ 항목: "세무사 확인이 필요한 것" })]));
    expect(sheets.every((s) => s.name.length <= 31)).toBe(true);
  });
});
