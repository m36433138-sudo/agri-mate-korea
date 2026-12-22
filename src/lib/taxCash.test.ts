import { describe, expect, it } from "vitest";
import { cashParties, cashWindow, isOwnInvoice, liveInvoices, matchCash, ownNumbers, skipReason, sumStates, type CashInvoice, type CashRaw, type CashRawTx } from "./taxCash";
import { candReason, pickRows, type CustomerHint, type HintCand } from "./taxCustomers";

const inv = (id: string, on: string, total: number): CashInvoice => ({ id, on, total, type: "과세", name: "업체가" });
const tx = (id: string, on: string, amount: number, more: Partial<CashRawTx> = {}): CashRawTx => ({ id, side: "out", on, amount, name: "업체가", desc: "인터넷당행", key: "v:1", how: "name", many: false, staff: false, own: false, ...more });
const raw = (invoices: CashInvoice[], txs: CashRawTx[]): CashRaw => ({ parties: [{ key: "v:1", side: "out", name: "업체가", customer_id: null, vendor_id: "1", invoices }], txs });
const states = (r: CashRaw) => Object.fromEntries(matchCash(r).txs.map((t) => [t.id, t.state]));

describe("통장 거래와 계산서 맞추기", () => {
  it("같은 금액이 여럿이면 날짜가 가까운 짝부터", () => {
    const r = matchCash(raw([inv("i1", "2026-03-31", 100), inv("i2", "2026-04-30", 100)], [tx("a", "2026-04-29", 100), tx("b", "2026-05-31", 100), tx("c", "2026-06-30", 100)]));
    expect(r.byTx.get("a")!.invoices.map((i) => i.id)).toEqual(["i2"]);
    expect(r.byTx.get("b")!.invoices.map((i) => i.id)).toEqual(["i1"]);
    expect(r.byTx.get("c")!.state).toBe("none"); // 계산서보다 한 번 더 나간 돈
    expect(r.paid.get("i1")!.map((t) => t.id)).toEqual(["b"]);
  });

  it("여러 장을 한 번에 내거나 한 장을 나눠 내도 맞춘다", () => {
    expect(states(raw([inv("i1", "2026-05-01", 30), inv("i2", "2026-05-11", 70)], [tx("a", "2026-05-31", 100)]))).toEqual({ a: "ok" });
    expect(states(raw([inv("i1", "2026-05-01", 100)], [tx("a", "2026-05-02", 40), tx("b", "2026-05-20", 60)]))).toEqual({ a: "ok", b: "ok" });
  });

  it("금액이 안 맞으면 남은 계산서만큼만 「금액 다름」", () => {
    expect(states(raw([inv("i1", "2026-05-01", 100)], [tx("a", "2026-05-02", 70), tx("b", "2026-05-20", 50), tx("c", "2026-06-20", 45)]))).toEqual({ a: "diff", b: "diff", c: "none" });
  });

  it("넉 달 넘게 떨어진 같은 금액은 짝으로 보지 않는다", () => {
    expect(states(raw([inv("i1", "2026-01-01", 100)], [tx("a", "2026-09-01", 100)]))).toEqual({ a: "diff" });
  });

  it("취소한 계산서는 원본과 함께 뺀다", () => {
    expect(liveInvoices([inv("i1", "2026-11-01", 100), inv("i2", "2026-11-02", -100), inv("i3", "2026-11-03", 100)]).map((i) => i.id)).toEqual(["i3"]);
    expect(states(raw([inv("i1", "2026-11-01", 100), inv("i2", "2026-11-02", -100)], [tx("a", "2026-11-05", 100)]))).toEqual({ a: "none" });
  });

  it("세금·카드·대출·직원·우리 통장끼리는 계산서가 필요 없다", () => {
    const no = { how: "none" as const };
    expect(skipReason(tx("a", "2026-01-01", 1, { ...no, name: "050157", desc: "E-국세" }))).toBe("세금·4대보험");
    expect(skipReason(tx("a", "2026-01-01", 1, { ...no, name: "2604사회보험", desc: "보험료" }))).toBe("세금·4대보험");
    expect(skipReason(tx("a", "2026-01-01", 1, { ...no, name: "대출 1234567", desc: "대출금이자" }))).toBe("대출·이자");
    expect(skipReason(tx("a", "2026-01-01", 1, { ...no, side: "in", name: "현123456789" }))).toBe("카드");
    expect(skipReason(tx("a", "2026-01-01", 1, { ...no, name: "직원가", staff: true }))).toBe("직원");
    expect(skipReason(tx("a", "2026-01-01", 1, { ...no, side: "in", name: "직원가", staff: true }))).toBeNull();
    expect(skipReason(tx("a", "2026-01-01", 1, { own: true }))).toBe("우리 통장끼리");
    expect(skipReason(tx("a", "2026-01-01", 1, { name: "가나보험대리점" }))).toBeNull(); // 계산서를 끊은 상대
  });

  it("거래처별로 기간 안의 통장 합계와 계산서 합계를 견준다", () => {
    const r = matchCash({
      parties: [{ key: "v:1", side: "out", name: "업체가", customer_id: null, vendor_id: "1", invoices: [inv("i1", "2026-04-30", 100)] }, { key: "v:2", side: "out", name: "업체나", customer_id: null, vendor_id: "2", invoices: [inv("i2", "2026-05-01", 50)] }],
      txs: [tx("a", "2026-05-02", 100), tx("b", "2026-05-03", 30, { key: "v:2", name: "업체나" }), tx("c", "2026-05-04", 7, { key: "n:모름", how: "none", name: "모름" }), tx("d", "2026-05-05", 9, { how: "none", name: "NH기업카드", key: "n:카드" })],
    });
    const lines = cashParties(r, "out", "2026-05-01", "2026-05-31");
    expect(lines.map((l) => [l.name, l.cash, l.invoiced, l.state])).toEqual([["업체가", 100, 0, "match"], ["업체나", 30, 50, "over"], ["모름", 7, 0, "none"]]);
    expect(sumStates(r.txs)).toMatchObject({ ok: { n: 1, total: 100 }, diff: { n: 1 }, none: { n: 1, total: 7 }, skip: { n: 1 } });
  });

  it("앞뒤 기간과 우리 사업장", () => {
    expect(cashWindow(2026)).toEqual(["2025-11-01", "2026-12-31"]);
    const own = ownNumbers([{ business_number: "111-11-11111" }, { business_number: null }]);
    expect(isOwnInvoice({ counterparty_id_type: "biz_no", counterparty_biz_no: "1111111111" }, own)).toBe(true);
    expect(isOwnInvoice({ counterparty_id_type: "resident_masked", counterparty_biz_no: "1111111111" }, own)).toBe(false);
  });
});

describe("매출 계산서 고객 추천", () => {
  const cand = (m: Partial<HintCand>): HintCand => ({ id: "c1", name: "고객가", address: null, via: ["name"], active: 0, same: 0, deposits: 0, deposit_on: null, sale_on: null, pay_on: null, ...m });
  it("까닭을 말로", () => {
    expect(candReason(cand({ active: 2 }))).toBe("이름이 같아요 · 그 무렵 거래가 있어요");
    expect(candReason(cand({ via: ["deposit"], deposit_on: "2026-08-17", pay_on: "2026-08-18" }))).toBe("8/17 이 이름으로 온 입금이 이 고객 원장에 있어요 · 8/18 같은 금액 입금");
    expect(candReason(cand({ via: ["amount"], sale_on: "2026-08-07" }))).toBe("8/7 같은 금액 매출");
  });
  it("고른 고객을 그 상대의 계산서 모두에", () => {
    const h = (name: string, pick: string | null, ids: string[]): CustomerHint => ({ name, no: null, ceo: null, n: ids.length, total: 0, pick, level: "sure", cands: [], invoices: ids.map((id) => ({ id, on: "2026-01-01", total: 1, modified: false })) });
    expect(pickRows([h("가", "c1", ["i1", "i2"]), h("나", null, ["i3"])], (x) => x.pick)).toEqual([{ invoice: "i1", customer: "c1" }, { invoice: "i2", customer: "c1" }]);
  });
});
