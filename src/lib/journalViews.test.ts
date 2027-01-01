import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { glAccountMap, type GlVoucher } from "./glAccounts";
import type { BalanceRow, Balances } from "./ledgerBooks";
import { trialBalance } from "./bookViews";
import { biznoText, buildJournal, crossCheck, crSum, dayFoot, daySheet, drSum, filterJournal, generalLedger, journalRows, journalTotal, lastOfDay, sideOfVat, slipForms, slipKind, tradeBook, tradeByPartner, tradeByType, tradeList, tradesOf, TRADE_NO } from "./journalViews";

const chart = buildChart(glAccountMap([]));
type L = { k: string; s: "D" | "C"; a: number; p?: string; m?: string };
const D = (code: string, a: number, more: Partial<L> = {}): L => ({ k: `acc:${code}`, s: "D", a, ...more });
const C = (code: string, a: number, more: Partial<L> = {}): L => ({ k: `acc:${code}`, s: "C", a, ...more });
let seq = 0;
const v = (d: string, lines: L[], more: Partial<GlVoucher> = {}): GlVoucher => {
  seq += 1;
  return { id: `v${seq}`, key: `k${String(seq).padStart(4, "0")}`, kind: "auto", grp: "trade", source: "지출", origin_type: null, origin_id: null, d, company_id: "A", branch: "장흥", partner: null, bizno: null, memo: null, vat: null, flags: [], lines, frozen: false, for_month: null, total: lines.filter((l) => l.s === "D").reduce((s, l) => s + l.a, 0), updated_at: "", detail: null, ...more };
};
const vat = (code: string, supply: number, tax = Math.round(supply / 10)) => ({ code, supply, vat: tax, total: supply + tax });
/** 꾸민 한 해 장부: 현금 입금·출금, 대체, 현금이 섞인 대체, 매출·매입 */
const YEAR: GlVoucher[] = [
  v("2027-01-05", [D("101", 110_000), C("401", 100_000), C("255", 10_000)], { source: "매출", partner: "고객가", vat: vat("11", 100_000) }),
  v("2027-01-05", [D("811", 30_000), C("101", 30_000)], { memo: "점심" }),
  v("2027-01-20", [D("108", 550_000), C("401", 500_000), C("255", 50_000)], { source: "매출", partner: "고객나", bizno: "1238100012", vat: vat("11", 500_000) }),
  v("2027-02-03", [D("146", 300_000), D("135", 30_000), C("251", 330_000)], { source: "매입", partner: "업체가", bizno: "123-81-00020", vat: vat("51", 300_000) }),
  v("2027-02-10", [D("103", 200_000), D("101", 50_000), C("108", 250_000)], { source: "입금", partner: "고객나" }),
  v("2027-04-02", [D("108", 220_000), C("401", 220_000)], { source: "매출", partner: "고객가", vat: vat("12", 220_000, 0) }),
  v("2027-04-15", [D("251", 100_000), D("831", 1_000), C("101", 101_000)], { source: "출금", partner: "업체가" }),
  v("2027-07-01", [D("822", 40_000), D("135", 4_000), C("253", 44_000)], { source: "지출", partner: "주유소가", vat: vat("57", 40_000) }),
  v("2027-07-09", [], { source: "기계 원가", flags: ["기계 원가 모름"] }),
];
const J = buildJournal(chart, YEAR);
/** gl_balances 가 하는 셈을 그대로 흉내 낸다: 열쇠·달(날)마다 차변·대변, 기간 전 잔액은 따로 한 줄 */
function balances(list: GlVoucher[], from: string, to: string, by: "account" | "month" | "day", keys?: string[]): BalanceRow[] {
  const m = new Map<string, BalanceRow>();
  for (const x of list) for (const l of x.lines) {
    if (x.d > to || (keys && !keys.includes(l.k))) continue;
    const before = x.d < from, t = before || by === "account" ? null : by === "month" ? x.d.slice(0, 7) : x.d, id = `${l.k}|${t ?? ""}`;
    const r = m.get(id) ?? { k: l.k, t, open: 0, dr: 0, cr: 0 };
    if (before) r.open += l.s === "D" ? l.a : -l.a; else if (l.s === "D") r.dr += l.a; else r.cr += l.a;
    m.set(id, r);
  }
  return [...m.values()];
}
const all = (rows: BalanceRow[]): Pick<Balances, "rows" | "openings"> => ({ rows, openings: [{ company_id: "A", name: "법인가(주)", as_of: null }] });

describe("buildJournal", () => {
  it("날짜 순으로 세우고, 줄이 없는 전표는 빼요", () => {
    expect(J).toHaveLength(8);
    expect(J.map((x) => x.d)).toEqual([...J.map((x) => x.d)].sort());
  });
  it("일반전표는 그날 1번부터, 부가세가 있는 매입매출 전표는 50001번부터예요", () => {
    const day = J.filter((x) => x.d === "2027-01-05");
    expect(day.map((x) => [x.type, x.no])).toEqual([["trade", TRADE_NO + 1], ["general", 1]]);
    expect(J.find((x) => x.d === "2027-02-10")).toMatchObject({ type: "general", no: 1 });
  });
  it("입금, 출금, 대체를 현금 줄로 가려요", () => {
    expect(J.map((x) => x.slip)).toEqual(["in", "out", "transfer", "transfer", "transfer", "transfer", "out", "transfer"]);
    expect(slipKind([{ side: "D", cash: true, amount: 1 }])).toBe("transfer");
  });
  it("줄의 거래처와 적요는 줄에 적힌 것이 먼저, 없으면 전표의 것이에요", () => {
    const x = buildJournal(chart, [v("2027-03-01", [D("108", 10, { p: "고객다", m: "줄 적요" }), C("401", 10)], { partner: "고객가", memo: "전표 적요" })])[0];
    expect(x.lines.map((l) => [l.partner, l.memo])).toEqual([["고객다", "줄 적요"], ["고객가", "전표 적요"]]);
  });
  it("과세유형 번호로 매출과 매입을 알아요", () => {
    expect([sideOfVat("11"), sideOfVat("24"), sideOfVat("51"), sideOfVat("61"), sideOfVat(null)]).toEqual(["sale", "sale", "buy", "buy", null]);
    expect(J.filter((x) => x.side === "buy").map((x) => x.partner)).toEqual(["업체가", "주유소가"]);
  });
});

describe("filterJournal", () => {
  it("구분: 현금은 입금과 출금이에요", () => {
    expect(filterJournal(J, { slip: "cash" }).map((x) => x.slip)).toEqual(["in", "out", "out"]);
    expect(filterJournal(J, { slip: "transfer" })).toHaveLength(5);
  });
  it("유형: 일반, 매입매출, 매출, 매입", () => {
    expect(filterJournal(J, { type: "general" })).toHaveLength(3);
    expect(filterJournal(J, { type: "trade" })).toHaveLength(5);
    expect(filterJournal(J, { type: "sale" })).toHaveLength(3);
    expect(filterJournal(J, { type: "buy" })).toHaveLength(2);
  });
  it("거래처, 적요, 계정 번호, 금액으로 찾아요", () => {
    expect(filterJournal(J, { q: "업체 가" })).toHaveLength(2);
    expect(filterJournal(J, { q: "점심" })).toHaveLength(1);
    expect(filterJournal(J, { q: "811" })).toHaveLength(1);
    expect(filterJournal(J, { q: "550,000" })).toHaveLength(1);
    expect(filterJournal(J, { no: TRADE_NO + 1 })).toHaveLength(5);
  });
});

describe("분개장과 전표출력의 줄", () => {
  it("분개장은 현금 줄도 보이고 차변 합과 대변 합이 같아요", () => {
    const rows = journalRows(J), t = journalTotal(J);
    expect(rows).toHaveLength(YEAR.reduce((s, x) => s + x.lines.length, 0));
    expect(rows.reduce((s, r) => s + r.dr, 0)).toBe(t.dr);
    expect(t).toMatchObject({ n: 8, bad: 0 });
    expect(t.dr).toBe(t.cr);
  });
  it("현금합산: 한 전표의 같은 쪽 현금 줄을 한 줄로 합쳐요", () => {
    const x = buildJournal(chart, [v("2027-06-01", [D("101", 100), D("101", 200), C("401", 300)])]);
    expect(journalRows(x).map((r) => r.dr)).toEqual([100, 200, 0]);
    expect(journalRows(x, true, true).map((r) => r.dr)).toEqual([300, 0]);
    expect(x[0].lines.map((l) => l.amount)).toEqual([100, 200, 300]);
  });
  it("전표출력은 입금·출금 전표의 현금 줄을 빼요: 출금은 차변 칸, 입금은 대변 칸에만 금액이 있어요", () => {
    const rows = journalRows(J, false);
    const out = rows.filter((r) => r.v.slip === "out"), inn = rows.filter((r) => r.v.slip === "in");
    expect(out.every((r) => !r.line.cash && r.cr === 0)).toBe(true);
    expect(inn.every((r) => !r.line.cash && r.dr === 0)).toBe(true);
    expect(rows.filter((r) => r.first)).toHaveLength(8);
  });
});

describe("일계표 · 월계표", () => {
  const s = daySheet(chart, J);
  it("현금 계정은 줄로 나오지 않고, 현금으로 주고받은 만큼이 상대 계정의 현금 칸에 적혀요", () => {
    expect(s.lines.some((l) => l.code === "101")).toBe(false);
    expect(s.lines.find((l) => l.code === "811")).toMatchObject({ drCash: 30_000, drTr: 0 });
    expect(s.lines.find((l) => l.code === "401")).toMatchObject({ crCash: 100_000, crTr: 720_000 });
    expect(s.lines.find((l) => l.code === "255")).toMatchObject({ crCash: 10_000, crTr: 50_000 });
  });
  it("현금이 섞인 대체 전표는 현금만큼만 현금 칸에, 나머지는 대체 칸에 적어요", () => {
    // 보통예금 20만 + 현금 5만 / 외상매출금 25만 → 외상매출금 대변: 현금 5만, 대체 20만
    const one = daySheet(chart, J.filter((x) => x.d === "2027-02-10"));
    expect(one.lines.find((l) => l.code === "108")).toMatchObject({ crCash: 50_000, crTr: 200_000 });
    expect(one.lines.find((l) => l.code === "103")).toMatchObject({ drTr: 200_000, drCash: 0 });
    expect(one.ok).toBe(true);
  });
  it("차변 대체 합 = 대변 대체 합, 현금 칸의 합은 현금 계정에 들고 난 돈과 같아요", () => {
    expect(s.ok).toBe(true);
    expect(s.sub.drTr).toBe(s.sub.crTr);
    const cash = balances(YEAR, "2027-01-01", "2027-12-31", "account", chart.keysOf("101")).reduce((x, r) => ({ dr: x.dr + r.dr, cr: x.cr + r.cr }), { dr: 0, cr: 0 });
    expect(s.cashIn).toBe(cash.dr);
    expect(s.cashOut).toBe(cash.cr);
  });
  it("금일소계 + 금일잔고 = 금일소계 + 전일잔고 (합계 줄의 차변과 대변이 같아요)", () => {
    const f = dayFoot(s, 70_000);
    expect(f.now).toBe(70_000 + s.cashIn - s.cashOut);
    expect(f.ok).toBe(true);
    expect(f.dr).toBe(drSum(s.sub) + f.now);
    expect(f.cr).toBe(crSum(s.sub) + 70_000);
  });
  it("묶음 줄은 그 안의 계정 합이에요", () => {
    for (const c of s.lines.filter((l) => l.kind === "class")) {
      const accs = s.lines.filter((l) => l.kind === "account" && l.cls === c.cls);
      expect(drSum(c)).toBe(accs.reduce((x, a) => x + drSum(a), 0));
      expect(crSum(c)).toBe(accs.reduce((x, a) => x + crSum(a), 0));
    }
  });
});

describe("총계정원장", () => {
  const keys = chart.keysOf("108"), cls = chart.byCode.get("108")!.cls;
  it("월별: 움직임이 없는 달도 적고, 달마다 잔액이 이어져요", () => {
    const g = generalLedger(balances(YEAR, "2027-01-01", "2027-12-31", "month", keys), cls, "month", "2027-01-01", "2027-12-31");
    expect(g.filter((r) => r.kind === "line")).toHaveLength(12);
    expect(g.find((r) => r.id === "2027-01")).toMatchObject({ dr: 550_000, cr: 0, bal: 550_000 });
    expect(g.find((r) => r.id === "2027-02")).toMatchObject({ cr: 250_000, bal: 300_000 });
    expect(g.find((r) => r.id === "2027-03")).toMatchObject({ dr: 0, cr: 0, bal: 300_000 });
    expect(g.at(-1)).toMatchObject({ kind: "total", dr: 770_000, cr: 250_000, bal: 520_000 });
  });
  it("기간 앞의 잔액은 전기이월로 와요", () => {
    const g = generalLedger(balances(YEAR, "2027-03-01", "2027-06-30", "month", keys), cls, "month", "2027-03-01", "2027-06-30");
    expect(g[0]).toMatchObject({ kind: "open", bal: 300_000 });
    expect(g.filter((r) => r.kind === "line").map((r) => r.t)).toEqual(["2027-03", "2027-04", "2027-05", "2027-06"]);
    expect(g.at(-1)?.bal).toBe(520_000);
  });
  it("일별: 움직인 날마다 한 줄, 달이 끝나면 월계와 누계", () => {
    const g = generalLedger(balances(YEAR, "2027-01-01", "2027-12-31", "day", keys), cls, "day", "2027-01-01", "2027-12-31");
    expect(g.map((r) => r.kind)).toEqual(["open", "line", "month", "cum", "line", "month", "cum", "line", "month", "cum", "total"]);
    expect(g.filter((r) => r.kind === "cum").map((r) => r.dr)).toEqual([550_000, 550_000, 770_000]);
  });
  it("부채 계정은 대변에 남은 만큼을 잔액으로 보여요", () => {
    const g = generalLedger(balances(YEAR, "2027-01-01", "2027-12-31", "month", chart.keysOf("251")), chart.byCode.get("251")!.cls, "month", "2027-01-01", "2027-12-31");
    expect(g.at(-1)?.bal).toBe(230_000);
  });
});

describe("장부끼리 합계가 맞는지", () => {
  const from = "2027-01-01", to = "2027-12-31";
  const byAcc = balances(YEAR, from, to, "account"), byMonth = balances(YEAR, from, to, "month");
  it("분개장 합 = 시산표 합 = 총계정원장 합", () => {
    const c = crossCheck(chart, J, all(byAcc), byMonth);
    expect(c.ok).toBe(true);
    expect(c.journal.dr).toBe(1_635_000);
    expect([c.trial.dr, c.trial.cr, c.general!.dr, c.general!.cr, c.journal.cr]).toEqual([1_635_000, 1_635_000, 1_635_000, 1_635_000, 1_635_000]);
    expect(c.badAccounts).toEqual([]);
    // 합계잔액시산표의 합계 칸(기간 전 잔액이 없는 해)과도 같다
    expect(trialBalance(chart, byAcc).total.drSum).toBe(c.journal.dr);
    // 계정마다 총계정원장의 합계 줄도 시산표의 그 계정 줄과 같다
    for (const l of trialBalance(chart, byAcc).lines.filter((x) => x.kind === "account")) {
      const g = generalLedger(balances(YEAR, from, to, "month", l.keys), l.cls, "month", from, to).at(-1)!;
      expect([l.code, g.dr, g.cr]).toEqual([l.code, l.drSum, l.crSum]);
    }
  });
  it("기간을 잘라도 맞아요 (기간 전 잔액은 합에 들지 않아요)", () => {
    const f = "2027-02-01", t = "2027-04-30", part = buildJournal(chart, YEAR.filter((x) => x.d >= f && x.d <= t));
    const c = crossCheck(chart, part, all(balances(YEAR, f, t, "account")), balances(YEAR, f, t, "month"));
    expect(c.ok).toBe(true);
    expect(c.journal.dr).toBe(330_000 + 250_000 + 220_000 + 101_000);
  });
  it("전표 하나가 빠지면 어느 계정이 다른지 알려요", () => {
    const c = crossCheck(chart, J.slice(1), all(byAcc), byMonth);
    expect(c.ok).toBe(false);
    expect(c.badAccounts).toEqual(["101", "255", "401"]);
  });
  it("기초 잔액 기준일까지의 전표는 장부가 기초로 치니까 분개장 쪽에서도 빼고 견줘요", () => {
    const asOf = "2027-01-31", rows = balances(YEAR.filter((x) => x.d > asOf), from, to, "account");
    const c = crossCheck(chart, J, { rows, openings: [{ company_id: "A", name: "법인가(주)", as_of: asOf }] }, null);
    expect(c.asOpening).toBe(3);
    expect(c.ok).toBe(true);
    expect(c.general).toBeNull();
  });
});

describe("매입매출장", () => {
  const TR = tradesOf(J);
  it("부가세가 있는 전표만, 매출과 매입으로 갈라요", () => {
    expect(tradeList(TR, "")).toHaveLength(5);
    expect(tradeList(TR, "sale")).toHaveLength(3);
    expect(tradeList(TR, "buy", "57")).toHaveLength(1);
  });
  it("달이 끝나면 월계, 분기가 끝나면 분기 누계, 반기가 끝나면 반기 누계, 맨 끝에 누계", () => {
    const { rows, total } = tradeBook(tradeList(TR, "sale"));
    expect(rows.map((r) => r.kind)).toEqual(["line", "line", "month", "quarter", "line", "month", "quarter", "half", "cum"]);
    expect(rows[2]).toMatchObject({ n: 2, supply: 600_000, vat: 60_000, total: 660_000 });
    expect(rows[6]).toMatchObject({ label: "[분기 누계] 2분기", n: 1, supply: 220_000, vat: 0 });
    expect(rows[7]).toMatchObject({ label: "[반기 누계] 상반기", n: 3, supply: 820_000, vat: 60_000, total: 880_000 });
    expect(total).toEqual({ n: 3, supply: 820_000, vat: 60_000, total: 880_000 });
  });
  it("매출의 부가세 합은 부가세예수금 계정의 대변과 같아요", () => {
    const { total } = tradeBook(tradeList(TR, "sale"));
    const acc = balances(YEAR, "2027-01-01", "2027-12-31", "account", chart.keysOf("255")).reduce((s, r) => s + r.cr, 0);
    expect(total.vat).toBe(acc);
  });
  it("유형별, 거래처별 집계", () => {
    expect(tradeByType(tradeList(TR, "")).map((g) => [g.code, g.n, g.supply])).toEqual([["11", 2, 600_000], ["12", 1, 220_000], ["51", 1, 300_000], ["57", 1, 40_000]]);
    const p = tradeByPartner(tradeList(TR, "sale"));
    expect(p.map((g) => [g.name, g.n, g.total])).toEqual([["고객나", 1, 550_000], ["고객가", 2, 330_000]]);
  });
  it("사업자번호는 열 자리일 때만 적어요 (열세 자리 주민등록번호는 적지 않아요)", () => {
    expect(biznoText("1238100012")).toBe("123-81-00012");
    expect(biznoText("123-81-00020")).toBe("123-81-00020");
    expect(biznoText("9001011234567")).toBe("");
    expect(biznoText(null)).toBe("");
  });
  it("거래처, 품명, 금액으로 찾아요", () => {
    expect(tradeList(TR, "", "", "고객 나")).toHaveLength(1);
    expect(tradeList(TR, "", "", "330000")).toHaveLength(1);
  });
});

describe("전표 양식", () => {
  it("입금·출금 전표는 상대 계정만, 대체 전표는 차변과 대변을 모두 적어요", () => {
    const out = slipForms(J.find((x) => x.d === "2027-04-15")!)[0];
    expect(out).toMatchObject({ title: "출금전표", total: { dr: 101_000, cr: 0 } });
    expect(out.rows.map((r) => r.account)).toEqual(["251 외상매입금", `831 ${chart.byCode.get("831")!.name}`]);
    const tr = slipForms(J.find((x) => x.d === "2027-02-03")!)[0];
    expect(tr).toMatchObject({ title: "대체전표", total: { dr: 330_000, cr: 330_000 } });
    expect(tr.rows).toHaveLength(3);
  });
  it("줄이 많으면 다음 장으로 잇고 합계는 마지막 장에만 적어요", () => {
    const many = buildJournal(chart, [v("2027-05-01", [...Array.from({ length: 7 }, (_, i) => D("811", 1_000 + i)), C("103", 7_021)])])[0];
    const f = slipForms(many, 5);
    expect(f.map((x) => [x.page, x.pages, x.rows.length, x.total?.dr ?? null])).toEqual([[1, 2, 5, null], [2, 2, 3, 7_021]]);
  });
});

describe("현금출납장", () => {
  it("일자별 잔액표시는 같은 날의 마지막 줄에만 잔액을 적어요", () => {
    const rows = [{ d: "2027-01-05" }, { d: "2027-01-05" }, { d: "2027-01-06" }];
    expect(rows.map((_, i) => lastOfDay(rows, i))).toEqual([false, true, true]);
  });
});
