import { describe, expect, it } from "vitest";
import { boardMachineType, prevOwnerMap, prevOwnerOf, sortStockMachines, stockMachineLabel, stockMachineLine, stockRowFields, stockRowName } from "./stockBoard";

const used = { id: "m1", model_name: "YR6D", serial_number: "TEST00123", machine_type: "중고기계", classification: "이앙기", manufacturer: "얀마", storage_location: "강진축사", key_number: "A5127" };
const fresh = { id: "m2", model_name: "YT5113", serial_number: "미확인-1a2b3c4d", machine_type: "새기계", classification: "농업용트랙터", manufacturer: "얀마", storage_location: null };

describe("boardMachineType", () => {
  it("maps machine classifications to the board's four kinds", () => {
    expect(boardMachineType("농업용트랙터")).toBe("농업용 트랙터");
    expect(boardMachineType("콤바인")).toBe("콤바인");
    expect(boardMachineType("이앙기")).toBe("이앙기");
    expect(boardMachineType("관리기")).toBe("기타");
    expect(boardMachineType(null)).toBe("기타");
  });
});

describe("stockRowName", () => {
  it("names used and new stock rows the same way every time", () => {
    expect(stockRowName("중고기계")).toBe("재고 중고");
    expect(stockRowName("새기계")).toBe("재고 새 기계");
  });
});

describe("stockRowFields", () => {
  it("fills name, kind, model, serial and the storage location", () => {
    expect(stockRowFields(used)).toEqual({
      name: "재고 중고", machine: "이앙기", model: "YR6D", serial_number: "TEST00123", location: "강진 축사", phone: "", address: "",
    });
  });
  it("keeps a location already typed and drops unknown serials", () => {
    const f = stockRowFields(fresh, "2번 칸");
    expect(f.location).toBe("2번 칸");
    expect(f.serial_number).toBe("");
    expect(f.machine).toBe("농업용 트랙터");
  });
});

describe("stock machine labels", () => {
  it("describes a machine for the picker and the repair dialog", () => {
    expect(stockMachineLine(used)).toBe("얀마 · 이앙기 · TEST00123 · 키 A5127");
    expect(stockMachineLine(fresh)).toBe("얀마 · 트랙터");
    expect(stockMachineLabel(used)).toBe("YR6D (TEST00123) · 재고");
    expect(stockMachineLabel(fresh)).toBe("YT5113 · 재고");
  });
});

describe("sortStockMachines", () => {
  it("puts used machines first and keeps the server order otherwise", () => {
    const list = [fresh, { ...used, id: "a" }, { ...fresh, id: "b" }, { ...used, id: "c" }];
    expect(sortStockMachines(list).map((m) => m.id)).toEqual(["a", "c", "m2", "b"]);
  });
});

describe("prevOwnerOf", () => {
  it("이어진 고객이 먼저, 없으면 매물에 적은 이름·전화", () => {
    expect(prevOwnerOf({ machine_id: "m1", prev_owner_name: "고객가", prev_owner_phone: "010-1", prev_owner: { name: "고객나", phone: "010-2" } }))
      .toEqual({ name: "고객나", phone: "010-2" });
    expect(prevOwnerOf({ machine_id: "m1", prev_owner_name: " 고객가 ", prev_owner_phone: "", prev_owner: null })).toEqual({ name: "고객가", phone: null });
    expect(prevOwnerOf({ machine_id: "m1", prev_owner_name: "고객가", prev_owner_phone: "010-1", prev_owner: { name: "고객나", phone: null } }))
      .toEqual({ name: "고객나", phone: "010-1" });
  });
  it("이름이 없으면 전 주인 없음", () => {
    expect(prevOwnerOf({ machine_id: "m1", prev_owner_name: null, prev_owner_phone: "010-1", prev_owner: null })).toBeNull();
    expect(prevOwnerMap([
      { machine_id: "m1", prev_owner_name: "고객가", prev_owner_phone: null },
      { machine_id: "m2", prev_owner_name: "", prev_owner_phone: null },
    ])).toEqual(new Map([["m1", { name: "고객가", phone: null }]]));
  });
});
