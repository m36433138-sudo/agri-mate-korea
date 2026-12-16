import { describe, expect, it } from "vitest";
import {
  gapLabel, needsRepairRecord, onsiteRepairPrefill, phoneLikePattern, pickVisitMachine, repairCandidates,
  resolveVisitCustomer, splitModelSerial, visitWorkDate, visitsForParts,
} from "./onsiteRepair";

const visit = (p: Record<string, unknown> = {}) => ({
  status: "완료", repair_id: null, no_repair_reason: null, completed_on: "2026-12-05", scheduled_on: null, updated_at: "2026-12-06T01:00:00Z",
  customer_id: null, customer_name: "고객가", phone: "010-1234-5678", machine: "콤바인", model: "YH6140 (12345)",
  technician: "기사A", detail: "탈곡 소리", address: "장흥읍 1", ...p,
});

describe("needsRepairRecord", () => {
  it("완료인데 수리도 이유도 없을 때만", () => {
    expect(needsRepairRecord(visit())).toBe(true);
    expect(needsRepairRecord(visit({ repair_id: "r1" }))).toBe(false);
    expect(needsRepairRecord(visit({ no_repair_reason: "점검·상담만 했어요" }))).toBe(false);
    expect(needsRepairRecord(visit({ no_repair_reason: "  " }))).toBe(true);
    expect(needsRepairRecord(visit({ status: "대기" }))).toBe(false);
  });
});

describe("visitWorkDate", () => {
  it("완료일 → 예정일 → 고친 날", () => {
    expect(visitWorkDate(visit())).toBe("2026-12-05");
    expect(visitWorkDate(visit({ completed_on: null, scheduled_on: "2026-12-04" }))).toBe("2026-12-04");
    expect(visitWorkDate(visit({ completed_on: null }))).toBe("2026-12-06");
  });
});

describe("splitModelSerial", () => {
  it("괄호 안은 제조번호", () => {
    expect(splitModelSerial("YH6140 (12345)")).toEqual({ model: "YH6140", serial: "12345" });
    expect(splitModelSerial("YT5113")).toEqual({ model: "YT5113", serial: "" });
    expect(splitModelSerial(null)).toEqual({ model: "", serial: "" });
  });
});

describe("pickVisitMachine", () => {
  const ms = [
    { id: "a", model_name: "YT5113", serial_number: "T001", machine_type: "트랙터" },
    { id: "b", model_name: "YH6140", serial_number: "12345", machine_type: "콤바인" },
    { id: "c", model_name: "YH6140", serial_number: "99999", machine_type: "콤바인" },
  ];
  it("한 대뿐이면 그 기계", () => expect(pickVisitMachine([ms[0]], visit())?.id).toBe("a"));
  it("제조번호가 맞는 기계", () => expect(pickVisitMachine(ms, visit())?.id).toBe("b"));
  it("모델만 같은 기계가 둘이면 고르지 않는다", () => expect(pickVisitMachine(ms, visit({ model: "YH6140" }))).toBeNull());
  it("모델이 딱 하나 맞으면 그 기계", () => expect(pickVisitMachine(ms, visit({ model: "YT-5113" }))?.id).toBe("a"));
  it("아무것도 안 맞으면 없음", () => expect(pickVisitMachine(ms, visit({ model: "", machine: "이앙기" }))).toBeNull());
});

describe("resolveVisitCustomer", () => {
  const cs = [
    { id: "c1", name: "고객가", phone: "01012345678" },
    { id: "c2", name: "고객나", phone: "010-9999-0000" },
    { id: "c3", name: "고객나", phone: null },
  ];
  it("이어진 고객이 먼저", () => expect(resolveVisitCustomer(visit({ customer_id: "c2" }), cs)).toMatchObject({ customer: { id: "c2" }, how: "연결됨" }));
  it("전화번호가 같은 고객 한 명", () => expect(resolveVisitCustomer(visit(), cs)).toMatchObject({ customer: { id: "c1" }, how: "전화번호" }));
  it("이름이 같은 고객 한 명 (전화번호가 다르면 동명이인)", () => {
    expect(resolveVisitCustomer(visit({ customer_name: "고객나", phone: null }), cs)).toBeNull();
    expect(resolveVisitCustomer(visit({ customer_name: "고객나", phone: "010-5555-1111" }), cs)).toMatchObject({ customer: { id: "c3" }, how: "이름" });
  });
  it("못 찾으면 null", () => expect(resolveVisitCustomer(visit({ customer_name: "없는사람", phone: null }), cs)).toBeNull());
});

describe("phoneLikePattern", () => {
  it("뒷 8자리를 두 덩어리로", () => {
    expect(phoneLikePattern("010-1234-5678")).toBe("%1234%5678%");
    expect(phoneLikePattern("123")).toBeNull();
  });
});

describe("repairCandidates", () => {
  const rs = [
    { id: "r1", repair_date: "2026-12-05", total_cost: 100, repair_content: "a" },
    { id: "r2", repair_date: "2026-12-08", total_cost: 100, repair_content: "b" },
    { id: "r3", repair_date: "2026-11-01", total_cost: 100, repair_content: "c" },
    { id: "r4", repair_date: "2026-12-04", total_cost: 100, repair_content: "d" },
  ];
  it("앞뒤 14일 안, 다른 방문에 안 이어진 것, 가까운 순", () => {
    const out = repairCandidates(rs, "2026-12-05", new Set(["r4"]));
    expect(out.map((r) => [r.id, r.gap])).toEqual([["r1", 0], ["r2", 3]]);
    expect(gapLabel(0)).toBe("같은 날");
    expect(gapLabel(3)).toBe("3일 뒤");
    expect(gapLabel(-2)).toBe("2일 전");
  });
});

describe("onsiteRepairPrefill", () => {
  it("방문 내용을 수리 입력 기본값으로", () => {
    expect(onsiteRepairPrefill(visit(), { customerId: "c1", machineId: "b" })).toMatchObject({
      sourceLabel: "방문수리", customerId: "c1", machineId: "b", model: "YH6140", machineType: "콤바인",
      technician: "기사A", repairContent: "탈곡 소리", repairDate: "2026-12-05", notes: "방문수리 · 장흥읍 1",
    });
  });
});

describe("visitsForParts", () => {
  const v = (id: string, p: Record<string, unknown>) => ({ ...visit(), id, ...p });
  it("기록 필요 없음·오래전에 끝낸 건은 빼고 내 담당 → 진행중·대기·보류·완료 → 날이 가까운 순", () => {
    const out = visitsForParts([
      v("done-old", { status: "완료", completed_on: "2026-10-01", technician: "기사A" }),
      v("skip", { status: "완료", completed_on: "2026-12-14", no_repair_reason: "점검·상담만 했어요" }),
      v("done", { status: "완료", completed_on: "2026-12-14", technician: "기사B" }),
      v("wait-far", { status: "대기", completed_on: null, scheduled_on: "2026-12-30", technician: "기사B" }),
      v("wait-near", { status: "대기", completed_on: null, scheduled_on: "2026-12-17", technician: "기사B" }),
      v("doing", { status: "진행중", completed_on: null, scheduled_on: "2026-12-16", technician: "기사B" }),
      v("mine", { status: "보류", completed_on: null, scheduled_on: "2026-11-01", technician: "기사A, 기사B" }),
    ], "기사A", "2026-12-16");
    expect(out.map((x) => x.id)).toEqual(["mine", "doing", "wait-near", "wait-far", "done"]);
    expect(out[0].mine).toBe(true);
    expect(out[1].mine).toBe(false);
  });
  it("내 이름을 모르면 내 담당 없음", () => {
    expect(visitsForParts([v("a", { status: "대기", technician: "기사A" })], null, "2026-12-16")[0].mine).toBe(false);
  });
});
