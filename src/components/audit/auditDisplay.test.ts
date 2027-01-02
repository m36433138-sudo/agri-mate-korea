import { describe, expect, it, vi } from "vitest";
import type { AuditEntry } from "@/lib/audit";
import { auditDisplay, recordedStock } from "./auditDisplay";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const base: AuditEntry = {
  id: 1,
  table_name: "inventory",
  action: "수정",
  user_id: null,
  row_id: "demo",
  at: "2027-01-01T00:00:00Z",
  changed: null,
};

describe("관리자 변경 기록", () => {
  it("수량과 선반을 함께 바꾸면 수량 전후와 감소량을 먼저 표시한다", () => {
    const entry = { ...base, changed: { location_main: ["A-1", "A-2"], quantity: [20, 7] } };
    expect(auditDisplay(entry)).toEqual([
      { label: "수량", before: "20", after: "7", delta: -13 },
      { label: "위치", before: "A-1", after: "A-2" },
    ]);
  });
  it("빈칸을 0개로 취급하지 않는다", () => {
    expect(auditDisplay({ ...base, changed: { quantity: [null, 5] } })[0].delta).toBeUndefined();
    expect(auditDisplay({ ...base, changed: { quantity: [0, 5] } })[0].delta).toBe(5);
  });
  it("삭제된 품목은 원래 정보가 제목이 되고 값은 중복하지 않는다", () => {
    const entry: AuditEntry = {
      ...base,
      action: "삭제",
      changed: {
        part_name: "베어링",
        part_code: "DEMO-1",
        branch: "장흥",
        location_main: "J-2",
        quantity: 0,
        purchase_price: 12345,
      },
    };
    expect(recordedStock(entry)).toEqual({ name: "베어링", code: "DEMO-1", branch: "장흥" });
    expect(auditDisplay(entry)).toEqual([
      { label: "수량", after: "0" },
      { label: "위치", after: "J-2" },
    ]);
  });
  it("품번 변경 전후를 덮어쓰지 않는다", () => {
    const entry = { ...base, changed: { part_code: ["DEMO-1", "DEMO-2"] } };
    expect(recordedStock(entry)).toBeUndefined();
    expect(auditDisplay(entry)[0]).toMatchObject({ before: "DEMO-1", after: "DEMO-2" });
  });
  it("입금 금액 단위를 표시하고 직원의 급여와 내부 번호는 숨긴다", () => {
    expect(auditDisplay({ ...base, table_name: "finance_payments", action: "등록", changed: { amount: 55000 } })).toEqual([
      { label: "금액", after: "55,000원" },
    ]);
    const lines = auditDisplay({ ...base, table_name: "employees", changed: { salary: [12345, 23456], id: ["a", "b"] } });
    expect(lines).toEqual([{ label: "월급", after: "바뀜 (금액은 남기지 않아요)" }]);
  });
});
