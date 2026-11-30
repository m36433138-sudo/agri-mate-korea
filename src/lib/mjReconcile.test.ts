import { describe, expect, it } from "vitest";
import { kstDate, ledgerRecordLine, mergeDefault, paymentsMissingInLedger, previewSync, type OpenAppReceivable } from "./mjReconcile";

const rec = (o: Partial<OpenAppReceivable>): OpenAppReceivable => ({
  id: "r", customer_id: "c1", source_type: "manual", amount: 0, paid_amount: 0, created_at: "2026-11-30T01:00:00Z", notes: null, payments: [], ...o,
});

describe("천년경영 미수 맞추기", () => {
  it("한국 날짜로 본다 (밤 11시 등록은 그날)", () => {
    expect(kstDate("2026-11-26T14:30:00Z")).toBe("2026-11-26");
    expect(kstDate("2026-11-26T15:30:00Z")).toBe("2026-11-27");
  });

  it("합칠지 기본값: 옮겨 적은 잔액·기준일 전은 합치고, 기준일 뒤·기표 안 된 수리는 둔다", () => {
    expect(mergeDefault(rec({ amount: 10662000 }), "2026-11-26", 10662000)).toMatchObject({ merge: true });
    expect(mergeDefault(rec({ amount: 10662000 }), "2026-11-26", 10662000).reason).toContain("옮겨 적은");
    expect(mergeDefault(rec({ source_type: "parts", amount: 120800, created_at: "2026-11-20T03:00:00Z" }), "2026-11-26", 74028300)).toMatchObject({ merge: true });
    expect(mergeDefault(rec({ source_type: "repair", amount: 85000, created_at: "2026-11-28T03:00:00Z" }), "2026-11-26", 0)).toMatchObject({ merge: false });
    expect(mergeDefault(rec({ source_type: "repair", amount: 85000, created_at: "2026-11-20T03:00:00Z", posted: false }), "2026-11-26", 500000))
      .toMatchObject({ merge: false });
    expect(mergeDefault(rec({ amount: 500000 }), "2026-11-26", 10662000)).toMatchObject({ merge: false });
  });

  it("천년경영에 안 보이는 앱 입금: 같은 고객·같은 금액·7일 안이면 들어간 것", () => {
    const app = [
      { id: "p1", customer_id: "c1", amount: 7000000, paid_date: "2026-11-30" },
      { id: "p2", customer_id: "c2", amount: 1360000, paid_date: "2026-11-30" },
      { id: "p3", customer_id: "c1", amount: 7000000, paid_date: "2026-12-02" }, // 같은 금액 두 번 — 원장엔 한 번뿐
      { id: "p4", customer_id: "c1", amount: 50000, paid_date: "2026-12-10" }, // 기준일 뒤 → 아직 볼 수 없음
      { id: "p5", customer_id: "c1", amount: 90000, paid_date: "2026-11-01" }, // 지난번 맞춘 기준일 전
    ];
    const ledger = [{ customer_id: "c1", entry_date: "2026-12-01", paid_amount: 7000000 }, { customer_id: "c2", entry_date: "2026-11-28", paid_amount: 1360000 }];
    expect(paymentsMissingInLedger(app, ledger, "2026-11-26", "2026-12-05").map((p) => p.id)).toEqual(["p3"]);
    expect(paymentsMissingInLedger(app, ledger, null, "2026-12-05").map((p) => p.id)).toEqual(["p5", "p3"]);
  });

  it("미리보기: 옮겨 적은 미수금을 합치면 두 번 세던 돈이 천년경영 잔액 − 그 뒤 입금이 된다", () => {
    const balances = new Map([["c1", 10662000], ["c2", 74028300], ["c3", -500000]]);
    const merging = [rec({ id: "m1", amount: 10662000, paid_amount: 7000000, payments: [{ amount: 7000000, paid_date: "2026-11-30" }] })];
    const rows = previewSync(balances, [], merging, "2026-11-26", new Map([["c1", "이용남"]]));
    expect(rows.find((r) => r.customer_id === "c1")).toMatchObject({ name: "이용남", before: 3662000, after: 3662000 });
    expect(rows.find((r) => r.customer_id === "c2")).toMatchObject({ before: 0, after: 74028300 });
    expect(rows.find((r) => r.customer_id === "c3")).toBeUndefined(); // 선수금만 있고 앱 건 없음
    const again = previewSync(new Map([["c1", 3662000]]), [{ id: "l1", customer_id: "c1", amount: 10662000, paid_amount: 7000000, is_paid: false, payments: [{ amount: 7000000, paid_date: "2026-11-30" }] }], [], "2026-11-30", new Map());
    expect(again[0]).toMatchObject({ before: 3662000, after: 3662000 });
  });

  it("천년경영 미수 건 설명", () => {
    expect(ledgerRecordLine({ mj_balance: 10662000, finance_payments: [{ amount: 7000000, paid_date: "2026-11-30" }] }, "2026-11-26"))
      .toBe("천년경영 잔액 10,662,000원 (11-26 원장 기준) · 그 뒤 앱 입금 7,000,000원");
    expect(ledgerRecordLine({ mj_balance: 0, finance_payments: [] }, null)).toBe("천년경영 잔액 0원");
  });
});
