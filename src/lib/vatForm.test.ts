import { describe, expect, it } from "vitest";
import type { BuyRow, VatDetail, VatReady } from "@/lib/vatPrep";
import { NO_DEDUCT_ROWS, handTrades, boxOf, boxTrades, buildForm, cardSheet, formNotes, noDeductSheet, sumMatches, taxSum, typeSums, type InvRow } from "@/lib/vatForm";

const buy = (src: string, supply: number, vat: number, state: BuyRow["state"], o: Partial<BuyRow> = {}): BuyRow => ({ src, id: `${src}${supply}${state}`, d: "2026-08-05", party: "가게가", biz_no: null, item: null, supply, vat, state, reason: null, category: null, linked: false, ...o });
// 매입: 계산서 500만(세액 50만) 가운데 접대 30만(3만)·안 정한 기름값 20만(2만), 카드 공제 70만(7만)·카드 접대 80만(8만), 현금영수증 10만(1만), 장부에만 100만(10만)
const D: VatDetail = {
  buys: [buy("계산서", 4_500_000, 450_000, "공제", { biz_no: "123-81-00012" }), buy("계산서", 300_000, 30_000, "공제 안 됨", { reason: "접대", category: "접대", linked: true }), buy("계산서", 200_000, 20_000, "확인 필요", { category: "유류비", linked: true }),
    buy("카드", 700_000, 70_000, "공제"), buy("카드", 800_000, 80_000, "공제 안 됨", { reason: "접대" }), buy("현금영수증", 100_000, 10_000, "공제", { party: "가게나" }), buy("세금계산서", 1_000_000, 100_000, "장부에만")],
  free_buys: [{ d: "2026-09-01", party: "면세가", biz_no: null, supply: 400_000 }],
  sales: [{ d: "2026-09-10", party: "과세가", biz_no: "123-81-00020", tax_type: "과세", supply: 20_000_000, vat: 2_000_000, inter: false }, { d: "2026-09-11", party: "영세나", biz_no: null, tax_type: "영세", supply: 600_000, vat: 0, inter: false },
    { d: "2026-09-12", party: "면세다", biz_no: null, tax_type: "면세", supply: 50_000, vat: 0, inter: false }],
  diffs: [{ customer_id: "c1", name: "과세가", book_supply: 30_000_000, book_vat: 3_000_000, inv_supply: 20_000_000, inv_vat: 2_000_000, reason: null, by: null }],
};
// vat_ready 가 같은 자료에서 내놓는 값 (0144 _vat_ready 의 규칙대로 손으로 셈)
const R = {
  company: "a", from: "2026-07-01", to: "2026-12-31", key: "2026h2", has_rules: true,
  sales: { n: 3, tax: { n: 1, supply: 20_000_000, vat: 2_000_000 }, zero: { n: 1, supply: 600_000 }, free: { n: 1, supply: 50_000 }, inter: { n: 0, supply: 0, vat: 0 }, no_customer: 0, uploaded: "2027-01-02", last: "2026-09-12" },
  loose: { n: 1, supply: 10_000_000, vat: 1_000_000, over_n: 0, ask_n: 1 },
  buys: { n: 1, open: 0, invoice: { n: 1, supply: 4_500_000, vat: 500_000 }, card: { n: 3, vat: 160_000 }, no_deduct: 110_000, no_deduct_n: 2, ask: 20_000, ask_n: 1, only_book: { n: 1, vat: 100_000 }, ok: 530_000, card_no_vat: 0, uploaded: "2027-01-02", last: "2026-09-10" },
  out_vat: 3_000_000, in_vat: 530_000, diff: 2_470_000, zero_book: 1_000_000, unknown: 0, mj_unknown: 0, farm_n: 1, zero_unconfirmed: 0, prepaid: 400_000, task: null,
} as VatReady;

describe("부가가치세 신고서 (별지 제21호서식)", () => {
  const f = buildForm(R, D), at = (id: string) => boxOf(f, id)!;
  it("세액은 부가세 준비와 같다: (9) = 매출세액, (18) = 매입세액, ㉰ = 낼 돈", () => {
    expect(at("9").tax).toBe(R.out_vat);
    expect(at("18").tax).toBe(R.in_vat);
    expect(at("tax").tax).toBe(R.diff);
    expect(at("9").tax! - at("18").tax!).toBe(at("tax").tax);
    expect(at("10").tax).toBe(R.buys.invoice.vat);
  });
  it("칸끼리의 셈이 서식과 같다", () => {
    expect(at("1").tax! + at("3+4").tax!).toBe(at("9").tax);
    expect(at("9").amount).toBe(20_000_000 + 10_000_000 + 600_000 + 400_000);
    expect(at("16").tax).toBe(at("10").tax! + at("15").tax!);
    expect(at("18").tax).toBe(at("16").tax! - at("17").tax!);
    expect(at("18").amount).toBe(at("16").amount! - at("17").amount!);
    expect([at("15").tax, at("52").tax, at("44").tax]).toEqual([80_000, 80_000, 80_000]);
    expect([at("17").tax, at("53").tax, at("56").tax]).toEqual([50_000, 50_000, 50_000]);
    expect(at("30").tax).toBe(R.diff - R.prepaid);
    expect(at("35").amount).toBe(at("9").amount);
    expect([at("88").amount, at("89").amount]).toEqual([50_000, 400_000]);
  });
  it("모르는 칸은 0 이 아니라 null 이다", () => {
    for (const id of ["2", "3", "4", "7", "12", "13", "14", "19", "29", "45", "54"]) { expect(at(id).tax, id).toBeNull(); expect(["ask", "none"], id).toContain(at(id).state); }
    expect(at("53").state).toBe("rough"); // 아직 안 정한 것이 섞여 있다
    expect(at("6")).toMatchObject({ amount: 400_000, state: "rough" });
    expect(boxOf(buildForm({ ...R, zero_book: 100_000 }, D), "6")).toMatchObject({ amount: null, state: "ask" });
  });
  it("자세한 줄이 아직 없으면 세액 합계만 나오고 나머지는 모름", () => {
    const g = buildForm(R, null);
    expect([boxOf(g, "9")!.tax, boxOf(g, "18")!.tax, boxOf(g, "tax")!.tax, boxOf(g, "10")!.tax]).toEqual([R.out_vat, R.in_vat, R.diff, 500_000]);
    expect([boxOf(g, "15")!.tax, boxOf(g, "17")!.tax, boxOf(g, "16")!.tax, boxOf(g, "18")!.amount]).toEqual([null, null, null, null]);
  });
  it("칸 번호가 겹치지 않고 서식 차례대로다", () => {
    expect(new Set(f.map((x) => x.id)).size).toBe(f.length);
    const nums = f.filter((x) => /^\(\d+\)$/.test(x.no) && x.part !== "extra").map((x) => Number(x.no.slice(1, -1)));
    expect(nums).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });
  it("칸을 누르면 그 칸을 이룬 거래가 나오고, 합이 칸과 같다", () => {
    const total = (id: string) => { const t = boxTrades(id, D); return [t.reduce((a, x) => a + x.supply, 0), t.reduce((a, x) => a + (x.vat ?? 0), 0)]; };
    for (const id of ["1", "3+4", "5", "10", "15", "17", "16", "18", "53", "88", "89"]) { const b = at(id); expect(total(id), id).toEqual([b.amount, b.tax ?? 0]); }
    expect(total("9")[1]).toBe(at("9").tax);
    expect(typeSums(boxTrades("10", D))).toEqual([{ type: "51", name: "과세", n: 1, supply: 4_500_000, vat: 450_000 }, { type: "54", name: "불공", n: 2, supply: 500_000, vat: 50_000 }]);
    expect(typeSums(boxTrades("15", D)).map((x) => [x.type, x.n])).toEqual([["57", 1], ["61", 1]]);
    expect(boxTrades("7", D)).toEqual([]);
  });
  it("손으로 적은 매입매출전표는 유형대로 칸을 알려 주되 칸에 더하지 않는다", () => {
    const h = handTrades([{ kind: "manual", code: "11", supply: 1_000_000, vat: 100_000 }, { kind: "manual", code: "57", supply: 200_000, vat: 20_000 }, { kind: "manual", code: "54", supply: 300_000, vat: 30_000 }, { kind: "auto", code: "11", supply: 9, vat: 9 }, { kind: "manual", code: "99", supply: 1, vat: 0 }], f);
    expect(h.rows.map((x) => [x.no, x.n, x.vat])).toEqual([["(1)", 1, 100_000], ["(44)", 1, 20_000], ["(10)", 1, 30_000], ["", 1, 0]]);
    expect([h.n, h.vat]).toEqual([4, 80_000]); // 낼 돈이 늘어나는 쪽이 +, 불공은 세액에 영향 없음
    expect(at("1").tax).toBe(2_000_000);
  });
  it("넣지 못한 것을 알려 준다", () => {
    const t = formNotes(R).map((x) => x.text).join("\n");
    expect(t).toMatch(/못 찾은 매입 1건/); expect(t).toMatch(/안 정한 지출 1건/); expect(t).toMatch(/농민 확인/);
    expect(formNotes({ ...R, sales: { ...R.sales, uploaded: null }, buys: { ...R.buys, uploaded: null } })[0].text).toMatch(/올리지 않았어요/);
  });
});

describe("세금계산서합계표", () => {
  const inv = (o: Partial<InvRow>): InvRow => ({ id: Math.random().toString(36), direction: "sales", tax_type: "과세", write_date: "2026-09-10", counterparty_name: "법인가(주)", counterparty_biz_no: "123-81-00012", counterparty_id_type: "biz_no", supply_amount: 1_000_000, vat_amount: 100_000, nts_confirm_num: "2026091041000012AAAA0001", ...o });
  const rows = [inv({}), inv({ supply_amount: 2_000_000, vat_amount: 200_000, counterparty_biz_no: "1238100012" }), inv({ counterparty_name: "고객가", counterparty_biz_no: null, counterparty_id_type: "resident_masked", supply_amount: 300_000, vat_amount: 30_000 }),
    inv({ tax_type: "영세", counterparty_name: "법인나(주)", counterparty_biz_no: "123-81-00020", supply_amount: 500_000, vat_amount: 0 }), inv({ nts_confirm_num: null, counterparty_name: "법인나(주)", counterparty_biz_no: "123-81-00020", supply_amount: 700_000, vat_amount: 70_000 }),
    inv({ tax_type: "면세", supply_amount: 90_000, vat_amount: 0 }), inv({ direction: "purchase", supply_amount: 4_000_000, vat_amount: 400_000 })];
  it("같은 사업자번호는 한 줄, 전자와 전자 외는 따로, 주민번호 발급분은 번호 없이", () => {
    const t = taxSum(rows, "sales");
    expect(t.parties.map((p) => [p.name, p.n, p.supply, p.e, p.resident])).toEqual([["법인가(주)", 2, 3_000_000, true, false], ["법인나(주)", 1, 500_000, true, false], ["고객가", 1, 300_000, true, true], ["법인나(주)", 1, 700_000, false, false]]);
    expect(t.parties.find((p) => p.resident)!.biz_no).toBeNull();
    expect(t.e).toEqual({ biz: { parties: 2, n: 3, supply: 3_500_000, vat: 300_000 }, resident: { parties: 1, n: 1, supply: 300_000, vat: 30_000 }, sum: { parties: 3, n: 4, supply: 3_800_000, vat: 330_000 } });
    expect(t.paper.sum).toEqual({ parties: 1, n: 1, supply: 700_000, vat: 70_000 });
    expect(t.total).toEqual({ parties: 4, n: 5, supply: 4_500_000, vat: 400_000 });
    expect(taxSum(rows, "sales", "free").total).toMatchObject({ n: 1, supply: 90_000 });
    expect(taxSum(rows, "purchase").total).toMatchObject({ n: 1, vat: 400_000 });
  });
  it("신고서 칸과 맞는지 알려 준다", () => {
    const r = { ...R, sales: { ...R.sales, tax: { n: 4, supply: 4_000_000, vat: 400_000 }, zero: { n: 1, supply: 500_000 } } } as VatReady;
    expect(sumMatches(taxSum(rows, "sales"), r, "sales").every((x) => x.ok)).toBe(true);
    expect(sumMatches(taxSum(rows, "purchase"), R, "purchase")[0]).toMatchObject({ sheet: 400_000, form: 500_000, ok: false });
  });
});

describe("신용카드매출전표등 수령명세서 · 공제받지 못할 매입세액 명세서", () => {
  it("수령명세서: 공제되는 줄만, 합계는 신고서 (44)와 같다", () => {
    const c = cardSheet(D), at = (id: string) => c.lines.find((x) => x.id === id)!;
    expect(at("4")).toMatchObject({ n: 2, supply: 800_000, vat: 80_000 });
    expect(at("4").vat).toBe(boxOf(buildForm(R, D), "44")!.tax);
    expect(at("5")).toMatchObject({ n: 1, vat: 10_000 }); expect(at("7+8")).toMatchObject({ n: 1, vat: 70_000, state: "rough" });
    expect([at("6").vat, at("7").vat, at("8").vat]).toEqual([null, null, null]);
    expect(c.parties.map((p) => [p.src, p.party, p.vat])).toEqual([["카드", "가게가", 70_000], ["현금영수증", "가게나", 10_000]]);
    expect(c.left.map((x) => x.vat)).toEqual([80_000]);
  });
  it("공제 못 받는 명세: 사유는 서식의 여덟 가지, 합계 ⑨ = 신고서 (53)", () => {
    const s = noDeductSheet(D);
    expect(s.lines.slice(0, 8).map((x) => x.no)).toEqual(NO_DEDUCT_ROWS.map((x) => x.no));
    expect(s.lines.find((x) => x.no === "④")).toMatchObject({ n: 1, supply: 300_000, vat: 30_000 });
    expect(s.lines.find((x) => x.id === "ask")).toMatchObject({ n: 1, vat: 20_000, state: "ask" });
    expect(s.total.vat).toBe(boxOf(buildForm(R, D), "53")!.tax);
    expect(s.lines.reduce((a, x) => a + x.vat, 0)).toBe(s.total.vat);
    expect(s.cards.map((x) => x.vat)).toEqual([80_000]);
  });
  it("서식 사유에 그대로 안 맞는 까닭은 따로 보인다", () => {
    const s = noDeductSheet({ ...D, buys: [buy("계산서", 100_000, 10_000, "공제 안 됨", { reason: "면세 관련" }), buy("계산서", 50_000, 5_000, "공제 안 됨", { reason: "승용차" }), buy("계산서", 40_000, 4_000, "공제 안 됨", { reason: "사업과 무관" })] });
    expect(s.lines.find((x) => x.id === "loose")).toMatchObject({ n: 1, vat: 10_000 });
    expect([s.lines.find((x) => x.no === "③")!.vat, s.lines.find((x) => x.no === "②")!.vat, s.lines.find((x) => x.no === "⑤")!.vat]).toEqual([5_000, 4_000, 0]);
  });
});
