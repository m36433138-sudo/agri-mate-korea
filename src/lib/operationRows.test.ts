import { describe, it, expect, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn(async () => ({ error: null })));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke } } }));
import { dbToSheetRow, localRowIndex, restoreDeletedRow } from "./operationRows";

describe("작업현황판 작업", () => {
  it("완료한 작업은 전체완료가 TRUE", () => {
    expect(dbToSheetRow({ branch: "강진", row_index: 7, customer_name: "고객가", is_completed: true }).전체완료).toBe("TRUE");
  });
  it("새 줄 번호는 옛 시트 줄 번호(양수)와 겹치지 않고, 되살리기도 시트를 부르지 않는다", async () => {
    expect(localRowIndex()).toBeLessThan(0);
    await restoreDeletedRow({ id: 5 });
    expect(rpc).toHaveBeenCalledWith("restore_operation_row", { p_log_id: 5, p_row_index: expect.any(Number) });
    expect(invoke).not.toHaveBeenCalled();
  });
});
