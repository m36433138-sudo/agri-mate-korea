import { describe, expect, it } from "vitest";
import { fsStatus, isFirstServiceTarget, isLate, sortRows, visitFor, type FsMachine } from "./firstService";

const m = (over: Partial<FsMachine> = {}): FsMachine => ({
  id: "m1", model_name: "YT5113A", serial_number: "YT-1", classification: "농업용트랙터", machine_type: "새기계", manufacturer: "얀마",
  sale_date: "2026-05-01", customer_id: "c1", customers: { id: "c1", name: "김영수", phone: "010-1", address: "장흥읍 1", branch: "강진" }, ...over,
});

describe("50시간 A/S", () => {
  it("새 얀마 트랙터·콤바인을 판 것만 대상", () => {
    expect(isFirstServiceTarget(m())).toBe(true);
    expect(isFirstServiceTarget(m({ classification: "콤바인" }))).toBe(true);
    expect(isFirstServiceTarget(m({ classification: "이앙기" }))).toBe(false);
    expect(isFirstServiceTarget(m({ machine_type: "중고기계" }))).toBe(false);
    expect(isFirstServiceTarget(m({ manufacturer: "존디어" }))).toBe(false);
    expect(isFirstServiceTarget(m({ sale_date: null }))).toBe(false);
  });
  it("상태: 해당없음 > 받음(YCMS 여부) > 출장 잡힘 > 안 받음", () => {
    const base = { skipped: false, done_on: null, ycms_done: false, onsite_visit_id: null };
    expect(fsStatus(null)).toBe("todo");
    expect(fsStatus({ ...base, onsite_visit_id: "v1" })).toBe("scheduled");
    expect(fsStatus({ ...base, done_on: "2026-06-01" })).toBe("ycms");
    expect(fsStatus({ ...base, done_on: "2026-06-01", ycms_done: true })).toBe("done");
    expect(fsStatus({ ...base, done_on: "2026-06-01", skipped: true })).toBe("skip");
  });
  it("판 지 60일 넘게 안 받으면 늦음, 늦은 것부터", () => {
    expect(isLate("todo", "2026-05-01", "2026-11-29")).toBe(true);
    expect(isLate("todo", "2026-11-01", "2026-11-29")).toBe(false);
    expect(isLate("scheduled", "2026-05-01", "2026-11-29")).toBe(false);
    const rows = sortRows([
      { id: "a", status: "done" as const, late: false, sale_date: "2026-01-01" },
      { id: "b", status: "todo" as const, late: false, sale_date: "2026-11-01" },
      { id: "c", status: "todo" as const, late: true, sale_date: "2026-03-01" },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["c", "b", "a"]);
  });
  it("출장 잡기는 방문수리 50시간 A/S로", () => {
    expect(visitFor(m())).toMatchObject({ status: "대기", category: "50시간 A/S", branch: "강진", customer_name: "김영수", machine: "트랙터", model: "YT5113A", detail: "50시간 A/S · 판매 2026-05-01 · 제조번호 YT-1" });
  });
});
