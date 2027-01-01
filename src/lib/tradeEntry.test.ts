import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { sheetTotals } from "./entrySheet";
import { glAccountMap } from "./glAccounts";
import type { ManualVoucher, TradeRow } from "./ledgerBooks";
import { isBlankTrade, newTrade, tradeAccounts, tradeLines, tradeOf, tradeOverlaps, tradePayload, tradeProblems, tradeRows, tradeSnap, tradeTotal, vatLineGap, withQtyPrice, withSupply, withType, type TradeForm } from "./tradeEntry";

const chart = buildChart(glAccountMap([]), []);
const ctx = { chart, today: "2027-03-10", startOn: "2026-12-01", closedThrough: "2027-01-31" };
const acc = tradeAccounts(chart);
const F = (over: Partial<TradeForm> = {}): TradeForm => newTrade(5, { partner: "부품상사바", type: "51", supply: 1000000, vat: 100000, pay: "credit", ...over });
const lines = (f: TradeForm) => tradeRows(f, acc).map((r) => [r.g, r.code, r.amount]);

describe("칸을 고칠 때", () => {
  it("유형을 고르면 부가세가 따라오고 카드 유형은 분개가 카드로", () => {
    expect(withType(newTrade(1, { supply: 200000 }), "51")).toMatchObject({ type: "51", vat: 20000, pay: "credit" });
    expect(withType(F(), "53").vat).toBe(0);
    expect(withType(newTrade(1), "57").pay).toBe("card");
    expect(withType(F({ pay: "cash" }), "57").pay).toBe("cash"); // 사람이 바꾼 분개유형은 그대로
    expect(withType(F({ type: "54", nd: "4" }), "51").nd).toBeNull();
    expect(withType(F(), "9").type).toBe("9");
  });
  it("공급가액 → 부가세. 건별은 부가세가 든 금액을 나눈다", () => {
    expect(withSupply(F(), 500000)).toMatchObject({ supply: 500000, vat: 50000 });
    expect(withSupply(F({ type: "14" }), 110000)).toMatchObject({ supply: 100000, vat: 10000 });
    expect(withSupply(F({ type: "12" }), 500000).vat).toBe(0);
  });
  it("수량 × 단가 → 공급가액 (둘 다 있을 때만)", () => {
    expect(withQtyPrice(F({ supply: 0, vat: 0 }), { qty: 10 }).supply).toBe(0);
    expect(withQtyPrice(F({ qty: 10, supply: 0, vat: 0 }), { price: 100000 })).toMatchObject({ supply: 1000000, vat: 100000 });
    expect(withQtyPrice(F({ qty: 1.5 }), { price: 333 }).supply).toBe(500);
  });
  it("빈 줄", () => { expect(isBlankTrade(newTrade(3))).toBe(true); expect(isBlankTrade(F())).toBe(false); });
});

describe("분개 만들기", () => {
  it("매입: 기본계정 · 부가세대급금 / 외상매입금·현금·미지급금", () => {
    expect(lines(F())).toEqual([[3, "146", 1000000], [3, "135", 100000], [4, "251", 1100000]]);
    expect(lines(F({ pay: "cash" }))[2]).toEqual([4, "101", 1100000]);
    expect(lines(F({ pay: "card" }))[2]).toEqual([4, "253", 1100000]);
  });
  it("매출: 매출 · 부가세예수금 / 외상매출금·현금·미수금", () => {
    expect(lines(F({ type: "11" }))).toEqual([[4, "401", 1000000], [4, "255", 100000], [3, "108", 1100000]]);
    expect(lines(F({ type: "11", pay: "cash" }))[2]).toEqual([3, "101", 1100000]);
    expect(lines(F({ type: "17", pay: "card" }))[2]).toEqual([3, "120", 1100000]);
  });
  it("영세·면세는 부가세 줄이 없다", () => { expect(lines(F({ type: "12", vat: 0 }))).toEqual([[4, "401", 1000000], [3, "108", 1000000]]); });
  it("혼합은 상대 계정을 비워 둔다", () => { expect(lines(F({ pay: "mix" }))[2]).toEqual([4, "", 1100000]); });
  it("54 불공은 부가세를 원가에 넣고 부가세대급금 줄을 만들지 않는다", () => { expect(lines(F({ type: "54", nd: "4" }))).toEqual([[3, "146", 1100000], [4, "251", 1100000]]); });
  it("반품(음수)은 차변과 대변을 바꿔 적는다", () => { expect(lines(F({ supply: -1000000, vat: -100000 }))).toEqual([[4, "146", 1000000], [4, "135", 100000], [3, "251", 1100000]]); });
  it("언제나 차·대가 맞고, 부가세 계정 금액이 부가세 칸과 같다", () => {
    for (const f of [F(), F({ type: "11" }), F({ type: "54", nd: "1" }), F({ supply: -500, vat: -50 }), F({ type: "14", pay: "cash" }), F({ type: "11", supply: -300000, vat: -30000, pay: "card" })]) {
      const rows = tradeRows(f, acc);
      expect(sheetTotals(rows).diff, f.type).toBe(0);
      expect(vatLineGap({ ...f, rows }, acc), f.type).toBe(0);
    }
  });
  it("사람이 바꾼 기본계정은 다시 만들어도 남고, 적요는 품명과 수량×단가", () => {
    const rows = tradeRows(F({ item: "베어링", qty: 10, price: 100000 }), acc, [{ id: "x", g: 3, code: "830", partner: "", memo: "", amount: 1 }]);
    expect(rows[0]).toMatchObject({ code: "830", partner: "부품상사바", memo: "베어링 10×100,000" });
  });
  it("지난번에 쓴 기본계정을 쓴다 (표에 없는 번호는 버린다)", () => {
    expect(tradeAccounts(chart, { buy: "830", sale: "없는번호" })).toMatchObject({ buy: "830", sale: "401" });
  });
  it("유형이나 공급가액이 없으면 분개를 만들지 않는다", () => { expect(tradeRows(F({ type: "" }), acc)).toEqual([]); expect(tradeRows(F({ supply: 0 }), acc)).toEqual([]); });
});

describe("문제와 저장", () => {
  const ok = (over: Partial<TradeForm> = {}) => { const f = F(over); return { ...f, rows: tradeRows(f, acc) }; };
  it("다 적은 것은 문제가 없다", () => { expect(tradeProblems(ok(), "2027-03", "co1", ctx, acc, true)).toEqual([]); });
  it("쓰는 중은 날짜와 부가세 칸만 본다", () => {
    expect(tradeProblems(F({ partner: "" }), "2027-03", "co1", ctx, acc, false)).toEqual([]);
    expect(tradeProblems(F({ day: 0 }), "2027-03", "co1", ctx, acc, false)[0]).toMatchObject({ col: "day" });
    expect(tradeProblems(F({ type: "" }), "2027-03", "co1", ctx, acc, false)[0]).toMatchObject({ col: "type" });
    expect(tradeProblems(F(), "2027-01", "co1", ctx, acc, false)[0].text).toContain("마감");
  });
  it("올릴 때: 거래처, 분개, 차·대, 부가세 계정 금액", () => {
    expect(tradeProblems(ok({ partner: "" }), "2027-03", "co1", ctx, acc, true)[0]).toMatchObject({ col: "partner" });
    expect(tradeProblems(F(), "2027-03", "co1", ctx, acc, true)[0]).toMatchObject({ col: "pay" });
    const mix = ok({ pay: "mix" }); expect(tradeProblems(mix, "2027-03", "co1", ctx, acc, true)[0]).toMatchObject({ line: 2 });
    const off = ok(); off.rows[1] = { ...off.rows[1], amount: 90000 }; off.rows[0] = { ...off.rows[0], amount: 1010000 };
    expect(tradeProblems(off, "2027-03", "co1", ctx, acc, true).map((p) => p.text)).toEqual(["분개의 부가세 계정 금액이 위의 부가세와 달라요"]);
    const nd = ok({ type: "54", nd: "4" }); nd.rows = tradeRows(F(), acc); // 불공인데 부가세대급금 줄이 있다
    expect(tradeProblems(nd, "2027-03", "co1", ctx, acc, true).some((p) => p.text.includes("원가"))).toBe(true);
  });
  it("사업자등록번호는 10자리만. 13자리(주민등록번호)는 거절", () => {
    expect(tradeProblems(ok({ bizno: "123-81-00055" }), "2027-03", "co1", ctx, acc, true)).toEqual([]);
    expect(tradeProblems(ok({ bizno: "1234567890123" }), "2027-03", "co1", ctx, acc, true)[0].text).toContain("주민등록번호");
    expect(tradeProblems(ok({ bizno: "12345" }), "2027-03", "co1", ctx, acc, true)[0].text).toContain("10자리");
  });
  it("보낼 모양: 부가세 칸과 거래처가 실린다", () => {
    const p = tradePayload(ok({ item: "베어링", e: true, bizno: "123-81-00055" }), "2027-03", "co1", "submit", "k1");
    expect(p).toMatchObject({ client_key: "k1", d: "2027-03-05", company_id: "co1", partner: "부품상사바", submit: true, memo: "베어링" });
    expect(p.vat).toEqual({ type: "51", item: "베어링", qty: null, price: null, supply: 1000000, vat: 100000, total: 1100000, pay: "credit", bizno: "1238100055", e: true, no_deduct: null });
    expect(p.lines.map((l) => [l.k, l.s, l.a])).toEqual([["acc:146", "D", 1000000], ["acc:135", "D", 100000], ["acc:251", "C", 1100000]]);
    expect(tradePayload(ok({ type: "54", nd: "4" }), "2027-03", "co1", "draft").vat!.no_deduct).toBe("4");
    expect(tradePayload(ok({ type: "51", nd: "4" }), "2027-03", "co1", "draft").vat!.no_deduct).toBeNull();
  });
  it("저장된 전표를 다시 열면 같은 모양이다", () => {
    const f = ok({ item: "베어링" }), p = tradePayload(f, "2027-03", "co1", "draft");
    const m = { id: "v1", rev: 1, no: 3, d: p.d, company_id: "co1", branch: null, memo: p.memo, lines: p.lines, total: 1100000, status: "draft", reason: null, created_by: null, created_by_name: null, created_at: "", updated_at: "", decided_by_name: null, decided_at: null, closed: false, mine: true, partner: p.partner, pc: null, vat: p.vat } as ManualVoucher;
    const back = tradeOf(m, chart, { write: true, approve: false });
    expect(back).toMatchObject({ id: "v1", day: 5, partner: "부품상사바", type: "51", supply: 1000000, vat: 100000, pay: "credit", lock: null, custom: true });
    expect(tradeSnap(back)).toBe(tradeSnap({ ...f, rows: f.rows.map((r) => ({ ...r })) }));
    expect(tradeOf({ ...m, status: "approved" }, chart, { write: true, approve: false }).lock).toContain("승인");
    expect(tradeTotal(back)).toBe(1100000);
  });
});

describe("위 표의 줄과 겹침", () => {
  const T = (over: Partial<TradeRow> = {}): TradeRow => ({ id: "g1", d: "2027-03-03", kind: "auto", source: "매입", side: "buy", code: "51", partner: "부품상사 바(주)", bizno: null, memo: "부품", item: null, qty: null, price: null, supply: 1000000, vat: 100000, total: 1100000, company_id: "co1", branch: null,
    origin_type: "purchase", origin_id: "p1", pay: null, e: null, no_deduct: null, proof: { invoice: true, card: false, cash_receipt: false, deduct: true, proof_type: null }, ...over });
  const M = (over: Partial<ManualVoucher> = {}) => ({ id: "m1", rev: 1, no: 1, d: "2027-03-04", company_id: "co1", branch: null, memo: null, lines: [], total: 0, status: "waiting", reason: null, created_by: null, created_by_name: null, created_at: "", updated_at: "", decided_by_name: null, decided_at: null, closed: false, mine: true, partner: "고객가",
    vat: { type: "11", supply: 100, vat: 10, total: 110, pay: "cash" }, ...over }) as ManualVoucher;
  it("장부에 든 거래와 아직 승인 안 된 손 전표를 한 표로, 날짜 순", () => {
    const out = tradeLines([T(), T({ id: "g2", kind: "manual", origin_type: "gl_manual", origin_id: "m9", d: "2027-03-01", source: "직접 입력" })], [M(), M({ id: "m9" }), M({ id: "m2", vat: null })]);
    expect(out.map((l) => [l.key, l.kind, l.status])).toEqual([["m9", "manual", "approved"], ["v:g1", "auto", null], ["m1", "manual", "waiting"]]);
    expect(out[1]).toMatchObject({ code: "51", sure: true, item: "부품", voucher: "g1" });
    expect(out[2]).toMatchObject({ side: "sale", code: "11", voucher: null, manual: "m1" });
  });
  it("같은 거래처(띄어쓰기·(주) 무시), 같은 합계, 7일 안이면 겹침", () => {
    const list = tradeLines([T(), T({ id: "g3", d: "2027-03-20" }), T({ id: "g4", total: 999 }), T({ id: "g5", partner: "다른 곳" }), T({ id: "g6", d: "2027-03-12", total: -1100000, supply: -1000000, vat: -100000 })], []);
    expect(tradeOverlaps(F(), "2027-03", list).map((l) => l.key)).toEqual(["v:g1", "v:g6"]);
    expect(tradeOverlaps(F({ day: 14 }), "2027-03", list).map((l) => l.key)).toEqual(["v:g6", "v:g3"]);
    expect(tradeOverlaps(F({ partner: "" }), "2027-03", list)).toEqual([]);
    expect(tradeOverlaps(F({ supply: 0, vat: 0 }), "2027-03", list)).toEqual([]);
  });
  it("자기 자신은 겹침이 아니다", () => {
    const list = tradeLines([], [M({ id: "m1", d: "2027-03-05", partner: "부품상사바", vat: { type: "51", supply: 1000000, vat: 100000, total: 1100000, pay: "credit" } })]);
    expect(tradeOverlaps(F({ id: "m1", key: "m1" }), "2027-03", list)).toEqual([]);
    expect(tradeOverlaps(F(), "2027-03", list)).toHaveLength(1);
  });
});
