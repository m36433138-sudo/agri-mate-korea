import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { glAccountMap } from "./glAccounts";
import type { BalanceRow, BookRow } from "./ledgerBooks";
import { bookLines, bookSheet, brokenAt, byAccount, carryYear, endOf, natural, openingState, partnerLines, periodLabel, periodView, placeParams, readPlace, trialAmounts, trialBalance, trialSheet, yearStart } from "./bookViews";

const chart = buildChart(glAccountMap([]));
const row = (k: string, open: number, dr: number, cr: number, x: Partial<BalanceRow> = {}): BalanceRow => ({ k, open, dr, cr, ...x });
/** 같은 번호로 가는 전산 열쇠 둘 (없으면 시험이 뜻을 잃는다) */
const twin = (() => { const keys = chart.keysOf("451").filter((k) => !k.startsWith("acc:")); return keys.slice(0, 2); })();

describe("byAccount", () => {
  it("같은 번호로 가는 열쇠 여럿과 손으로 친 acc: 열쇠가 한 줄이 돼요", () => {
    expect(twin.length).toBe(2);
    const lines = byAccount(chart, [row(twin[0], 0, 300, 0), row(twin[1], 0, 200, 0), row("acc:451", 0, 50, 20)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ code: "451", dr: 550, cr: 20 });
    expect(lines[0].keys.sort()).toEqual([twin[0], twin[1], "acc:451"].sort());
  });
  it("번호를 모르는 열쇠도 버리지 않고 따로 한 줄로 둬요", () => {
    const lines = byAccount(chart, [row("mystery_key", 0, 10, 0), row("acc:101", 0, 0, 10)]);
    expect(lines.map((l) => l.code)).toEqual(["101", ""]);
    expect(lines[1]).toMatchObject({ name: "mystery_key", guess: true, dr: 10 });
  });
  it("번호 차례로 놓여요", () => {
    expect(byAccount(chart, [row("acc:802", 0, 1, 0), row("acc:101", 0, 1, 0), row("acc:251", 0, 0, 2)]).map((l) => l.code)).toEqual(["101", "251", "802"]);
  });
});

describe("trialBalance", () => {
  const rows = [row("acc:101", 1000, 500, 200), row("acc:108", 0, 700, 0), row("acc:251", -400, 0, 300), row("acc:331", -600, 0, 0), row("sales_goods", 0, 0, 700), row("acc:401", 0, 0, 100), row("acc:802", 0, 100, 0)];
  const t = trialBalance(chart, rows);
  it("차변과 대변의 합계, 잔액이 같아요", () => {
    expect(t.ok).toBe(true);
    expect(t.total.drSum).toBe(t.total.crSum);
    expect(t.total.drBal).toBe(t.total.crBal);
    expect(t.total).toEqual({ drSum: 2300, crSum: 2300, drBal: 2100, crBal: 2100 });
  });
  it("전산 열쇠와 손 전표의 상품매출이 한 줄이에요", () => {
    const sales = t.lines.filter((l) => l.kind === "account" && l.code === "401");
    expect(sales).toHaveLength(1);
    expect(sales[0].crSum).toBe(800);
  });
  it("자산, 부채, 자본, 수익, 비용 차례이고 묶음 합이 그 안의 계정 합과 같아요", () => {
    expect(t.lines.filter((l) => l.kind === "class").map((l) => l.name)).toEqual(["자산", "부채", "자본", "수익", "비용"]);
    for (const c of t.lines.filter((l) => l.kind === "class")) {
      const accs = t.lines.filter((l) => l.kind === "account" && l.cls === c.cls);
      expect(c.drSum).toBe(accs.reduce((s, a) => s + a.drSum, 0));
      expect(c.crBal).toBe(accs.reduce((s, a) => s + a.crBal, 0));
    }
    const asset = t.lines.find((l) => l.id === "g:당좌자산")!;
    expect(asset).toMatchObject({ drSum: 2200, crSum: 200, drBal: 2000, crBal: 0 });
  });
  it("안 맞으면 얼마나 다른지 알려요", () => {
    const bad = trialBalance(chart, [row("acc:101", 0, 500, 0), row("acc:401", 0, 0, 450)]);
    expect(bad.ok).toBe(false);
    expect(bad.diffSum).toBe(50);
    expect(bad.diffBal).toBe(50);
  });
  it("움직임이 없는 계정은 빼고, 달라고 하면 넣어요", () => {
    const r = [row("acc:101", 0, 0, 0), row("acc:103", 0, 10, 10)];
    expect(trialBalance(chart, r).accounts).toBe(1);
    expect(trialBalance(chart, r, { zero: true }).accounts).toBe(2);
  });
  it("잔액이 반대쪽에 남는 계정(누계액)은 대변 잔액에 가요", () => {
    expect(trialAmounts({ open: -300, dr: 0, cr: 50 })).toEqual({ drSum: 0, crSum: 350, drBal: 0, crBal: 350 });
    expect(trialAmounts({ open: 300, dr: 0, cr: 350 })).toEqual({ drSum: 300, crSum: 350, drBal: 0, crBal: 50 });
  });
  it("엑셀 줄의 마지막이 합계예요", () => {
    const s = trialSheet(t);
    expect(s[0]).toHaveLength(6);
    expect(s[s.length - 1]).toEqual([2100, 2300, "", "합계", 2300, 2100]);
  });
});

describe("carryYear", () => {
  it("지난 해까지의 손익은 이월이익잉여금으로 옮기고 합계는 그대로예요", () => {
    // 지난해: 매출 900(대변), 급여 400(차변) → 이익 500. 올해 기간 전: 매출 100 더
    const yearOpen = [row("sales_goods", -900, 0, 100), row("acc:802", 400, 0, 0), row("acc:101", 500, 100, 0)];
    const rows = [row("sales_goods", -1000, 0, 50), row("acc:802", 400, 30, 0), row("acc:101", 600, 20, 0)];
    const before = trialBalance(chart, rows), after = trialBalance(chart, rows, { yearOpen });
    expect(after.carried).toBe(-500);
    expect(after.ok).toBe(true);
    expect(before.ok).toBe(true);
    const of = (code: string) => after.lines.find((l) => l.code === code)!;
    expect(of("375")).toMatchObject({ crSum: 500, crBal: 500 });
    expect(of("401")).toMatchObject({ crSum: 150, crBal: 150 });
    expect(of("802")).toMatchObject({ drSum: 30, drBal: 30 });
    expect(after.total.drSum).toBe(after.total.crSum);
  });
  it("375 가 이미 있으면 거기에 더해요", () => {
    const { lines, carried } = carryYear(chart, byAccount(chart, [row("acc:375", -100, 0, 0), row("acc:401", -40, 0, 0), row("acc:101", 140, 0, 0)]), [row("acc:401", -40, 0, 0)]);
    expect(carried).toBe(-40);
    expect(lines.find((l) => l.code === "375")!.open).toBe(-140);
    expect(lines.find((l) => l.code === "401")!.open).toBe(0);
    expect(lines.reduce((s, l) => s + l.open, 0)).toBe(0);
  });
  it("자산·부채는 옮기지 않아요", () => {
    expect(carryYear(chart, byAccount(chart, [row("acc:101", 10, 0, 0)]), [row("acc:101", 10, 0, 0)]).carried).toBe(0);
  });
});

describe("openingState", () => {
  const base = { start_on: "2026-12-01" };
  it("하나도 안 넣었으면 잔액이 다가 아니라고 말해요", () => {
    const s = openingState({ ...base, openings: [{ company_id: "a", name: "법인가(주)", as_of: null }] });
    expect(s.partial).toBe(true);
    expect(s.text).toContain("아직 넣지 않았어요");
    expect(s.text).toContain("2026.12.01");
  });
  it("넣은 사업자와 안 넣은 사업자가 섞이면 누구 것이 없는지 말해요", () => {
    const s = openingState({ ...base, openings: [{ company_id: "a", name: "법인가(주)", as_of: "2026-11-30" }, { company_id: "b", name: "개인나", as_of: null }] });
    expect(s.partial).toBe(true);
    expect(s.missing).toEqual(["개인나"]);
    expect(s.text).toContain("개인나");
    expect(openingState({ ...base, openings: [{ company_id: "a", name: "법인가(주)", as_of: "2026-11-30" }, { company_id: "b", name: "개인나", as_of: null }] }, "a").partial).toBe(false);
  });
  it("다 넣었으면 기준일을 적어요", () => {
    const s = openingState({ ...base, openings: [{ company_id: "a", name: "법인가(주)", as_of: "2026-11-30" }] });
    expect(s.partial).toBe(false);
    expect(s.text).toContain("2026.11.30");
  });
  it("사업자가 없으면 다 아니라고 봐요", () => {
    expect(openingState({ ...base, openings: [] }).partial).toBe(true);
    expect(openingState({ ...base, openings: [{ company_id: "a", name: "법인가(주)", as_of: "2026-11-30" }] }, "none").partial).toBe(true);
  });
});

const line = (id: string, d: string, dr: number, cr: number, bal: number): BookRow => ({ id, d, source: "직접 입력", kind: "manual", partner: "고객가", memo: null, k: "acc:108", dr, cr, bal, origin_type: null, origin_id: null, others: ["sales_goods"] });
describe("bookLines", () => {
  const rows = [line("1", "2027-01-05", 100, 0, 600), line("2", "2027-01-20", 0, 40, 560), line("3", "2027-02-03", 10, 0, 570)];
  it("전기이월, 줄, 달마다 월계와 누계가 차례로 와요", () => {
    const v = bookLines({ open: 500, n: 3, rows }, "asset");
    expect(v.map((l) => l.kind)).toEqual(["open", "line", "line", "month", "cum", "line", "month", "cum"]);
    expect(v[3]).toMatchObject({ ym: "2027-01", dr: 100, cr: 40, bal: 560 });
    expect(v[7]).toMatchObject({ dr: 110, cr: 40, bal: 570 });
    expect(v[6]).toMatchObject({ dr: 10, cr: 0 });
  });
  it("다 읽지 않았으면 마지막 달의 합계 줄은 적지 않아요", () => {
    const v = bookLines({ open: 500, n: 9, rows }, "asset");
    expect(v.map((l) => l.kind)).toEqual(["open", "line", "line", "month", "cum", "line"]);
  });
  it("부채·수익 계정은 잔액을 대변이 + 인 쪽으로 보여요", () => {
    const v = bookLines({ open: -500, n: 1, rows: [{ ...line("1", "2027-01-05", 0, 100, -600), k: "acc:251" }] }, "liability");
    expect(v[0]).toMatchObject({ bal: 500 });
    expect(v[1]).toMatchObject({ bal: 600 });
    expect(natural(-600, "liability")).toBe(600);
  });
  it("서버 잔액이 줄마다 이어지는지 확인해요", () => {
    expect(brokenAt({ open: 500, rows })).toBe(-1);
    expect(brokenAt({ open: 400, rows })).toBe(0);
    expect(brokenAt({ open: 500, rows: [rows[0], { ...rows[1], bal: 999 }] })).toBe(1);
    expect(brokenAt({ open: 0, rows: [rows[2]] }, 560)).toBe(-1);
  });
  it("엑셀 줄: 기초 잔액이 없으면 전기이월이라고 적지 않아요", () => {
    const v = bookLines({ open: 0, n: 3, rows }, "asset");
    expect(bookSheet(v, (k) => chart.accountOf(k).name, true)[1][1]).toContain("기초 잔액 없이");
    expect(bookSheet(v, (k) => chart.accountOf(k).name, false)[1][1]).toBe("전기이월");
    expect(bookSheet(v, (k) => chart.accountOf(k).name, false)[2][4]).toBe("상품매출");
  });
});

describe("partnerLines", () => {
  const rows = [row("acc:108", 100, 50, 0, { p: "고객가" }), row("ar", 0, 30, 80, { p: "고객가" }), row("acc:108", 0, 500, 0, { p: "고객나" }), row("acc:108", 0, 20, 20, { p: null }), row("acc:108", 0, 0, 0, { p: "고객다" })];
  it("열쇠가 달라도 같은 거래처는 한 줄, 남은 돈이 큰 순서예요", () => {
    const v = partnerLines(rows, "asset");
    expect(v.lines.map((l) => l.name)).toEqual(["고객나", "고객가", "거래처 안 적힘"]);
    expect(v.lines[1]).toMatchObject({ open: 100, dr: 80, cr: 80, end: 100 });
    expect(v.total).toMatchObject({ open: 100, dr: 600, cr: 100, end: 600 });
    expect(v.total.end).toBe(endOf({ open: 100, dr: 600, cr: 100 }));
    expect(v.all).toBe(4);
  });
  it("찾는 글로 줄여도 합계는 모두의 합이에요", () => {
    const v = partnerLines(rows, "asset", { q: "나" });
    expect(v.lines.map((l) => l.name)).toEqual(["고객나"]);
    expect(v.total.end).toBe(600);
  });
  it("외상매입금은 대변이 늘어나는 쪽이에요", () => {
    const v = partnerLines([row("acc:251", -300, 100, 50, { p: "업체가" })], "liability");
    expect(v.lines[0]).toMatchObject({ open: 300, end: 250 });
  });
});

describe("periodView", () => {
  const rows = [row("acc:101", 0, 100, 0, { t: "2027-03-02" }), row("sales_goods", 0, 0, 60, { t: "2027-03-02" }), row("acc:401", 0, 0, 40, { t: "2027-03-02" }), row("acc:802", 0, 70, 0, { t: "2027-03-05" }), row("acc:101", 0, 0, 70, { t: "2027-03-05" }), row("acc:103", 0, 0, 0, { t: "2027-03-05" })];
  it("날마다 계정 번호로 모으고 차·대가 같은지 봐요", () => {
    const v = periodView(chart, rows);
    expect(v.periods.map((p) => p.t)).toEqual(["2027-03-05", "2027-03-02"]);
    expect(v.periods[1].accounts.map((a) => [a.code, a.dr, a.cr])).toEqual([["101", 100, 0], ["401", 0, 100]]);
    expect(v.periods.every((p) => p.ok)).toBe(true);
    expect(v).toMatchObject({ dr: 170, cr: 170, ok: true, bad: [] });
    expect(v.accounts.find((a) => a.code === "101")).toMatchObject({ dr: 100, cr: 70 });
  });
  it("안 맞는 날을 짚어요", () => {
    const v = periodView(chart, [row("acc:101", 0, 100, 0, { t: "2027-03-02" }), row("acc:401", 0, 0, 90, { t: "2027-03-02" })]);
    expect(v.ok).toBe(false);
    expect(v.bad).toEqual(["2027-03-02"]);
  });
  it("날짜를 읽기 쉽게 적어요", () => {
    expect(periodLabel("2027-03-05")).toBe("3월 5일 (금)");
    expect(periodLabel("2027-03")).toBe("2027년 3월");
  });
});

describe("placeParams", () => {
  it("조회 조건은 두고 장부 자리만 바꿔요", () => {
    const now = new URLSearchParams("tab=trial&co=abc&from=2027-01-01&to=2027-03-31");
    const next = placeParams(now, { tab: "account", acc: "108" });
    expect(next.toString()).toBe("tab=account&co=abc&from=2027-01-01&to=2027-03-31&acc=108");
    const v = placeParams(next, { v: "v1", vd: "2027-03-02", vs: "수리" });
    expect(readPlace(v)).toMatchObject({ acc: "108", v: "v1", vd: "2027-03-02", vs: "수리" });
    expect(readPlace(placeParams(v, { v: "" }))).toEqual({ acc: "108", partner: undefined, t: undefined, v: undefined, vd: undefined, vs: undefined });
  });
  it("탭을 옮기면 앞 탭의 자리는 지워요", () => {
    const n = placeParams(new URLSearchParams("tab=account&acc=108&v=x&co=abc"), { tab: "partner", acc: "251", partner: "" });
    expect(n.get("v")).toBeNull();
    expect(n.get("acc")).toBe("251");
    expect(n.get("co")).toBe("abc");
  });
  it("회계연도 첫날", () => expect(yearStart("2027-08-15")).toBe("2027-01-01"));
});
