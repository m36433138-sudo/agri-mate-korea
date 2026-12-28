import { describe, expect, it } from "vitest";
import { customerMachineProblems, isUnknownSerial, isYanmar, machineFormReady, machineTypeForMaker, serialForSave } from "./machineValidation";

describe("타사 기계는 제조번호 없이 등록", () => {
  const base = { manufacturer: "구보다", model_name: "SR-K700", serial_number: "", classification: "콤바인", entry_date: "2026-11-30", purchase_price: "15000000" };
  it("얀마만 제조번호가 꼭 필요하다", () => {
    expect(isYanmar("얀마")).toBe(true);
    expect(isYanmar(" Yanmar ")).toBe(true);
    expect(isYanmar("LS")).toBe(false);
    expect(serialForSave("", "얀마")).toBeNull();
    expect(serialForSave(" YT5113-001 ", "얀마")).toBe("YT5113-001");
    expect(isUnknownSerial(serialForSave("", "대동"))).toBe(true);
    expect(serialForSave("", "대동")).not.toBe(serialForSave("", "대동"));
  });
  it("타사는 모델명·제조사·기종·입고일·매입가, 얀마는 모델명·제조번호·입고일", () => {
    expect(machineFormReady(base)).toBe(true);
    expect(machineFormReady({ ...base, purchase_price: "" })).toBe(false);
    expect(machineFormReady({ ...base, manufacturer: "얀마" })).toBe(false);
    expect(machineFormReady({ ...base, manufacturer: "얀마", serial_number: "YH6140-1" })).toBe(true);
    expect(machineFormReady({ ...base, manufacturer: "얀마", serial_number: "YH6140-1", purchase_price: "" }, true)).toBe(false);
  });
});

describe("손님이 쓰는 기계 등록", () => {
  const f = { manufacturer: "구보다", model_name: "TX-50", serial_number: "", entry_date: "2026-12-01" };
  it("매입가가 없어도 되고, 얀마만 제조번호가 있어야 한다", () => {
    expect(customerMachineProblems(f)).toEqual([]);
    expect(customerMachineProblems({ ...f, manufacturer: "얀마" })).toHaveLength(1);
    expect(customerMachineProblems({ ...f, model_name: " ", entry_date: "" })).toHaveLength(2);
  });
  it("제조사를 고르면 구분이 따라간다", () => {
    expect(machineTypeForMaker("구보다", "새기계")).toBe("타사기계");
    expect(machineTypeForMaker("얀마", "타사기계")).toBe("새기계");
    expect(machineTypeForMaker("얀마", "중고기계")).toBe("중고기계");
  });
});
