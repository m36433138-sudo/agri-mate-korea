import { describe, it, expect, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { dbToSheetRow } from "./operationRows";
import { isCompleted } from "@/types/operations";

describe("작업현황판 앱 원본 변환", () => {
  it("앱 기록의 완료 표시는 판에서 완료로 읽힌다", () => {
    const row = dbToSheetRow({ branch: "강진", row_index: 7, customer_name: "고객가", is_completed: true });
    expect(row.전체완료).toBe("TRUE");
    expect(isCompleted(row.전체완료)).toBe(true);
    expect(isCompleted(dbToSheetRow({ branch: "강진", row_index: 8, customer_name: "고객나", is_completed: false }).전체완료)).toBe(false);
  });
  it("앱 전용 S/N이 판에 그대로 나온다", () => {
    const row = dbToSheetRow({ branch: "장흥", row_index: 3, customer_name: "고객가", serial_number: "SN1" });
    expect(row.제조번호).toBe("SN1");
  });
});
