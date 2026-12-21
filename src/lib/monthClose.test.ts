import { describe, expect, it } from "vitest";
import {
  addDays, checkCount, closeMonths, closeProblem, closeRange, closedLabel, isClosedDate, isClosedError, logLine, monthEnd,
  readTotals, reopenProblem, reopenTarget,
} from "./monthClose";

const S = { switch_date: "2026-12-01", closed_through: null as string | null };

describe("monthEnd / addDays", () => {
  it("handles month lengths and leap years", () => {
    expect(monthEnd("2026-12")).toBe("2026-12-31");
    expect(monthEnd("2027-02")).toBe("2027-02-28");
    expect(monthEnd("2028-02")).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });
});

describe("isClosedDate", () => {
  it("is closed only between the switch date and the close date", () => {
    const s = { ...S, closed_through: "2026-12-31" };
    expect(isClosedDate("2026-12-15", s)).toBe(true);
    expect(isClosedDate("2026-12-31", s)).toBe(true);
    expect(isClosedDate("2027-01-01", s)).toBe(false);
    expect(isClosedDate("2026-11-30", s)).toBe(false); // 천년경영 기간은 앱이 막지 않음
    expect(isClosedDate("2026-12-15", S)).toBe(false);
    expect(isClosedDate(null, s)).toBe(false);
    expect(isClosedDate("2026-12-15T10:00:00", s)).toBe(true);
  });
});

describe("closeMonths", () => {
  it("lists months newest first with the running month not closable", () => {
    const m = closeMonths(S, "2026-12-20");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ ym: "2026-12", from: "2026-12-01", to: "2026-12-31", status: "running", canClose: false, canReopen: false });
  });
  it("marks finished months open, closed or partial", () => {
    const m = closeMonths({ ...S, closed_through: "2027-01-15" }, "2027-03-02");
    expect(m.map((x) => [x.ym, x.status, x.canClose, x.canReopen])).toEqual([
      ["2027-03", "running", false, false],
      ["2027-02", "open", true, false],
      ["2027-01", "partial", true, true],
      ["2026-12", "closed", false, true],
    ]);
  });
  it("starts the first month at the switch date", () => {
    const m = closeMonths({ switch_date: "2026-12-10", closed_through: null }, "2027-01-05");
    expect(m[1]).toMatchObject({ ym: "2026-12", from: "2026-12-10", status: "open", canClose: true });
  });
  it("ignores a close date before the switch date", () => {
    const m = closeMonths({ ...S, closed_through: "2026-11-30" }, "2027-01-05");
    expect(m[1].status).toBe("open");
  });
  it("returns nothing before the ledger starts", () => {
    expect(closeMonths(S, "2026-11-20")).toEqual([]);
  });
});

describe("closeRange / reopenTarget", () => {
  it("closes from the day after the current close date", () => {
    expect(closeRange(S, "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(closeRange({ ...S, closed_through: "2026-12-31" }, "2027-02-28")).toEqual({ from: "2027-01-01", to: "2027-02-28" });
  });
  it("reopens to the day before the month, or everything for the first month", () => {
    expect(reopenTarget({ from: "2027-01-01" }, S)).toBe("2026-12-31");
    expect(reopenTarget({ from: "2026-12-01" }, S)).toBeNull();
  });
});

describe("closeProblem / reopenProblem", () => {
  it("allows only past dates after the switch date and after the current close", () => {
    expect(closeProblem(S, "2026-12-31", "2027-01-01")).toBeNull();
    expect(closeProblem(S, "2026-12-31", "2026-12-31")).toBe("마감은 어제 날짜까지만 할 수 있어요");
    expect(closeProblem(S, "2026-11-30", "2027-01-01")).toContain("장부 시작일");
    expect(closeProblem({ ...S, closed_through: "2026-12-31" }, "2026-12-20", "2027-01-05")).toBe("이미 그 날짜까지 마감돼 있어요");
  });
  it("needs a reason to reopen", () => {
    expect(reopenProblem(" ")).not.toBeNull();
    expect(reopenProblem("입금 날짜 틀림")).toBeNull();
  });
});

describe("labels", () => {
  it("describes the close state and log lines", () => {
    expect(closedLabel(S)).toBe("아직 마감한 기간이 없어요");
    expect(closedLabel({ ...S, closed_through: "2026-12-31" })).toBe("2026년 12월 31일까지 마감돼 있어요");
    expect(logLine({ action: "close", through_before: null, through_after: "2026-12-31" })).toBe("2026년 12월 31일까지 마감");
    expect(logLine({ action: "reopen", through_before: "2027-01-31", through_after: "2026-12-31" })).toBe("2027년 1월 1일부터 다시 열기");
    expect(logLine({ action: "reopen", through_before: "2026-12-31", through_after: null })).toContain("모두 다시 열기");
  });
  it("recognises the database refusal", () => {
    expect(isClosedError("2026년 12월 5일은 마감한 기간이에요(2026년 12월 31일까지 마감). …")).toBe(true);
    expect(isClosedError("다른 오류")).toBe(false);
  });
});

describe("readTotals / checkCount", () => {
  it("reads jsonb totals defensively", () => {
    const t = readTotals({ from: "2026-12-01", to: "2026-12-31", sales: { n: 3, total: "1000", vat: 90 }, received: 500 });
    expect(t?.sales).toEqual({ n: 3, total: 1000, vat: 90 });
    expect(t?.received).toBe(500);
    expect(t?.purchases).toEqual({ n: 0, total: 0, vat: 0 });
    expect(readTotals(null)).toBeNull();
  });
  it("sums the checks", () => {
    expect(checkCount({ deposits_pending: 1, onsite_unrecorded: 2, purchases_no_invoice: 0, expenses_no_vat: 3, receipts_waiting: 0 })).toBe(6);
    expect(checkCount({ deposits_pending: 1, onsite_unrecorded: 0, purchases_no_invoice: 0, expenses_no_vat: 0, receipts_waiting: 0, bank_out_pending: 4 })).toBe(5);
    expect(checkCount(null)).toBe(0);
  });
});
