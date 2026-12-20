import { describe, expect, it } from "vitest";
import {
  kindOf, machineKindFor, matchesKind, mergeCountLines, mountProblem, needsSerialCheck, packageNotes, packagePayload,
  packageTotal, returnUnitsPayload, returnUnitsTotal, sameOwner, splitMounted, suggestKeep, type PackageUnit,
} from "./machineKind";

describe("machineKindFor / kindOf", () => {
  it("분류로 처음 구분을 정한다", () => {
    expect(machineKindFor("농업용트랙터")).toBe("본기계");
    expect(machineKindFor("이앙기")).toBe("본기계");
    expect(machineKindFor("관리기")).toBe("본기계");
    expect(machineKindFor("기타")).toBe("작업기");
    expect(machineKindFor("약제살포기")).toBe("작업기");
    expect(machineKindFor("측조시비기")).toBe("작업기");
    expect(machineKindFor("BALER")).toBe("작업기");
    expect(machineKindFor(null)).toBe("본기계");
  });
  it("굴삭기는 분류가 기타여도 본기계", () => {
    expect(machineKindFor("기타", "HX60MT- 굴삭기")).toBe("본기계");
  });
  it("저장된 구분이 있으면 그것을 쓴다", () => {
    expect(kindOf({ kind: "본기계", classification: "기타" })).toBe("본기계");
    expect(kindOf({ kind: null, classification: "기타" })).toBe("작업기");
    expect(matchesKind({ classification: "기타" }, "작업기")).toBe(true);
    expect(matchesKind({ classification: "기타" }, "본기계")).toBe(false);
    expect(matchesKind({ classification: "기타" }, "전체")).toBe(true);
  });
  it("미확인 제조번호", () => {
    expect(needsSerialCheck({ serial_number: "미확인-1a2b3c4d" })).toBe(true);
    expect(needsSerialCheck({ serial_number: "YMJN0012" })).toBe(false);
  });
});

describe("mountProblem / sameOwner", () => {
  const stockHost = { id: "h", kind: "본기계", customer_id: null, status: "재고중", model_name: "YT5113A" };
  const stockUnit = { id: "u", kind: "작업기", customer_id: null, status: "재고중", model_name: "HIT550L" };
  it("재고 작업기는 재고 기계에 단다", () => {
    expect(mountProblem(stockHost, stockUnit)).toBeNull();
    expect(sameOwner(stockHost, stockUnit)).toBe(true);
  });
  it("손님 기계에 재고 작업기는 못 단다", () => {
    expect(mountProblem({ ...stockHost, customer_id: "c1", status: "판매완료" }, stockUnit)).toMatch(/주인이 같은/);
  });
  it("손님이 같으면 단다", () => {
    expect(mountProblem({ ...stockHost, customer_id: "c1", status: "판매완료" }, { ...stockUnit, customer_id: "c1", status: "판매완료" })).toBeNull();
  });
  it("손님 없이 상태가 다르면(이름 모름 판매 vs 재고) 주인이 다르다", () => {
    expect(sameOwner({ customer_id: null, status: "판매완료" }, { customer_id: null, status: "재고중" })).toBe(false);
  });
  it("본기계는 달 수 없고, 작업기에는 달 수 없다", () => {
    expect(mountProblem(stockUnit, stockHost)).toMatch(/작업기만/);
    expect(mountProblem({ ...stockUnit, id: "u2" }, stockUnit)).toMatch(/작업기라/);
    expect(mountProblem(stockHost, { ...stockHost })).toMatch(/자기 자신/);
  });
});

describe("묶음 판매", () => {
  const units: PackageUnit[] = [
    { id: "a", model_name: "HIT550L", serial_number: "S1", action: "sell", price: "3,000,000" },
    { id: "b", model_name: "KR5500++", serial_number: null, action: "detach", price: "9,000,000" },
    { id: "c", model_name: "T860+", serial_number: null, action: "sell", price: "" },
  ];
  it("전체 금액은 본기계 + 같이 파는 작업기", () => {
    expect(packageTotal("30,000,000", units)).toBe(33_000_000);
    expect(packageTotal("", [])).toBe(0);
  });
  it("모든 달린 작업기를 팔기·떼기로 넘긴다", () => {
    expect(packagePayload(units)).toEqual([
      { machine_id: "a", action: "sell", price: 3_000_000 },
      { machine_id: "b", action: "detach" },
      { machine_id: "c", action: "sell", price: 0 },
    ]);
  });
  it("값을 안 적은 작업기는 본기계 값에 포함된다고 알린다", () => {
    expect(packageNotes(units)).toEqual(["T860+은(는) 따로 값이 없어 본기계 값에 포함돼요"]);
  });
});

describe("같이 판 작업기 반납", () => {
  const units = [{ machineId: "a", model: "HIT550L", price: 3_000_000 }, { machineId: "b", model: "T860+", price: 500_000 }];
  it("고르지 않으면 같이 반납", () => {
    expect(returnUnitsTotal(units, {})).toBe(3_500_000);
    expect(returnUnitsTotal(units, { b: "keep" })).toBe(3_000_000);
    expect(returnUnitsPayload(units, { b: "keep" })).toEqual([{ machine_id: "a", action: "back" }, { machine_id: "b", action: "keep" }]);
  });
});

describe("기계 합치기", () => {
  it("옮겨지는 것만 이름으로", () => {
    expect(mergeCountLines({ repairs: 3, photos: 0, units: 1 })).toEqual([{ label: "수리 이력", n: 3 }, { label: "달린 작업기", n: 1 }]);
    expect(mergeCountLines(null)).toEqual([]);
  });
  it("제조번호를 아는 쪽을 남긴다", () => {
    const a = { id: "a", serial_number: "미확인-1234abcd", customer_id: "c", created_at: "2025-01-01" };
    const b = { id: "b", serial_number: "YMJN1", customer_id: null, created_at: "2026-01-01" };
    expect(suggestKeep(a, b).keep.id).toBe("b");
    const c = { ...b, id: "c", serial_number: "YMJN2", created_at: "2024-01-01" };
    expect(suggestKeep(b, c).keep.id).toBe("c");
  });
});

describe("splitMounted", () => {
  it("본기계 밑으로 달린 작업기를 접고, 본기계가 목록에 없으면 그대로 둔다", () => {
    const rows = [
      { id: "t1", mounted_on: null },
      { id: "u1", mounted_on: "t1" },
      { id: "u2", mounted_on: "t1" },
      { id: "u3", mounted_on: "elsewhere" },
      { id: "p1" },
    ];
    const { top, unitsOf } = splitMounted(rows);
    expect(top.map((r) => r.id)).toEqual(["t1", "u3", "p1"]);
    expect(unitsOf.get("t1")?.map((r) => r.id)).toEqual(["u1", "u2"]);
  });
});
