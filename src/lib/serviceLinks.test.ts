import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { invalidateRepairViews, machineRepairsPath, repairIdFromHash } from "./serviceLinks";

describe("수리 → 기계 상세 바로 가기", () => {
  it("같은 기종의 다른 수리가 아니라 고른 수리로 간다", () => {
    expect(machineRepairsPath("m1", "r2")).toBe("/machines/m1#repair-r2");
    expect(machineRepairsPath("m1")).toBe("/machines/m1#repairs");
  });

  it("주소 조각에서 수리 ID만 꺼낸다", () => {
    expect(repairIdFromHash("#repair-r2")).toBe("r2");
    expect(repairIdFromHash("#repair-")).toBeNull();
    expect(repairIdFromHash("#repairs")).toBeNull();
    expect(repairIdFromHash("")).toBeNull();
  });

  it("수리를 고치면 앞뒤 고객의 수리·원장·미수금을 모두 다시 읽는다", () => {
    const qc = new QueryClient();
    const keys = [
      ["repairs", "m1"],
      ["all-repairs"],
      ["customer-repairs", "c1", ["m1"]],
      ["customer-repairs", "c2", []],
      ["customer-family", "c1"],
      ["customer-ledger", "c2"],
      ["customer-receivables", "c1"],
      ["customer-outstanding", "c2"],
    ];
    for (const key of keys) qc.setQueryData(key, []);
    invalidateRepairViews(qc);
    for (const key of keys) expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    qc.clear();
  });
});
