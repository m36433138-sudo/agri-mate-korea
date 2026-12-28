import { describe, expect, it } from "vitest";
import { bankQuiet, blockedList, boardSummary, flowView, notices, payableTotal, peopleLoad, salesRows, salesTotal, versus, type BoardRow, type FlowRow, type Overview } from "./management";

const today = "2026-12-28";
const empty: Overview = { today, admin: false, switch_date: "2026-12-01", sales: null, flow: [], stock: { machines: null, parts: null }, off_today: [], due: { late: 0, today: 0, week: 0, items: [] } };
const won = (n: number) => `${n}원`;
const row = (x: Partial<BoardRow>): BoardRow => ({ id: Math.random().toString(), branch: "장흥", label: null, in: null, start: null, done: null, out: null, name: "고객가", machine: "트랙터", tech: null, at: today, ...x });
const flow = (kind: FlowRow["kind"], on: string, amt: number): FlowRow => ({ kind, title: "대출 만기 · 농협", on, amt, url: "/x" });

describe("매출 견주기", () => {
  const span = (m: number, r: number, p: number, to: string) => ({ from: to, to, machine: { n: 1, amt: m }, repair: { n: 2, amt: r }, part: { n: 3, amt: p } });
  const sales = { cur: span(100, 20, 5, "2026-12-28"), prev: span(50, 25, 5, "2026-11-28"), year: span(80, 0, 0, "2025-12-28"), months: [], since: { machine: "2020-01-01", repair: "2026-01-05", part: "2026-11-01" }, slip: { n: 0, amt: 0 } };
  it("기록이 없던 때와는 견주지 않는다 (0원이 아니라 모르는 것)", () => {
    expect(versus(10, 0, null, "2025-01-01")).toBeNull();
    expect(versus(10, 0, "2026-01-01", "2025-12-28")).toBeNull();
    expect(versus(10, 0, "2025-01-01", "2025-12-28")).toEqual({ diff: 10, pct: null });
    const r = salesRows(sales);
    expect(r.map((x) => x.year)).toEqual([{ diff: 20, pct: 25 }, null, null]);
    expect(r[1].prev).toEqual({ diff: -5, pct: -20 });
  });
  it("합계는 셋 다 기록이 있을 때만 견준다", () => {
    const t = salesTotal(sales);
    expect(t).toMatchObject({ amt: 125, prevAmt: 80, prev: { diff: 45, pct: 56 }, year: null });
  });
});

describe("앞으로의 통장", () => {
  const rows = [flow("vendor", "2026-12-20", -30), flow("promise", "2027-01-10", 100), flow("bill", "2027-02-10", -200), flow("maturity", "2027-01-20", -9999), flow("promise", "2027-06-01", 5000)];
  it("지난 나갈 돈은 오늘, 만기 원금은 따로, 60일 뒤는 안 센다", () => {
    const v = flowView(50, rows, today);
    expect(v.points).toHaveLength(61);
    expect(v.points[0]).toEqual({ on: today, balance: 20 });
    expect(v.sums).toEqual([{ days: 30, in: 100, out: 30, end: 120 }, { days: 60, in: 100, out: 230, end: -80 }]);
    expect(v.low).toEqual({ on: "2027-02-10", balance: -80 });
    expect(v.maturities).toHaveLength(1);
  });
  it("모자랄 날이 맨 위 볼 것으로 올라온다", () => {
    const n = notices({ ...empty, bank: { balance: 50, n: 1, last_at: today, gaps: 1, out_n: 0, out_amt: 0, in_n: 0, accounts: [] }, flow: rows }, won);
    expect(n.map((x) => x.key)).toEqual(["low", "loan-/x", "gap"]);
    expect(n[0]).toMatchObject({ text: "2월 10일쯤 통장이 모자랄 수 있어요", sub: "가장 적은 날 -80원 (예상)" });
  });
  it("통장이 없으면 흐름도 볼 것도 없다", () => {
    expect(notices(empty, won)).toEqual([]);
    expect(notices({ ...empty, bank: { balance: 0, n: 0, last_at: null, gaps: 0, out_n: 0, out_amt: 0, in_n: 0, accounts: [] }, flow: [flow("vendor", today, -10)] }, won)).toEqual([]);
  });
});

describe("일", () => {
  it("단계마다 세고, 그 단계에 2주 넘게 머문 것만 오래된 일 (보류는 빼고)", () => {
    const s = boardSummary([row({ in: "2026-12-20" }), row({ in: "2026-10-01", start: "2026-12-01" }), row({ in: "2026-10-01", start: "2026-10-02", done: "2026-12-26" }), row({ in: "2026-01-01", label: "보류" }), row({ at: "2026-12-10" })], today);
    expect(s.total).toBe(5);
    expect(s.stages.reduce((n, x) => n + x.n, 0)).toBe(5);
    expect(s.stale.map((x) => x.days)).toEqual([27, 18]);
  });
  it("같이 하는 일은 각자, 담당 없는 일은 맨 아래", () => {
    const p = peopleLoad({ board: [row({ tech: "직원A, 직원B", start: today }), row({ tech: "직원A", done: today }), row({})], visits: { open: [{ id: "v", name: null, status: "대기", on: null, tech: "직원B" }, { id: "w", name: null, status: "보류", on: null, tech: "직원B" }], need: 0 }, done_by: [{ tech: "직원A", n: 4 }], off_today: ["직원B"] });
    expect(p.map((x) => [x.name, x.board, x.visits, x.done, x.off])).toEqual([["직원B", 1, 1, 0, true], ["직원A", 1, 0, 4, false], [p[2].name, 1, 0, 0, false]]);
  });
});

describe("막힌 것", () => {
  const checks = { deposits_pending: 0, onsite_unrecorded: 2, purchases_no_invoice: 1, expenses_no_vat: 0, receipts_waiting: 0, bank_out_pending: 3 };
  it("월마감에서 세는 것과, 끝났는데 안 닫은 달", () => {
    const o = { ...empty, close: { switch_date: "2026-11-01", closed_through: null, checks } };
    const b = blockedList(o);
    expect(b.reduce((n, x) => n + (x.unit === "건" ? x.n : 0), 0)).toBe(6);
    expect(b.find((x) => x.key === "close")).toMatchObject({ n: 1, unit: "달" });
    // 지난달은 15일까지 정리하는 때
    expect(blockedList({ ...o, today: "2026-12-10" }).some((x) => x.key === "close")).toBe(false);
  });
  it("세무 권한이 없어도 수리 기록 없는 방문은 보인다", () => {
    expect(blockedList({ ...empty, visits: { open: [], need: 2 } }).map((x) => x.key)).toEqual(["onsite_unrecorded"]);
  });
});

describe("머리 숫자", () => {
  it("권한이 없으면 0원이 아니라 없음", () => {
    expect(payableTotal(empty)).toBeNull();
    expect(payableTotal({ ...empty, yanmar: { bills: 10, bills_n: 1, bills_late: 0, cash: [{ branch: "장흥", month: "2026-11-01", on: today, amt: 5 }] } })).toBe(15);
  });
  it("통장이 며칠째 조용하면 알려 준다", () => {
    const bank = (last_at: string | null) => ({ ...empty, bank: { balance: 1, n: 1, last_at, gaps: 0, out_n: 0, out_amt: 0, in_n: 0, accounts: [] } });
    expect(bankQuiet(bank("2026-12-26"))).toBeNull();
    expect(bankQuiet(bank("2026-12-18"))).toBe(10);
    expect(bankQuiet(bank(null))).toBeNull();
  });
});
