import { describe, expect, it } from "vitest";
import { addMonths, evaluatePromises, monthSummary, nextPromise, payEvents, quickDates, splitPromise, type PaymentPromise } from "./promises";

const p = (o: Partial<PaymentPromise>): PaymentPromise => ({
  id: "x", customer_id: "c1", promised_on: "2026-12-15", amount: 1000000, note: null, status: "open", made_on: "2026-12-01", created_by_name: "안정미", ...o,
});

describe("입금 약속", () => {
  it("입금 = 원장 기준일까지 천년경영 입금 + 그 뒤 앱 입금 (겹치지 않게)", () => {
    const ev = payEvents(
      [{ customer_id: "c1", entry_date: "2026-12-05", paid_amount: 300000 }, { customer_id: "c1", entry_date: "2026-12-12", paid_amount: 900000 }, { customer_id: null, entry_date: "2026-12-01", paid_amount: 5 }],
      [{ customer_id: "c1", paid_date: "2026-12-05", amount: 300000 }, { customer_id: "c1", paid_date: "2026-12-11", amount: 200000 }],
      "2026-12-10",
    );
    expect(ev).toEqual([{ customer_id: "c1", date: "2026-12-05", amount: 300000 }, { customer_id: "c1", date: "2026-12-11", amount: 200000, at: null }]);
  });

  it("약속일이 이른 것부터 채우고, 약속 받기 전 입금은 세지 않는다", () => {
    const promises = [
      p({ id: "a", promised_on: "2026-12-10", amount: 500000 }),
      p({ id: "b", promised_on: "2027-01-10", amount: 500000 }),
      p({ id: "c", promised_on: "2026-12-20", amount: 300000, made_on: "2026-12-15" }),
      p({ id: "d", promised_on: "2026-12-05", amount: 100000, status: "cancelled" }),
    ];
    const pays = [
      { customer_id: "c1", date: "2026-11-20", amount: 999999 }, // 약속 전
      { customer_id: "c1", date: "2026-12-08", amount: 600000 }, // a 다 채우고 b에 100,000
      { customer_id: "c1", date: "2026-12-16", amount: 300000 }, // c는 12-15에 받은 약속이라 c가 먼저 (약속일 12-20 < 01-10)
    ];
    const v = Object.fromEntries(evaluatePromises(promises, pays, "2026-12-18", "2026-12-17").map((x) => [x.id, x]));
    expect(v.a).toMatchObject({ received: 500000, state: "kept", doneOn: "2026-12-08" });
    expect(v.c).toMatchObject({ received: 300000, state: "kept" });
    expect(v.b).toMatchObject({ received: 100000, state: "upcoming" });
    expect(v.d).toMatchObject({ received: 0, state: "cancelled" });
  });

  it("지난 약속: 늦게 받음·일부·못 받음, 원장이 약속일까지 안 왔으면 「원장 확인 전」", () => {
    const promises = [p({ id: "late", promised_on: "2026-12-05" }), p({ id: "part", customer_id: "c2", promised_on: "2026-12-05" }), p({ id: "miss", customer_id: "c3", promised_on: "2026-12-05" }), p({ id: "unk", customer_id: "c4", promised_on: "2026-12-15" })];
    const pays = [{ customer_id: "c1", date: "2026-12-07", amount: 1000000 }, { customer_id: "c2", date: "2026-12-03", amount: 400000 }];
    const v = Object.fromEntries(evaluatePromises(promises, pays, "2026-12-20", "2026-12-10").map((x) => [x.id, x.state]));
    expect(v).toEqual({ late: "late", part: "partial", miss: "missed", unk: "unknown" });
  });

  it("약속 적는 날 그 전에 받은 돈은 약속을 채우지 않는다", () => {
    const promises = [p({ id: "a", made_on: "2026-11-30", promised_on: "2026-12-15", amount: 2000000, created_at: "2026-11-30T05:00:00Z" }),
      p({ id: "b", customer_id: "c2", made_on: "2026-11-30", promised_on: "2026-11-30", amount: 300000 }),
      p({ id: "c", customer_id: "c3", made_on: "2026-11-30", promised_on: "2026-12-15", amount: 300000 })];
    const pays = [
      { customer_id: "c1", date: "2026-11-30", amount: 7000000, at: "2026-11-30T02:00:00Z" }, // 약속 전에 받은 돈
      { customer_id: "c1", date: "2026-11-30", amount: 500000, at: "2026-11-30T06:00:00Z" }, // 약속 뒤
      { customer_id: "c2", date: "2026-11-30", amount: 300000 }, // 오늘 준다던 약속 → 원장 입금도 센다
      { customer_id: "c3", date: "2026-11-30", amount: 300000 }, // 시각 없는 같은 날 입금 → 안 센다
    ];
    const v = Object.fromEntries(evaluatePromises(promises, pays, "2026-12-01", "2026-11-30").map((x) => [x.id, x]));
    expect(v.a.received).toBe(500000);
    expect(v.b.state).toBe("kept");
    expect(v.c.received).toBe(0);
    expect(payEvents([], [{ customer_id: "c1", paid_date: "2026-12-01", amount: 5, created_at: "2026-12-01T01:00:00Z" }], "2026-11-30")[0].at).toBe("2026-12-01T01:00:00Z");
  });

  it("이달 합계와 다음 약속", () => {
    const views = evaluatePromises([p({ id: "a", promised_on: "2026-12-10", amount: 500000 }), p({ id: "b", promised_on: "2026-12-28", amount: 700000 }), p({ id: "c", promised_on: "2027-01-10" })],
      [{ customer_id: "c1", date: "2026-12-09", amount: 800000 }], "2026-12-20", "2026-12-19");
    expect(monthSummary(views, "2026-12")).toEqual({ count: 2, promised: 1200000, received: 800000, remaining: 400000, missed: 0, upcoming: 1 });
    expect(nextPromise(views, "c1")?.id).toBe("b");
  });

  it("나눠 주기: 같은 날짜로 매달, 천 원 단위, 남는 돈은 마지막", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-30", 2)).toBe("2027-01-30");
    expect(splitPromise(10000000, 3, "2026-12-31")).toEqual([
      { promised_on: "2026-12-31", amount: 3333000 }, { promised_on: "2027-01-31", amount: 3333000 }, { promised_on: "2027-02-28", amount: 3334000 },
    ]);
    expect(splitPromise(3662000, 1, "2026-12-15")).toEqual([{ promised_on: "2026-12-15", amount: 3662000 }]);
    expect(quickDates("2026-11-30").map((d) => d.date)).toEqual(["2026-12-07", "2026-11-30", "2026-12-10", "2026-12-31"]);
  });
});
