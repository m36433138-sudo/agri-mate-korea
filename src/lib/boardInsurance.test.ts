import { describe, expect, it } from "vitest";
import {
  defaultPartInsurance, generalPartsForRepair, insuranceCandidates, insuranceDescription, insuranceTag,
  kindsLabel, mentionsInsurance, splitCost, toggleKind, unsentInsuranceParts, workKinds,
} from "./boardInsurance";

describe("workKinds", () => {
  it("예전 줄은 일반 수리", () => {
    expect(workKinds({})).toEqual({ insurance: false, general: true });
  });
  it("보험만 / 보험+일반", () => {
    expect(workKinds({ _insuranceWork: true, _generalWork: false })).toEqual({ insurance: true, general: false });
    expect(workKinds({ _insuranceWork: true, _generalWork: true })).toEqual({ insurance: true, general: true });
  });
  it("보험이 꺼져 있으면 일반은 늘 켜짐", () => {
    expect(workKinds({ _insuranceWork: false, _generalWork: false })).toEqual({ insurance: false, general: true });
  });
});

describe("toggleKind", () => {
  it("둘 다 끌 수는 없다", () => {
    expect(toggleKind({ insurance: false, general: true }, "general")).toEqual({ insurance: false, general: true });
  });
  it("보험을 켜고 일반을 끈다", () => {
    const a = toggleKind({ insurance: false, general: true }, "insurance");
    expect(a).toEqual({ insurance: true, general: true });
    expect(toggleKind(a, "general")).toEqual({ insurance: true, general: false });
  });
  it("이름", () => {
    expect(kindsLabel({ insurance: true, general: true })).toBe("보험수리 + 일반 수리");
    expect(kindsLabel({ insurance: true, general: false })).toBe("보험수리만");
    expect(kindsLabel({ insurance: false, general: true })).toBe("일반 수리");
  });
});

describe("mentionsInsurance / insuranceDescription", () => {
  it("보험 글자를 찾는다", () => {
    expect(mentionsInsurance("예취부보험수리", null)).toBe(true);
    expect(mentionsInsurance(null, "보험 수리")).toBe(true);
    expect(mentionsInsurance("궤도 교체", "")).toBe(false);
  });
  it("괄호 안 보험 내용만 뽑는다", () => {
    expect(insuranceDescription("보험수리 ( 예취부 틀어짐 , 체인 잘 빠짐 ) 일반 수리 (궤도 ) ")).toBe("예취부 틀어짐, 체인 잘 빠짐");
  });
  it("괄호가 없으면 전체", () => {
    expect(insuranceDescription("예취부휨 보험수리\n출입문 와셔")).toBe("예취부휨 보험수리 출입문 와셔");
    expect(insuranceDescription(null)).toBe("");
  });
});

describe("insuranceCandidates", () => {
  const repairs = [
    { id: "a", status: "수리대기", created_at: "2026-12-01", customers: { name: "가손님", phone: "010-1111-2222" } },
    { id: "b", status: "완료", created_at: "2026-12-02", customers: { name: "가손님", phone: "010-1111-2222" } },
    { id: "c", status: "수리중", created_at: "2026-12-03", customers: { name: "나손님", phone: "010-3333-4444" } },
    { id: "d", status: "수리대기", created_at: "2026-12-04", customers: { name: "다손님(아들)", phone: null } },
    { id: "e", status: "청구완료", created_at: "2026-12-05", customers: { name: "가손님", phone: null } },
  ];
  it("같은 손님을 먼저, 완료·다른 작업에 이어진 건은 뺀다", () => {
    const r = insuranceCandidates({ customerName: "가손님", phone: "01011112222" }, repairs, new Set(["e"]));
    expect(r.mine.map((x) => x.id)).toEqual(["a"]);
    expect(r.others.map((x) => x.id)).toEqual(["d", "c"]);
  });
  it("괄호 메모가 달라도 같은 이름", () => {
    const r = insuranceCandidates({ customerName: "다손님", phone: "" }, repairs, new Set());
    expect(r.mine.map((x) => x.id)).toEqual(["d"]);
  });
  it("전화번호만 같아도 같은 손님", () => {
    const r = insuranceCandidates({ customerName: "라손님", phone: "010-3333-4444" }, repairs, new Set());
    expect(r.mine.map((x) => x.id)).toEqual(["c"]);
  });
});

describe("부품 나누기", () => {
  const parts = [
    { id: "1", part_code: "A-1", part_name: "체인", quantity: 2, unit_price: 10000, used_qty: null, for_insurance: true },
    { id: "2", part_code: "B-1", part_name: "궤도", quantity: 1, unit_price: 300000, used_qty: 1, for_insurance: false },
    { id: "3", part_code: "C-1", part_name: "볼트", quantity: 4, unit_price: 500, used_qty: 0, for_insurance: true },
    { id: "4", part_code: "D-1", part_name: "프레임", quantity: 1, unit_price: 90000, used_qty: 1, for_insurance: true, sent_insurance_repair_id: "x" },
  ];
  it("수리이력에는 일반 부품만", () => {
    expect(generalPartsForRepair(parts)).toEqual([{ part_code: "B-1", part_name: "궤도", quantity: 1, unit_price: 300000 }]);
  });
  it("보험 견적에 넣을 것: 안 넣었고 쓴 것", () => {
    expect(unsentInsuranceParts(parts).map((p) => p.id)).toEqual(["1"]);
  });
  it("손님 청구 금액은 일반 부품 + 공임", () => {
    expect(splitCost(parts, 50000)).toEqual({ generalParts: 300000, insuranceParts: 110000, customerTotal: 350000 });
  });
  it("보험수리만이면 새 부품은 보험", () => {
    expect(defaultPartInsurance({ insurance: true, general: false })).toBe(true);
    expect(defaultPartInsurance({ insurance: true, general: true })).toBe(false);
  });
});

describe("insuranceTag", () => {
  it("일반 수리면 표시 없음", () => {
    expect(insuranceTag({ insurance: false, general: true }, null, null)).toBeNull();
  });
  it("이어진 건의 진행 단계", () => {
    expect(insuranceTag({ insurance: true, general: true }, { status: "청구완료" }, "x")).toEqual({ text: "보험 · 청구완료", linked: true });
  });
  it("아직 안 이어짐", () => {
    expect(insuranceTag({ insurance: true, general: false }, null, null)).toEqual({ text: "보험 · 건 연결 전", linked: false });
  });
});
