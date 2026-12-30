import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { glAccountMap } from "./glAccounts";
import type { Balances, BalanceRow } from "./ledgerBooks";
import {
  accountProblem, addDays, bsRows, buildBs, buildIs, buildIsMonths, cellOf, hasData, isRows, lineName, openingByClass, openingPayload, openingProblems, openingTotals, openPlUse, plOpenMode, prevYearEnd, sumByCode, yearAgo,
} from "./statements";

const chart = buildChart(glAccountMap([]), [{ code: "480", name: "묶음 없는 계정", grp: null, is_active: true }]);
const row = (k: string, dr: number, cr: number, open = 0, t?: string): BalanceRow => ({ k, open, dr, cr, t });
const bal = (rows: BalanceRow[], o: Partial<Balances> = {}): Balances => ({ from: "2027-01-01", to: "2027-03-31", start_on: "2026-12-01", openings: [{ company_id: "c1", name: "법인가(주)", as_of: "2026-11-30" }], hidden: 0, no_company: 0, rows, ...o });
const line = (bs: ReturnType<typeof buildBs>, code: string) => [...bs.assets, ...bs.liabilities, bs.equity].flatMap((p) => p.groups).flatMap((g) => g.lines).find((l) => l.code === code);

describe("계정별로 모으기", () => {
  it("전산 열쇠와 손으로 친 열쇠를 같은 번호로 모으고, 묶음을 모르는 것은 따로 둔다", () => {
    const { by, loose } = sumByCode([row("bank", 100, 0), row("acc:103", 50, 20), row("receipt_other", 0, 10), row("acc:480", 5, 0), row("없는열쇠", 7, 0)], chart);
    expect(by.get("103")).toMatchObject({ dr: 150, cr: 30, keys: ["bank", "acc:103", "receipt_other"] });
    expect(loose).toEqual([{ key: "acc:480", code: "480", amount: 5 }, { key: "없는열쇠", code: "", amount: 7 }]);
  });
  it("차감 계정은 앞 번호의 계정 이름을 붙인다", () => {
    expect(lineName(chart.byCode.get("209")!, chart)).toBe("감가상각누계액 (차량운반구)");
    expect(lineName(chart.byCode.get("109")!, chart)).toBe("대손충당금 (외상매출금)");
    expect(lineName(chart.byCode.get("101")!, chart)).toBe("현금");
  });
});

describe("재무상태표", () => {
  // 기초(2026-11-30): 예금 1,000 / 차량 500, 누계 −100 / 차입 400 / 자본금 1,000. 12월 손익 +50 은 지난 해 것
  const open = [row("acc:103", 0, 0, 1050), row("acc:208", 0, 0, 500), row("acc:209", 0, 0, -100), row("acc:260", 0, 0, -400), row("acc:331", 0, 0, -1000), row("sales_goods", 0, 0, -80), row("exp:통신비", 0, 0, 30)];
  const move = [row("bank", 300, 120), row("sales_goods", 0, 300), row("exp:통신비", 20, 0), row("acc:260", 100, 0)];
  const cur = bal([...open, ...move]);
  it("자산 = 부채 + 자본, 당기순이익은 자본에 따로, 지난 해 손익은 이월로, 누계액은 빼기로", () => {
    const bs = buildBs(cur, chart);
    expect(bs.totals).toMatchObject({ assets: 1630, liabilities: 300, equity: 1330 });
    expect(bs.check).toEqual({ assets: 1630, liabilities: 300, equity: 1330, diff: 0, ok: true });
    expect([bs.carry, bs.net]).toEqual([50, 280]);
    expect(line(bs, "209")).toMatchObject({ amount: -100, contra: true, name: "감가상각누계액 (차량운반구)" });
    expect(bs.equity.groups.find((g) => g.group === "이익잉여금")!.lines.map((l) => [l.kind, l.amount])).toEqual([["carry", 50], ["net", 280]]);
    expect(bs.final).toBe(true);
    expect(bs.misses.map((m) => m.key)).toEqual(["carry"]);
    expect(line(bs, "103")!.keys).toContain("bank");
  });
  it("기초 날짜가 올해 안이면 기초에 든 손익은 당기순이익에 든다", () => {
    const b = bal([...open, ...move], { from: "2026-01-01", to: "2026-12-31" });
    expect(plOpenMode(b, b.from)).toBe("year");
    const bs = buildBs(b, chart);
    expect([bs.carry, bs.net, bs.check.ok]).toEqual([0, 330, true]);
    expect(bs.misses.map((m) => m.key)).toContain("open_pl");
    expect(plOpenMode(bal([], { openings: [{ company_id: "a", name: "가", as_of: "2026-11-30" }, { company_id: "b", name: "나", as_of: "2027-01-31" }] }), "2027-01-01")).toBe("mixed");
  });
  it("기초 잔액이 없으면 무엇이 빠졌는지 말하고 확정으로 보이지 않는다", () => {
    const bs = buildBs(bal(move, { openings: [{ company_id: "c1", name: "법인가(주)", as_of: null }] }), chart);
    expect(bs.final).toBe(false);
    expect(bs.check.ok).toBe(true);
    expect(bs.misses[0]).toMatchObject({ key: "opening", tone: "warn", to: "/books?tab=opening" });
    expect(bs.misses[0].text).toContain("2026년 12월 1일부터");
    expect(bsRows(bs).filter((r) => r.kind === "total").every((r) => r.tag === "확정 아님")).toBe(true);
    const some = buildBs(bal(move, { openings: [{ company_id: "c1", name: "법인가(주)", as_of: "2026-11-30" }, { company_id: "c2", name: "개인가", as_of: "2027-06-30" }] }), chart);
    expect(some.misses[0]).toMatchObject({ key: "opening_later" });
    expect(some.misses[0].text).toContain("개인가(2027년 6월 30일)의 기초 잔액은 이 날짜보다 뒤");
    const two = buildBs(bal(move, { openings: [{ company_id: "c1", name: "법인가(주)", as_of: "2026-11-30" }, { company_id: "c2", name: "개인가", as_of: null }] }), chart);
    expect(two.misses[0].text).toContain("개인가의 기초 잔액이 아직 없어요");
    const br = buildBs(bal(move), chart, { branch: true });
    expect([br.final, br.misses[0].key]).toEqual([false, "branch"]);
  });
  it("원가를 모르면 당기순이익을 확정으로 적지 않고, 확인은 그대로 셈한다", () => {
    const bs = buildBs(cur, chart, { costUnknown: true }), rows = bsRows(bs);
    expect(bs.final).toBe(false);
    expect(rows.find((r) => r.id === "이익잉여금:net")).toMatchObject({ label: "당기순이익 (장부에 적힌 만큼)", tag: "원가 모름", value: 280 });
    expect(rows.at(-1)).toMatchObject({ kind: "check", value: 0, word: "맞아요" });
    expect(cellOf(rows.at(-1)!)).toBe("맞아요");
  });
  it("묶음을 모르는 계정이 있으면 차액이 남고 까닭을 말한다. 급여 전표가 가려졌으면 알린다", () => {
    const bs = buildBs(bal([...move, row("acc:480", 0, 40), row("bank", 40, 0)], { hidden: 2, no_company: 1 }), chart);
    expect(bs.check).toMatchObject({ diff: 40, ok: false });
    expect(bs.misses.map((m) => m.key)).toEqual(["hidden", "no_company", "loose", "check"]);
    expect(bsRows(bs).at(-1)).toMatchObject({ value: 40, word: undefined });
  });
  it("지난해 말과 나란히: 자료가 없으면 견줌 칸을 비우고 말한다", () => {
    const none = bal([], { from: "2025-01-01", to: "2025-12-31" });
    expect(hasData(none)).toBe(false);
    const bs = buildBs(cur, chart, { was: none });
    expect([bs.wasOn, bs.wasCheck, line(bs, "103")!.was]).toEqual([null, null, null]);
    expect(bs.misses.map((m) => m.key)).toContain("nowas");
    const was = bal(open, { from: "2026-01-01", to: "2026-12-31" }), two = buildBs(cur, chart, { was });
    expect(two.wasOn).toBe("2026-12-31");
    expect(line(two, "103")).toMatchObject({ amount: 1230, was: 1050 });
    expect(two.wasCheck).toMatchObject({ assets: 1450, liabilities: 400, equity: 1050, ok: true });
    expect(two.equity.groups.at(-1)!.lines.map((l) => [l.kind, l.amount, l.was])).toEqual([["carry", 50, 0], ["net", 280, 50]]);
  });
  it("자료가 없는 날짜는 빈 표와 까닭만", () => {
    const bs = buildBs(bal([], { from: "2026-01-01", to: "2026-06-30", openings: [{ company_id: "c1", name: "법인가(주)", as_of: null }] }), chart);
    expect([bs.empty, bs.final, bs.misses.map((m) => m.key)]).toEqual([true, false, ["nodata"]]);
    expect(bsRows(bs).filter((r) => r.kind === "group").map((r) => r.label)).toEqual(["유동자산", "당좌자산", "재고자산", "비유동자산", "투자자산", "유형자산", "무형자산", "기타비유동자산", "유동부채", "비유동부채", "자본금", "자본잉여금", "자본조정", "기타포괄손익누계액", "이익잉여금"]);
  });
});

describe("손익계산서", () => {
  const rows = [row("sales_goods", 0, 1000), row("sales_discount", 30, 0), row("cogs", 400, 0), row("pay:wage", 200, 0), row("exp:통신비", 50, 0), row("bank:interest_income", 0, 10), row("exp:이자", 20, 0), row("bank", 1000, 700), row("acc:998", 10, 0)];
  it("매출액 → 매출원가 → 매출총이익 → 판관비 → 영업이익 → 영업외 → 법인세 → 당기순이익", () => {
    const is = buildIs(bal(rows), chart);
    expect(is.order.map((x) => ("value" in x ? [x.label, x.value] : [x.label, x.total]))).toEqual([
      ["매출액", 970], ["매출원가", 400], ["매출총이익", 570], ["판매비와관리비", 250], ["영업이익", 320], ["영업외수익", 10], ["영업외비용", 20], ["법인세차감전순이익", 310], ["법인세등", 10], ["당기순이익", 300],
    ]);
    expect(is.blocks.sales.lines.map((l) => [l.code, l.amount, !!l.contra])).toEqual([["401", 1000, false], ["403", -30, true]]);
    expect(is.final).toBe(true);
    // 재무상태표의 당기순이익과 같다
    expect(buildBs(bal(rows), chart).net).toBe(300);
  });
  it("원가를 모르는 기간은 0원으로 치지 않고 이익을 모름으로", () => {
    const is = buildIs(bal(rows), chart, { costUnknown: true }), flat = isRows(is);
    expect([is.blocks.cogs.total, is.steps.gross.value, is.steps.operating.value, is.steps.net.value]).toEqual([null, null, null, null]);
    expect(is.blocks.sales.total).toBe(970);
    expect(flat.filter((r) => r.word === "모름").map((r) => r.label)).toEqual(["매출원가", "매출총이익", "영업이익", "법인세차감전순이익", "당기순이익"]);
    expect(cellOf(flat.find((r) => r.id === "net")!)).toBe("모름");
    expect([is.final, is.misses[0].key]).toEqual([false, "cost"]);
  });
  it("지난해 같은 기간과 견준다. 지난해 원가를 모르면 그 칸만 비운다", () => {
    const was = bal([row("sales_goods", 0, 500), row("cogs", 100, 0), row("exp:수선", 5, 0)], { from: "2026-01-01", to: "2026-03-31", openings: [{ company_id: "c1", name: "법인가(주)", as_of: "2025-12-31" }] });
    const is = buildIs(bal(rows), chart, { was });
    expect([is.blocks.sales.was, is.steps.gross.was, is.steps.net.was]).toEqual([500, 400, 395]);
    expect(is.blocks.sga.lines.find((l) => l.code === "820")).toMatchObject({ amount: 0, was: 5 });
    const un = buildIs(bal(rows), chart, { was, wasCostUnknown: true });
    expect([un.blocks.sales.was, un.blocks.cogs.was, un.steps.net.was, un.steps.net.value]).toEqual([500, null, null, 300]);
    const no = buildIs(bal(rows), chart, { was: bal([], { from: "2025-01-01", to: "2025-03-31", openings: [] }) });
    expect([no.steps.net.was, no.misses.some((m) => m.key === "nowas")]).toEqual([null, true]);
  });
  it("기초에 든 손익 누계는 1월 1일부터 볼 때만 넣고, 중간부터는 못 나눈다고 알린다", () => {
    const open = [row("sales_goods", 0, 100, -900), row("cogs", 0, 0, 300)];
    const year = bal(open, { from: "2026-01-01", to: "2026-12-31" }), dec = bal(open, { from: "2026-12-01", to: "2026-12-31" }), half = bal(open, { from: "2026-07-01", to: "2026-12-31" });
    expect([openPlUse(year), openPlUse(dec), openPlUse(half)]).toEqual(["with", "none", "split"]);
    expect([buildIs(year, chart).steps.gross.value, buildIs(dec, chart).steps.gross.value, buildIs(half, chart).steps.gross.value]).toEqual([700, 100, 100]);
    expect(buildIs(half, chart)).toMatchObject({ final: false, withOpen: false });
    expect(buildIs(half, chart).misses.map((m) => m.key)).toContain("open_split");
  });
  it("달마다 보기는 그 달 움직임만, 달마다 원가를 모르는지 따로 본다", () => {
    const m = buildIsMonths(bal([row("sales_goods", 0, 100, -900, "2027-01"), row("cogs", 40, 0, 0, "2027-01"), row("sales_goods", 0, 70, 0, "2027-02")]), chart, ["2027-01", "2027-02", "2027-03"], (ym) => ym === "2027-02");
    expect(m.map((x) => [x.ym, x.is.blocks.sales.total, x.is.steps.gross.value, x.is.empty])).toEqual([["2027-01", 100, 60, false], ["2027-02", 70, null, false], ["2027-03", 0, 0, true]]);
  });
  it("시작일 전 기간, 가려진 급여, 빠진 것을 알린다", () => {
    const is = buildIs(bal(rows, { from: "2026-01-01", to: "2026-12-31", openings: [{ company_id: "c1", name: "법인가(주)", as_of: null }], hidden: 1 }), chart, { partial: true });
    expect(is.misses.filter((m) => m.tone === "warn").map((m) => m.key)).toEqual(["before", "hidden", "partial"]);
    expect(isRows(is).find((r) => r.id === "net")).toMatchObject({ value: 300, tag: "확정 아님" });
  });
});

describe("기초 잔액", () => {
  const ok = [{ k: "acc:103", dr: 1000, cr: 0 }, { k: "acc:331", dr: 0, cr: 1000 }];
  it("차변 합 = 대변 합이어야 하고 차액을 말한다", () => {
    expect(openingTotals([...ok, { k: "", dr: 0, cr: 0 }])).toEqual({ dr: 1000, cr: 1000, diff: 0, n: 2 });
    expect(openingProblems(ok, chart, "2026-11-30", "2026-12-01")).toEqual([]);
    const p = openingProblems([...ok, { k: "acc:146", dr: 300, cr: 0 }], chart, "2026-11-30", "2026-12-01");
    expect(p.map((x) => [x.key, x.block])).toEqual([["diff", true]]);
    expect(p[0].text).toBe("차변 합계가 대변 합계보다 300원 많아요. 두 합계가 같아야 저장할 수 있어요.");
  });
  it("날짜, 없는 계정, 양쪽에 적은 줄, 두 번 적은 계정, 빈 금액을 막는다", () => {
    expect(openingProblems(ok, chart, null, "2026-12-01")[0]).toMatchObject({ key: "date", block: true });
    expect(openingProblems(ok, chart, "2026-11-29", "2026-12-01")[0].text).toContain("2026년 11월 30일");
    expect(openingProblems([], chart, "2026-11-30", "2026-12-01").map((x) => x.key)).toEqual(["empty"]);
    const p = openingProblems([{ k: "acc:777777", dr: 5, cr: 0 }, { k: "acc:103", dr: 5, cr: 5 }, { k: "acc:103", dr: 10, cr: 0 }, { k: "acc:331", dr: 0, cr: 15 }, { k: "acc:101", dr: 0, cr: 0 }, { k: "acc:108", p: "고객가", dr: 1.5, cr: 0 }, { k: "acc:108", p: "고객나", dr: 0, cr: -1 }], chart, "2026-11-30", "2026-12-01");
    expect(p.filter((x) => x.block).map((x) => [x.key, x.rows])).toEqual([["account", [0]], ["both", [1]], ["amount", [5, 6]], ["amount", [4]], ["dup", [2]], ["diff", undefined]]);
  });
  it("반대쪽 잔액과 손익 계정은 막지 않고 알린다", () => {
    const p = openingProblems([{ k: "acc:103", dr: 0, cr: 100 }, { k: "acc:209", dr: 0, cr: 50 }, { k: "acc:401", dr: 0, cr: 300 }, { k: "acc:331", dr: 450, cr: 0 }], chart, "2026-11-30", "2026-12-01");
    expect(p.map((x) => [x.key, x.block, x.rows])).toEqual([["side", false, [0, 3]], ["pl", false, [2]]]);
    expect(p[1].text).toContain("2026년 1월 1일부터 2026년 11월 30일까지의 누계");
    expect(openingProblems([{ k: "acc:401", dr: 0, cr: 1 }, { k: "acc:103", dr: 1, cr: 0 }], chart, "2026-12-31", "2026-12-01")[0].text).toContain("이월이익잉여금");
  });
  it("저장할 모양과 묶음별 합", () => {
    expect(openingPayload([{ k: "acc:331", dr: 0, cr: 1000 }, { k: "bank", dr: 1000, cr: 0, p: " " }, { k: "", dr: 0, cr: 0 }, { k: "acc:101", dr: 0, cr: 0 }], chart)).toEqual([{ k: "acc:103", p: null, dr: 1000, cr: 0 }, { k: "acc:331", p: null, dr: 0, cr: 1000 }]);
    expect(openingByClass(ok, chart).filter((x) => x.n).map((x) => [x.label, x.dr, x.cr])).toEqual([["자산", 1000, 0], ["자본", 0, 1000]]);
  });
});

describe("날짜와 계정 더하기", () => {
  it("한 해 전, 지난해 말, 하루 전", () => {
    expect([yearAgo("2028-02-29"), yearAgo("2027-03-31"), prevYearEnd("2027-03-31"), addDays("2026-12-01", -1), addDays("2027-12-31", 1)]).toEqual(["2027-02-28", "2026-03-31", "2026-12-31", "2026-11-30", "2028-01-01"]);
  });
  it("번호·이름·묶음을 확인한다", () => {
    expect(accountProblem({ code: "12", name: "가", grp: null }, chart)).toContain("3~6자리");
    expect(accountProblem({ code: "104", name: " ", grp: null }, chart)).toContain("이름");
    expect(accountProblem({ code: "101", name: "가", grp: null }, chart)).toContain("이미 「현금」");
    expect(accountProblem({ code: "490", name: "가", grp: null }, chart)).toContain("묶음을 골라");
    expect(accountProblem({ code: "490", name: "가", grp: "매출액" }, chart)).toBeNull();
    expect(accountProblem({ code: "104", name: "제예금", grp: null }, chart)).toBeNull();
    expect(accountProblem({ code: "101", name: "가", grp: null }, chart, true)).toContain("기본 계정");
  });
});

import { chartRows, costState, findChartRows, isMonthRows, monthCostUnknown } from "./statements";
import type { GlSums } from "./profitLoss";

describe("원가를 아는가, 달마다 표, 계정과목표", () => {
  const accounts = glAccountMap([]);
  const unknown: GlSums["unknown"] = { machines: 0, parts: 0, machine_price: 0, no_company: { all: 0, n: 0, sales: 0 }, no_branch: 0, pay_hidden: 0, pay_months: ["2026-12", "2027-01"], asset_months: [], adjusts: 0, parts_from: "2026-12-21", loose: 0, bank_pending: 0 };
  const sums = (o: Partial<GlSums>, u: Partial<GlSums["unknown"]> = {}): GlSums => ({ from: "2027-01-01", to: "2027-01-31", start_on: "2026-12-01", ran_at: null, rows: [{ ym: "2027-01", grp: "trade", k: "sales_goods", dr: 0, cr: 100 }, { ym: "2027-01", grp: "close", k: "cogs", dr: 40, cr: 0 }], ...o, unknown: { ...unknown, ...u } });
  const pick = { company: false, branch: false }, got = { to: "2027-01-31", openings: [{ company_id: "c1", name: "법인가(주)", as_of: "2026-11-30" }] }, none = { to: "2027-01-31", openings: [{ company_id: "c1", name: "법인가(주)", as_of: null }] };
  it("월 손익과 같은 규칙: 시작일 전 기간은 기초 잔액이 덮을 때만 믿는다", () => {
    expect(costState(sums({}), accounts, got, "2027-02-10", pick)).toEqual({ unknown: false, partial: false });
    expect(costState(sums({}, { machines: 2 }), accounts, got, "2027-02-10", pick)).toEqual({ unknown: false, partial: true });
    expect(costState(sums({ from: "2026-01-01", to: "2026-12-31" }), accounts, none, "2027-02-10", pick).unknown).toBe(true);
    expect(costState(sums({ from: "2026-01-01", to: "2026-12-31" }), accounts, { ...got, to: "2026-12-31" }, "2027-02-10", pick).unknown).toBe(false);
    // 부품을 팔았는데 원가 기록이 시작되기 전
    expect(costState(sums({ from: "2026-12-01", to: "2026-12-15", rows: [{ ym: "2026-12", grp: "trade", k: "sales_goods", dr: 0, cr: 100 }] }), accounts, got, "2027-02-10", pick).unknown).toBe(true);
    const un = monthCostUnknown(sums({ from: "2026-11-01", to: "2027-01-31" }), accounts);
    expect(["2026-11", "2026-12", "2027-01"].map(un)).toEqual([true, false, false]);
  });
  it("달마다 표는 합계에 없는 계정도 줄로 두고, 모르는 달은 null", () => {
    const b = bal([row("sales_goods", 0, 100, 0, "2027-01"), row("exp:통신비", 30, 0, 0, "2027-01"), row("exp:통신비", 0, 30, 0, "2027-02"), row("sales_goods", 0, 50, 0, "2027-02")]);
    const total = buildIs(bal([row("sales_goods", 0, 150), row("exp:통신비", 30, 30)]), chart), rows = isMonthRows(total, buildIsMonths(b, chart, ["2027-01", "2027-02"], (ym) => ym === "2027-02"));
    expect(rows.find((r) => r.id === "sga:814")).toMatchObject({ value: 0, m: [30, -30] });
    expect(rows.find((r) => r.id === "sales")).toMatchObject({ value: 150, m: [100, 50] });
    expect(rows.find((r) => r.id === "net")).toMatchObject({ value: 150, m: [70, null] });
  });
  it("계정과목표: 전산이 쓰는 일, 끈 계정, 세무사 확인 전", () => {
    const custom = [{ code: "104", name: "제예금", grp: null, is_active: true }, { code: "860", name: "안 쓰는 계정", grp: null, is_active: false }];
    const rows = chartRows(buildChart(accounts, custom), accounts, custom);
    expect(rows.find((r) => r.code === "108")).toMatchObject({ name: "외상매출금", active: true, sure: true, auto: [{ key: "receivable", label: "고객 외상 (미수)", sure: true }] });
    expect(rows.find((r) => r.code === "401")!.auto.map((j) => j.key)).toEqual(["sales_goods", "sales_machine", "sales_labor"]);
    expect(rows.find((r) => r.code === "860")).toMatchObject({ custom: true, active: false });
    expect(rows.find((r) => r.code === "931")).toMatchObject({ group: "영업외비용", sure: false });
    expect(findChartRows(rows, "외상").map((r) => r.code)).toEqual(["108", "251", "253"]);
    expect(findChartRows(rows, "10", "asset").map((r) => r.code)).toEqual(["101", "102", "103", "104", "105", "107", "108", "109"]);
    expect(findChartRows(rows, "", "", "custom").map((r) => r.code)).toEqual(["104", "860"]);
    expect(findChartRows(rows, "", "", "unsure").some((r) => r.code === "931")).toBe(true);
  });
});
