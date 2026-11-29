import { describe, expect, it } from "vitest";
import { partsText, recordDate, recordMachineText, recordTech } from "./errorCodeRecords";

const base = { created_at: "2026-11-29T01:00:00Z", repairs: null, machine: null, model_name: null, occurred_on: null, technician: null };
const m = { id: "m1", model_name: "YT5113A", serial_number: "TJB14104", customer_id: "c1", customers: { name: "김영수" } };

describe("에러코드 기록 보기", () => {
  it("수리 이력에서 가져온 기록은 수리의 기계·날짜·담당", () => {
    const r = { ...base, repairs: { id: "r1", repair_date: "2026-11-20", technician: "김영일", repair_content: "센서 교체", machines: m } };
    expect([recordMachineText(r), recordDate(r), recordTech(r)]).toEqual(["YT5113A TJB14104", "2026-11-20", "김영일"]);
  });
  it("바로 적은 기록은 적은 기계(또는 기종)·발생일·담당", () => {
    expect(recordMachineText({ ...base, machine: m })).toBe("YT5113A TJB14104");
    const r = { ...base, model_name: "YH7140", occurred_on: "2026-11-02", technician: "마성수" };
    expect([recordMachineText(r), recordDate(r), recordTech(r)]).toEqual(["YH7140", "2026-11-02", "마성수"]);
    expect(recordDate(base)).toBe("2026-11-29");
  });
  it("수리에 쓴 부품 글", () => {
    expect(partsText([
      { quantity: 2, parts: { part_number: "1A1000-40000", part_name: "엔진오일 필터" } },
      { quantity: 1, parts: { part_number: null, part_name: "오링" } },
      { quantity: 1, parts: null },
    ])).toBe("1A1000-40000 엔진오일 필터 ×2, 오링");
  });
});
