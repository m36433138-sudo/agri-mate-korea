import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { glAccountMap } from "./glAccounts";
import type { Balances, BalanceRow } from "./ledgerBooks";
import { buildIs, bucketsOf, buildIsBuckets, isMonthRows, ratioOf, ratioText, submitBs, buildBs, submitTrial, yoyRows, monthYearAgo } from "./statements";
import { closingProblems, closingRows, closingVouchers, depFromAssets, emptyClosing, entryByCode, isClosingMemo, stockGap, vatClosing } from "./closing";

const chart = buildChart(glAccountMap([]), []);
const row = (k: string, dr: number, cr: number, open = 0, t?: string): BalanceRow => ({ k, open, dr, cr, t });
const bal = (rows: BalanceRow[], o: Partial<Balances> = {}): Balances => ({ from: "2027-01-01", to: "2027-12-31", start_on: "2026-12-01", openings: [{ company_id: "c1", name: "법인가(주)", as_of: "2026-11-30" }], hidden: 0, no_company: 0, rows, ...o });
const balOf = (m: Record<string, number>) => (c: string) => m[c] ?? 0;
const sides = (ls: { s: string; a: number }[]) => [ls.filter((l) => l.s === "D").reduce((n, l) => n + l.a, 0), ls.filter((l) => l.s === "C").reduce((n, l) => n + l.a, 0)];
const ctx = { company: "c1", to: "2027-12-31" };

describe("결산 전표", () => {
  it("아무것도 안 적으면 전표가 없다 (비율로 지어내지 않는다)", () => {
    expect(closingVouchers(emptyClosing(), balOf({ "108": 5_000_000, "255": -300, "135": 100 }), chart)).toEqual([]);
  });
  it("적은 금액만 분개가 되고 모든 전표는 차변 = 대변", () => {
    const x = { ...emptyClosing(), dep: 120_000, depAcc: "209", bad: { "108": 50_000 }, retire: 700_000, accrued: [{ code: "814", amount: 30_000, memo: "12월 전화" }], prepaid: [{ code: "821", amount: 90_000, memo: "" }], vat: true, tax: 400_000, taxPaid: true };
    const vs = closingVouchers(x, balOf({ "255": -1_000, "135": 400, "136": 150_000 }), chart);
    expect(vs.map((v) => v.key)).toEqual(["dep", "bad:108", "retire", "accrued", "prepaid", "vat", "tax"]);
    for (const v of vs) { const [d, c] = sides(v.lines); expect(d).toBe(c); expect(v.total).toBe(d); expect(isClosingMemo(v.memo)).toBe(true); }
    expect(vs[1].lines).toEqual([{ k: "acc:835", s: "D", a: 50_000 }, { k: "acc:109", s: "C", a: 50_000 }]);
    expect(vs[3].lines[0]).toEqual({ k: "acc:814", s: "D", a: 30_000, m: "12월 전화" });
    expect(vs[6].lines).toEqual([{ k: "acc:998", s: "D", a: 550_000 }, { k: "acc:136", s: "C", a: 150_000 }, { k: "acc:261", s: "C", a: 400_000 }]);
  });
  it("부가세 정리: 낼 돈은 미지급세금, 돌려받을 돈은 미수금, 잔액이 반대쪽이면 만들지 않는다", () => {
    expect(vatClosing(balOf({ "255": -1_000, "135": 400 })).lines).toEqual([{ k: "acc:255", s: "D", a: 1_000 }, { k: "acc:135", s: "C", a: 400 }, { k: "acc:261", s: "C", a: 600, m: "부가세 낼 돈" }]);
    const back = vatClosing(balOf({ "255": -100, "135": 400 }));
    expect(back.due).toBe(-300); expect(sides(back.lines)).toEqual([400, 400]); expect(back.lines[1].k).toBe("acc:120");
    expect(vatClosing(balOf({ "255": 50, "135": 400 }))).toMatchObject({ odd: true, lines: [] });
    expect(vatClosing(balOf({})).lines).toEqual([]);
  });
  it("만들기 전에 막는 것", () => {
    const keys = (x: Partial<ReturnType<typeof emptyClosing>>, b = {}, c = ctx) => closingProblems({ ...emptyClosing(), ...x }, balOf(b), chart, c).map((p) => p.key);
    expect(keys({})).toEqual([]);
    expect(keys({}, {}, { company: "", to: "2027-12-31" })).toEqual(["company"]);
    // 지점을 고른 채로는 만들지 못한다: 잔액이 그 지점 것뿐인데 전표는 사업자 전체의 것이 된다
    expect(keys({ vat: true }, { "255": -100, "135": 40 }, { ...ctx, branch: "장흥" } as never)).toEqual(["branch"]);
    expect(keys({ vat: true }, { "255": -100, "135": 40 }, { ...ctx, branch: "" } as never)).toEqual([]);
    expect(keys({}, {}, { ...ctx, closedThrough: "2027-12-31" } as never)).toEqual(["closed"]);
    expect(keys({ dep: 1000 })).toEqual(["depAcc"]);
    expect(keys({ retire: -5 })).toEqual(["amount"]);
    expect(keys({ accrued: [{ code: "103", amount: 10, memo: "" }] })).toEqual(["accrual"]);
    expect(keys({ accrued: [{ code: "", amount: 10, memo: "" }] })).toEqual(["accrual"]);
    expect(keys({ vat: true })).toEqual(["vat"]);
    expect(keys({ vat: true }, { "255": 10 })).toEqual(["vat"]);
    expect(keys({ taxPaid: true })).toEqual(["tax"]);
  });
  it("기말 재고는 차이만 보이고 전표를 만들지 않는다", () => {
    expect(stockGap({ stock: null }, balOf({ "146": 900 }))).toBeNull();
    expect(stockGap({ stock: 850 }, balOf({ "146": 900 }))).toBe(-50);
    expect(closingVouchers({ ...emptyClosing(), stock: 850 }, balOf({ "146": 900 }), chart)).toEqual([]);
  });
  it("장부 자산의 감가상각을 기간만큼 불러온다: 방법을 안 정한 자산은 금액 없이 센다", () => {
    const a = { id: "a", name: "화물차", category: "차량" as const, method: "정액" as const, acquired_on: "2027-01-10", cost: 12_001_000, life_years: 5, rate: null, opening_accumulated: 0, opening_on: null, disposed_on: null, confirmed: true, company_id: "c1" };
    const r = depFromAssets([a, { ...a, id: "b", name: "지게차", method: "안 정함" }, { ...a, id: "c", name: "땅", method: "안 함" }, { ...a, id: "d", company_id: "c2" }], "2027-01-01", "2027-03-31", "c1");
    expect(r.rows.map((x) => [x.id, x.amount, x.unset])).toEqual([["a", 600_048, false], ["b", 0, true]]);
    expect(r).toMatchObject({ total: 600_048, unset: 1 });
  });
});

describe("결산자료입력 표", () => {
  const b = bal([row("sales_goods", 0, 10_000), row("acc:451", 6_000, 0), row("exp:통신비", 500, 0), row("acc:818", 300, 0)]);
  it("결산 분개 금액이 묶음과 이익에 더해진다", () => {
    const is = buildIs(b, chart), x = { ...emptyClosing(), retire: 1_000, tax: 200 }, vs = closingVouchers(x, balOf({}), chart);
    const rows = closingRows(is, x, vs, balOf({ "146": 4_000 }), chart, { posted: 300 }), at = (id: string) => rows.find((r) => r.id === id)!;
    expect(entryByCode(vs, chart).get("806")).toBe(1_000);
    expect(at("sga")).toMatchObject({ book: 800, entry: 1_000, sum: 1_800 });
    expect(at("sga:806")).toMatchObject({ book: 0, entry: 1_000, sum: 1_000 });
    expect(at("operating")).toMatchObject({ book: 3_200, entry: -1_000, sum: 2_200 });
    expect(at("net")).toMatchObject({ book: 3_200, sum: 2_000 });
    expect(at("stock:book").book).toBe(4_000);
    expect(at("dep:book").book).toBe(300);
    expect(rows.filter((r) => r.field).map((r) => r.field)).toEqual(["stock", "retire", "dep", "bad:108", "bad:110", "accrued", "prepaid", "taxPaid", "tax", "vat"]);
  });
  it("원가를 모르는 기간은 결산 뒤에도 이익이 모름", () => {
    const is = buildIs(b, chart, { costUnknown: true }), rows = closingRows(is, { ...emptyClosing(), retire: 1_000 }, closingVouchers({ ...emptyClosing(), retire: 1_000 }, balOf({}), chart), balOf({}), chart);
    expect(rows.find((r) => r.id === "net")).toMatchObject({ book: null, sum: null, word: "모름" });
    expect(rows.find((r) => r.id === "cogs")).toMatchObject({ book: null, sum: null, word: "모름" });
    expect(rows.find((r) => r.id === "sga")!.sum).toBe(1_800);
  });
});

describe("제출용 · 구성비 · 기간별", () => {
  it("제출용은 현금·예금, 매출채권, 매입채무를 한 줄로 묶고 합계는 그대로", () => {
    const bs = buildBs(bal([row("acc:101", 100, 0), row("acc:103", 900, 0), row("acc:108", 500, 0), row("acc:110", 200, 0), row("acc:109", 0, 30), row("acc:251", 0, 400), row("acc:252", 0, 100), row("acc:331", 0, 1_170)]), chart), sub = submitBs(bs);
    const names = sub.assets[0].groups[0].lines.map((l) => [l.name, l.amount]);
    expect(names).toEqual([["현금및현금성자산", 1_000], ["매출채권", 700], ["대손충당금 (매출채권)", -30]]);
    expect(sub.liabilities[0].groups[0].lines.map((l) => [l.name, l.amount])).toEqual([["매입채무", 500]]);
    expect(sub.totals).toEqual(bs.totals); expect(sub.check).toEqual(bs.check);
    expect(bs.assets[0].groups[0].lines.length).toBe(5);
  });
  it("시산표 제출용도 네 칸을 그대로 더한다", () => {
    const l = (code: string, drBal: number) => ({ kind: "account", id: code, name: code, code, keys: [code], drBal, drSum: drBal, crSum: 0, crBal: 0 });
    expect(submitTrial([l("101", 1), { ...l("", 0), kind: "group", id: "g" }, l("103", 2), l("146", 5)]).map((x) => [x.name, x.drBal])).toEqual([["현금및현금성자산", 3], ["", 0], ["146", 5]]);
  });
  it("구성비는 밑이 없으면 비운다", () => {
    expect(ratioOf(250, 1000)).toBe(25); expect(ratioText(ratioOf(1, 3))).toBe("33.33%"); expect(ratioOf(5, 0)).toBeNull(); expect(ratioOf(null, 10)).toBeNull(); expect(ratioText(null)).toBe("");
  });
  it("달을 분기·반기로 묶고, 전년 대비는 같은 자리에 전기를 붙인다", () => {
    const months = ["2027-01", "2027-02", "2027-03", "2027-04", "2027-07"];
    expect(bucketsOf(months, "quarter").map((x) => [x.label, x.months.length])).toEqual([["1분기", 3], ["2분기", 1], ["3분기", 1]]);
    expect(bucketsOf(months, "half").map((x) => x.label)).toEqual(["상반기", "하반기"]);
    expect(monthYearAgo("2027-03")).toBe("2026-03");
    const cur = bal([row("sales_goods", 0, 100, 0, "2027-01"), row("sales_goods", 0, 50, 0, "2027-04"), row("exp:통신비", 10, 0, 0, "2027-02")]);
    const was = bal([row("sales_goods", 0, 70, 0, "2026-02"), row("acc:821", 5, 0, 0, "2026-04")], { from: "2026-01-01", to: "2026-12-31", start_on: "2025-01-01" });
    const q = bucketsOf(["2027-01", "2027-02", "2027-03", "2027-04"], "quarter"), wq = q.map((x) => ({ ...x, id: `w${x.id}`, months: x.months.map(monthYearAgo) }));
    const total = buildIs({ ...cur, rows: cur.rows }, chart, { moveOnly: true }), wTotal = buildIs(was, chart, { moveOnly: true });
    const rows = yoyRows(isMonthRows(total, buildIsBuckets(cur, chart, q)), isMonthRows(wTotal, buildIsBuckets(was, chart, wq)));
    const at = (id: string) => rows.find((r) => r.id === id)!;
    expect(at("sales")).toMatchObject({ m: [100, 50], w: [70, 0], value: 150, wasSum: 70 });
    expect(at("sga:814")).toMatchObject({ m: [10, 0], w: [0, 0], wasSum: 0 });
    expect(at("sga:821")).toMatchObject({ m: [0, 0], w: [0, 5], value: 0, wasSum: 5 });
    expect(rows.findIndex((r) => r.id === "sga:821")).toBeGreaterThan(rows.findIndex((r) => r.id === "sga:814"));
    expect(yoyRows(isMonthRows(total, buildIsBuckets(cur, chart, q)), null).every((r) => r.wasSum === null && r.w.every((v) => v === null))).toBe(true);
  });
});

import { biznoText, partnerProblem, poAccounts, poPayload, poProblems } from "./closing";
describe("거래처 코드 · 거래처별 초기이월", () => {
  it("코드는 묶음의 번호대 안, 주민등록번호는 거절", () => {
    const ok = { isNew: false, nameFixed: false };
    expect(partnerProblem({ code: "101", name: "법인가(주)", bizno: "123-45-67890" }, "general", ok)).toBeNull();
    expect(partnerProblem({ code: "98000", name: "가", bizno: "" }, "general", ok)).toContain("101부터 97999");
    expect(partnerProblem({ code: "99600", name: "가", bizno: "" }, "card", ok)).toBeNull();
    expect(partnerProblem({ code: "", name: "가", bizno: "" }, "general", { isNew: true, nameFixed: false })).toBeNull();
    expect(partnerProblem({ code: "", name: "가", bizno: "" }, "general", ok)).toContain("코드를");
    expect(partnerProblem({ code: "102", name: "가", bizno: "9001011234567" }, "general", ok)).toContain("주민등록번호");
    expect(partnerProblem({ code: "102", name: "", bizno: "" }, "general", { isNew: false, nameFixed: true })).toBeNull();
    expect(biznoText("1234567890")).toBe("123-45-67890");
  });
  it("계정 금액과 거래처 합의 차액을 보이고, 금액은 기초 잔액과 같은 쪽으로 저장한다", () => {
    const lines = [{ k: "acc:108", dr: 1_000, cr: 0 }, { k: "acc:251", dr: 0, cr: 700 }, { k: "acc:103", p: "은행가 ****1234", dr: 50, cr: 0 }, { k: "acc:401", dr: 0, cr: 9 }];
    const rows = [{ code: "108", partner: "고객가", amount: 600 }, { code: "251", partner: "업체가", amount: 700 }, { code: "108", partner: "", amount: 0 }];
    const acc = poAccounts(lines, rows, chart);
    expect(acc.map((a) => [a.code, a.opening, a.sum, a.gap, a.locked])).toEqual([["103", 50, 0, 0, true], ["108", 1_000, 600, 400, false], ["251", -700, -700, 0, false]]);
    expect(poPayload(rows, acc)).toEqual([{ k: "acc:108", partner: "고객가", dr: 600, cr: 0 }, { k: "acc:251", partner: "업체가", dr: 0, cr: 700 }]);
    expect(poProblems(rows, acc)).toEqual([]);
    const bad = [{ code: "108", partner: "고객가", amount: 1_200 }, { code: "108", partner: "고객가", amount: 1 }, { code: "251", partner: "", amount: 5 }];
    expect(poProblems(bad, poAccounts(lines, bad, chart)).length).toBe(3);
  });
});
