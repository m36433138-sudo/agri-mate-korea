import { describe, expect, it } from "vitest";
import { addDays, dailyView, emptyPlan, moveSummary, outlookView, planDates, planPayload, planProblems, staleText, weekOut, type FundDaily, type OutlookRow } from "./funds";

const acct = (id: string, o: Partial<FundDaily["accounts"][number]> = {}) => ({ id, company_id: "c1", company_name: "법인가(주)", branch: "장흥", nickname: `통장${id}`, bank_name: "은행가", masked: "***-**-1234", prev: 1000, in: 300, out: 100, balance: 1200, last_tx_on: "2027-01-04", ...o });
const daily = (o: Partial<FundDaily> = {}): FundDaily => ({
  on: "2027-01-05", today: "2027-01-05", accounts: [acct("a"), acct("b", { company_id: "c2", branch: null, prev: 50, in: 0, out: 0, balance: 50, last_tx_on: "2026-12-20" })],
  cash: [{ branch: "장흥", opening_date: "2026-12-01", prev: 10, in: 5, out: 3, balance: 12 }, { branch: "강진", opening_date: null, prev: 0, in: 0, out: 0, balance: 0 }],
  moves: [{ src: "bank", id: "t1", account_id: "a", where: "통장a", at: "09:10", dir: "in", amount: 300, party: "고객가", memo: null, what: null }, { src: "bank", id: "t2", account_id: "a", where: "통장a", at: "11:00", dir: "out", amount: 60, party: "업체가", memo: null, what: "거래처 대금" },
    { src: "bank", id: "t3", account_id: "a", where: "통장a", at: "13:00", dir: "out", amount: 40, party: "업체가", memo: null, what: "거래처 대금" }, { src: "cash", id: "e1", where: "장흥 현금", branch: "장흥", at: null, dir: "out", amount: 3, party: null, memo: "택배", what: "운반비" }],
  hidden: 1, bills: [{ id: "b1", branch: "장흥", bill_no: "가1234", sale_month: "2026-11-01", due_on: "2027-02-10", remaining: 700 }, { id: "b2", branch: "강진", bill_no: null, sale_month: null, due_on: null, remaining: 300 }],
  loans: [{ id: "l1", name: "운영자금", lender: "은행가", company_id: "c1", balance: 5000, maturity_date: "2027-06-30" }], ...o,
});

describe("경리일보", () => {
  it("통장과 현금을 더하고, 출납부를 시작하지 않은 지점은 0 으로 치지 않고 따로 알린다", () => {
    const v = dailyView(daily());
    expect(v.bank).toEqual({ prev: 1050, in: 300, out: 100, balance: 1250 });
    expect(v.cashSum).toEqual({ prev: 10, in: 5, out: 3, balance: 12 });
    expect(v.cashUnknown).toEqual(["강진"]);
    expect(v.total.balance).toBe(1262);
    expect(v.total.prev + v.total.in - v.total.out).toBe(v.total.balance);
    expect(v.broken).toEqual([]);
    expect([v.moveIn, v.moveOut, v.billSum, v.loanSum]).toEqual([300, 103, 1000, 5000]);
  });
  it("마지막 거래가 7일 넘게 전이면 오래된 잔액이라고 알린다", () => {
    const v = dailyView(daily());
    expect(v.stale).toEqual([{ nickname: "통장b", last: "2026-12-20", days: 16 }]);
    expect(staleText(v)).toContain("12.20");
    expect(staleText(dailyView(daily({ accounts: [acct("a")] })))).toBeNull();
    expect(staleText(dailyView(daily({ accounts: [acct("a", { last_tx_on: null })] })))).toContain("들어온 거래가 없어요");
  });
  it("사업자·지점을 고르면 그 통장과 그 통장의 줄만 남는다", () => {
    const v = dailyView(daily(), { company: "c2" });
    expect(v.accounts.map((a) => a.id)).toEqual(["b"]);
    expect(v.moves.filter((m) => m.src === "bank")).toEqual([]);
    expect(v.loans).toEqual([]);
    const g = dailyView(daily(), { branch: "강진" });
    expect([g.accounts.length, g.cash.map((c) => c.branch), g.cashSum, g.billSum]).toEqual([0, ["강진"], null, 300]);
    expect(dailyView(daily(), { branch: "none" }).accounts.map((a) => a.id)).toEqual(["b"]);
  });
  it("권한이 없어 못 본 어음·대출은 0 이 아니라 null", () => {
    const v = dailyView(daily({ bills: null, loans: null }));
    expect([v.billSum, v.loanSum]).toEqual([null, null]);
  });
  it("전일 + 입금 − 출금이 당일과 다르면 그 통장을 짚는다", () => {
    expect(dailyView(daily({ accounts: [acct("a", { balance: 1 })] })).broken).toEqual(["통장a"]);
  });
  it("요약용은 같은 곳·같은 상대를 한 줄로", () => {
    const s = moveSummary(daily().moves);
    expect(s.map((x) => [x.dir, x.party, x.n, x.amount])).toEqual([["in", "고객가", 1, 300], ["out", "업체가", 2, 100], ["out", "운반비", 1, 3]]);
  });
});

const row = (kind: OutlookRow["kind"], on: string, amt: number, title = kind): OutlookRow => ({ kind, on, amt, title, url: null });
describe("자금계획 (예상)", () => {
  const rows = [row("vendor", "2027-01-02", -200), row("promise", "2027-01-06", 500), row("plan", "2027-01-06", -100), row("bill", "2027-01-10", -900), row("maturity", "2027-01-08", -5000), row("interest", "2027-02-01", -30)];
  const o = { today: "2027-01-05", balance: 1000, rows };
  it("지난 나갈 돈은 오늘로, 만기 원금은 잔액에서 빼지 않고 따로", () => {
    const v = outlookView(o, "2027-01-05", "2027-01-31");
    expect(v.days.map((d) => [d.on, d.in, d.out, d.balance, d.late])).toEqual([["2027-01-05", 0, 200, 800, 1], ["2027-01-06", 500, 100, 1200, 0], ["2027-01-10", 0, 900, 300, 0]]);
    expect([v.in, v.out, v.start, v.end, v.low?.on, v.planned, v.known]).toEqual([500, 1200, 1000, 300, "2027-01-10", 1, 3]);
    expect(v.maturities.map((m) => m.on)).toEqual(["2027-01-08"]);
    expect(v.days[0].rows[0].on).toBe("2027-01-02");
  });
  it("오늘 잔액을 모르면 예상 잔액도 모른다 (0 에서 시작하지 않는다)", () => {
    const v = outlookView({ ...o, balance: null }, "2027-01-05", "2027-01-31");
    expect(v.days.every((d) => d.balance === null)).toBe(true);
    expect([v.start, v.end, v.low]).toEqual([null, null, null]);
  });
  it("뒤에서 시작하는 기간은 그 사이에 움직일 돈을 먼저 셈한다", () => {
    const v = outlookView(o, "2027-01-08", "2027-02-28");
    expect(v.start).toBe(1200);
    expect(v.days.map((d) => [d.on, d.balance])).toEqual([["2027-01-10", 300], ["2027-02-01", 270]]);
  });
  it("지난 기간을 물으면 오늘부터만 보인다", () => {
    expect(outlookView(o, "2026-12-01", "2027-01-06").days.map((d) => d.on)).toEqual(["2027-01-05", "2027-01-06"]);
  });
  it("빈 날도 보이기, 종류 고르기", () => {
    expect(outlookView(o, "2027-01-05", "2027-01-07", { everyDay: true }).days.map((d) => d.balance)).toEqual([800, 1200, 1200]);
    expect(outlookView(o, "2027-01-05", "2027-01-31", { kinds: ["plan"] }).days.map((d) => d.on)).toEqual(["2027-01-06"]);
  });
  it("경리일보의 앞으로 7일 나갈 돈", () => {
    const w = weekOut(o, "2027-01-05");
    expect(w.rows.map((r) => [r.on, r.amt, r.late])).toEqual([["2027-01-02", -200, true], ["2027-01-06", -100, false], ["2027-01-10", -900, false]]);
    expect(w.total).toBe(1200);
  });
});

describe("계획 적기", () => {
  it("빠진 것을 말로 알린다", () => {
    expect(planProblems(emptyPlan("2027-01-05"))).toEqual(["무슨 돈인지 제목을 적어 주세요", "금액을 숫자로 적어 주세요"]);
    const f = { ...emptyPlan("2027-01-05"), title: "임차료", amount: "1,200,000" };
    expect(planProblems(f)).toEqual([]);
    expect(planPayload(f)).toMatchObject({ amount: 1200000, dir: "out", repeat: "none", until: null, grp: null });
    expect(planProblems({ ...f, repeat: "monthly", until: "2027-01-01" })).toHaveLength(1);
    expect(planProblems({ ...f, memo: "900101-1234567" })).toEqual(["주민등록번호는 적지 않아요"]);
    expect(planProblems({ ...f, on: "2027-02-30" })).toEqual(["날짜를 골라 주세요"]);
  });
  it("매달 되풀이: 없는 날은 말일로, 끝낼 날까지만", () => {
    expect(planDates({ on: "2027-01-31", repeat: "monthly" }, "2027-01-01", "2027-04-30")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(planDates({ on: "2026-11-25", repeat: "monthly", until: "2027-01-31" }, "2027-01-01", "2027-03-31")).toEqual(["2027-01-25"]);
    expect(planDates({ on: "2027-01-10", repeat: "none" }, "2027-01-11", "2027-03-31")).toEqual([]);
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
});
