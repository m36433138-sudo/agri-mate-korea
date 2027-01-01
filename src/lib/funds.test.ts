import { describe, expect, it } from "vitest";
import { addDays, dailyView, moveTime, emptyPlan, flowLink, missingText, moveSummary, outlookFrom, outlookView, planDates, planPayload, planProblems, staleText, weekOut, type FundDaily, type FundFlow, type FundSrc } from "./funds";

const acct = (id: string, o: Partial<FundDaily["accounts"][number]> = {}): FundDaily["accounts"][number] => ({ id, name: `통장${id}`, bank: "은행가", masked: "***-**-1234", company_id: "c1", company: "법인가(주)", prev: 1000, in: 300, out: 100, bal: 1200, last_on: "2027-01-04", gaps: 0, ...o });
const move = (account: string, dir: "in" | "out", amount: number, party: string | null, o: Partial<FundDaily["moves"][number]> = {}): FundDaily["moves"][number] => ({ src: "bank", at: "09:10", account, dir, amount, party, memo: null, sorted: true, ...o });
const daily = (o: Partial<FundDaily> = {}): FundDaily => ({
  on: "2027-01-05", accounts: [acct("a"), acct("b", { company_id: "c2", prev: 50, in: 0, out: 0, bal: 50, last_on: "2026-12-20" })],
  cash: [{ branch: "장흥", prev: 10, in: 5, out: 3, bal: 12 }, { branch: "강진", prev: 0, in: 0, out: 0, bal: 0 }],
  moves: [move("통장a", "in", 300, "고객가", { sorted: false }), move("통장a", "out", 60, "업체가"), move("통장a", "out", 40, "업체가"), move("현금 장흥", "out", 3, null, { src: "cash", at: null, memo: "택배" })],
  hidden_payroll: 1, bills: [{ id: "b1", branch: "장흥", due_on: "2027-02-10", left: 700, late: false }, { id: "b2", branch: "강진", due_on: null, left: 300, late: false }],
  loans: [{ id: "l1", name: "운영자금", company_id: "c1", bal: 5000, maturity: "2027-06-30" }], next7: [], missing: [], ...o,
});

describe("경리일보", () => {
  it("통장과 현금을 더하고 전일 + 입금 − 출금 = 당일이 맞는다", () => {
    const v = dailyView(daily());
    expect(v.bank).toEqual({ prev: 1050, in: 300, out: 100, balance: 1250 });
    expect(v.cashSum).toEqual({ prev: 10, in: 5, out: 3, balance: 12 });
    expect(v.total.balance).toBe(1262);
    expect(v.total.prev + v.total.in - v.total.out).toBe(v.total.balance);
    expect(v.broken).toEqual([]);
    expect([v.moveIn, v.moveOut, v.unsorted, v.hidden, v.billSum, v.loanSum]).toEqual([300, 103, 1, 1, 1000, 5000]);
  });
  it("마지막 거래가 7일 넘게 전이면 오래된 잔액이라고 알린다", () => {
    const v = dailyView(daily());
    expect(v.stale).toEqual([{ name: "통장b", last: "2026-12-20", days: 16 }]);
    expect(staleText(v)).toContain("12.20");
    expect(staleText(dailyView(daily({ accounts: [acct("a")] })))).toBeNull();
    expect(staleText(dailyView(daily({ accounts: [acct("a", { last_on: null })] })))).toContain("들어온 거래가 없어요");
  });
  it("사업자·지점을 고르면 그 통장과 그 통장의 줄만 남는다", () => {
    const v = dailyView(daily(), { company: "c2" });
    expect(v.accounts.map((a) => a.id)).toEqual(["b"]);
    expect(v.moves.map((m) => m.src)).toEqual(["cash"]);
    expect(v.loans).toEqual([]);
    const g = dailyView(daily(), { branch: "강진" });
    expect([g.cash?.map((c) => c.branch), g.billSum, g.moves.filter((m) => m.src === "cash").length]).toEqual([["강진"], 300, 0]);
  });
  it("권한이 없어 못 본 현금·어음·대출은 0 이 아니라 null 이고, 합계는 예금만", () => {
    const v = dailyView(daily({ cash: null, bills: null, loans: null, missing: ["bills", "loans"] }));
    expect([v.cashSum, v.billSum, v.loanSum, v.total.balance]).toEqual([null, null, null, 1250]);
    expect(missingText(v.missing)).toContain("얀마 어음, 대출");
    expect(missingText([])).toBeNull();
  });
  it("현금 출납부를 쓰는 지점이 없으면 현금은 셈하지 않고 예금만", () => {
    const v = dailyView(daily({ cash: [] }));
    expect([v.cashSum, v.total.balance]).toEqual([null, 1250]);
  });
  it("잔액을 모르는 통장(기준일 전)은 합계에 넣지 않고 이름을 알린다", () => {
    const v = dailyView(daily({ accounts: [acct("a"), acct("z", { prev: null, bal: null, in: 0, out: 0 })] }));
    expect([v.bank.balance, v.bankUnknown]).toEqual([1200, ["통장z"]]);
  });
  it("이어지지 않는 통장을 짚는다", () => {
    const v = dailyView(daily({ accounts: [acct("a", { bal: 1 }), acct("g", { gaps: 2 })] }));
    expect([v.broken, v.gaps]).toEqual([["통장a"], ["통장g"]]);
  });
  it("요약용은 같은 곳·같은 상대를 한 줄로", () => {
    expect(moveSummary(daily().moves).map((x) => [x.dir, x.party, x.n, x.amount])).toEqual([["in", "고객가", 1, 300], ["out", "업체가", 2, 100], ["out", "택배", 1, 3]]);
  });
});

const flow = (src: FundSrc, on: string, amt: number, o: Partial<FundFlow> = {}): FundFlow => ({ src, on, dir: amt >= 0 ? "in" : "out", amount: Math.abs(amt), title: src, id: null, grp: null, company_id: null, done: false, url: null, late: false, ...o });
describe("자금계획 (예상)", () => {
  const rows = [flow("vendor", "2027-01-02", -200), flow("promise", "2027-01-06", 500), flow("plan", "2027-01-06", -100), flow("bill", "2027-01-10", -900), flow("loan_due", "2027-01-08", -5000), flow("loan_interest", "2027-02-01", -30), flow("plan", "2027-01-07", -77, { done: true })];
  const o = { today: "2027-01-05", bal: 900, cash: 100, rows };
  it("지난 나갈 돈은 오늘로, 만기 원금과 끝낸 계획은 잔액에서 빼지 않는다", () => {
    const v = outlookView(o, "2027-01-05", "2027-01-31");
    expect(v.days.map((d) => [d.on, d.in, d.out, d.balance, d.late])).toEqual([["2027-01-05", 0, 200, 800, 1], ["2027-01-06", 500, 100, 1200, 0], ["2027-01-10", 0, 900, 300, 0]]);
    expect([v.in, v.out, v.start, v.end, v.low?.on, v.planned, v.known]).toEqual([500, 1200, 1000, 300, "2027-01-10", 1, 3]);
    expect(v.maturities.map((m) => m.on)).toEqual(["2027-01-08"]);
    expect(v.days[0].rows[0].on).toBe("2027-01-02");
  });
  it("통장 잔액을 모르면 예상 잔액도 모른다 (0 에서 시작하지 않는다). 현금만 모르면 통장에서 시작", () => {
    const v = outlookView({ ...o, bal: null }, "2027-01-05", "2027-01-31");
    expect(v.days.every((d) => d.balance === null)).toBe(true);
    expect([v.start, v.end, v.low]).toEqual([null, null, null]);
    expect(outlookView({ ...o, cash: null }, "2027-01-05", "2027-01-31").start).toBe(900);
  });
  it("뒤에서 시작하는 기간은 그 사이에 움직일 돈(지난 것 포함)을 먼저 셈한다", () => {
    const v = outlookView(o, "2027-01-08", "2027-02-28");
    expect(v.start).toBe(1200);
    expect(v.days.map((d) => [d.on, d.balance])).toEqual([["2027-01-10", 300], ["2027-02-01", 270]]);
    // 화면은 오늘부터 받아 와야 그 셈이 된다. 180일이 넘으면 고른 날부터만 받고 잔액은 모름
    expect(outlookFrom("2027-01-08", "2027-02-28", "2027-01-05")).toBe("2027-01-05");
    expect(outlookFrom("2027-01-05", "2027-02-28", "2027-01-05")).toBe("2027-01-05");
    expect(outlookFrom("2027-09-01", "2027-09-30", "2027-01-05")).toBe("2027-09-01");
    expect(outlookView({ ...o, from: "2027-01-08" }, "2027-01-08", "2027-02-28")).toMatchObject({ start: null, end: null, low: null });
    expect(outlookView({ ...o, from: "2027-01-05" }, "2027-01-09", "2027-02-28").maturities).toEqual([]);
  });
  it("지난 기간을 물으면 오늘부터만, 빈 날 보이기, 출처 고르기", () => {
    expect(outlookView(o, "2026-12-01", "2027-01-06").days.map((d) => d.on)).toEqual(["2027-01-05", "2027-01-06"]);
    expect(outlookView(o, "2027-01-05", "2027-01-07", { everyDay: true }).days.map((d) => d.balance)).toEqual([800, 1200, 1200]);
    expect(outlookView(o, "2027-01-05", "2027-01-31", { src: ["plan"] }).days.map((d) => d.on)).toEqual(["2027-01-06"]);
    // 사업자를 고르면 잔액은 모름: 가진 돈은 모든 사업자의 합뿐이라 한 사업자의 줄만 더하고 빼면 틀린 잔액이 된다
    const one = outlookView(o, "2027-01-05", "2027-01-31", { company: "c1" });
    expect(one).toMatchObject({ partial: true, start: null, end: null, low: null });
    expect(one.days.every((d) => d.balance === null)).toBe(true);
    expect(outlookView(o, "2027-01-05", "2027-01-31").partial).toBe(false);
  });
  it("늘어나기만 하면 「가장 적은 날」은 없다", () => {
    expect(outlookView({ today: "2027-01-05", bal: 0, cash: null, rows: [flow("promise", "2027-01-06", 5)] }, "2027-01-05", "2027-01-31").low).toBeNull();
  });
  it("경리일보의 앞으로 7일 나갈 돈", () => {
    const w = weekOut(rows, "2027-01-05");
    expect(w.rows.map((r) => [r.on, r.amount, r.late])).toEqual([["2027-01-02", 200, true], ["2027-01-06", 100, false], ["2027-01-10", 900, false]]);
    expect([w.total, w.lateTotal, w.inTotal]).toEqual([1200, 200, 500]);
    // 서버가 late 로 알려 준 줄(기준일이 지난 날짜일 때)도 「기한 지남」
    expect(weekOut([flow("bill", "2027-01-06", -10, { late: true })], "2027-01-05").rows[0].late).toBe(true);
  });
  it("줄이 나온 화면으로 가는 길", () => {
    expect(flowLink({ src: "vendor", id: null, url: "/purchases?purchase=x" })).toBe("/purchases?purchase=x");
    expect([moveTime("2027-01-05T00:10:00+00:00"), moveTime("2027-01-05T09:10:00+09:00"), moveTime(null), moveTime("13:05:00")]).toEqual(["09:10", "09:10", "", "13:05"]);
    expect([flowLink({ src: "plan", id: "p" }), flowLink({ src: "loan_due", id: "l" }), flowLink({ src: "vendor", id: "v" })]).toEqual([null, "/bank?tab=loan&loan=l", "/purchases?purchase=v"]);
  });
});

describe("계획 적기", () => {
  it("빠진 것을 말로 알린다", () => {
    expect(planProblems(emptyPlan("2027-01-05"))).toEqual(["무슨 돈인지 제목을 적어 주세요", "금액을 숫자로 적어 주세요"]);
    const f = { ...emptyPlan("2027-01-05"), title: "임차료", amount: "1,200,000" };
    expect(planProblems(f)).toEqual([]);
    expect(planPayload(f)).toMatchObject({ amount: 1200000, dir: "out", repeat: "none", until: null, grp: null });
    expect("id" in planPayload(f)).toBe(false);
    expect(planProblems({ ...f, repeat: "monthly", until: "2027-01-01" })).toHaveLength(1);
    expect(planProblems({ ...f, memo: "900101-1234567" })).toEqual(["주민등록번호는 적지 않아요"]);
    expect(planProblems({ ...f, on: "2027-02-30" })).toEqual(["날짜를 골라 주세요"]);
  });
  it("매달 되풀이: 없는 날은 말일로, 끝낼 날까지만 (비우면 1년)", () => {
    expect(planDates({ on: "2027-01-31", repeat: "monthly" }, "2027-01-01", "2027-04-30")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(planDates({ on: "2026-11-25", repeat: "monthly", until: "2027-01-31" }, "2027-01-01", "2027-03-31")).toEqual(["2027-01-25"]);
    expect(planDates({ on: "2027-01-10", repeat: "monthly" }, "2027-01-01", "2029-12-31")).toHaveLength(13);
    expect(planDates({ on: "2027-01-10", repeat: "none" }, "2027-01-11", "2027-03-31")).toEqual([]);
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
});
