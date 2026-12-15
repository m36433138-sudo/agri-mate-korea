import { describe, expect, it } from "vitest";
import { boardOtherMachine, isOtherMachine, machineStateLabel, type OtherMachine } from "./otherMachine";
import { isOwnSale } from "./performanceStats";

const m = (id: string, model: string, serial: string | null, name: string, phone: string | null = null, customer_id = `c-${id}`): OtherMachine => ({
  id, model_name: model, serial_number: serial, manufacturer: "다른회사", customer_id,
  customers: { name, phone, phone2: null },
});

const machines = [
  m("a", "6330", "1PY6330MXXX01", "고객가", "010-1111-2222"),
  m("b", "LT55", "미확인-1a2b3c4d", "고객나"),
  m("c", "EG782", null, "고객다(관산)"),
];

describe("isOtherMachine", () => {
  it("타사기계·타사구매만 타사", () => {
    expect(isOtherMachine("타사기계")).toBe(true);
    expect(isOtherMachine("타사구매")).toBe(true);
    expect(isOtherMachine("새기계")).toBe(false);
    expect(isOtherMachine("중고기계")).toBe(false);
    expect(isOtherMachine(null)).toBe(false);
  });
  it("타사기계는 판매완료 대신 타사기계로 보인다", () => {
    expect(machineStateLabel("타사기계", "판매완료")).toBe("타사기계");
    expect(machineStateLabel("새기계", "판매완료")).toBe("판매완료");
    expect(machineStateLabel("중고기계", "재고중")).toBe("재고중");
  });
  it("실적의 우리 판매와 같은 기준", () => {
    expect(isOwnSale("타사기계")).toBe(false);
    expect(isOwnSale("타사구매")).toBe(false);
    expect(isOwnSale("새기계")).toBe(true);
  });
});

describe("boardOtherMachine", () => {
  it("제조번호가 같으면 이름이 달라도 그 기계", () => {
    expect(boardOtherMachine({ customerName: "모르는 사람", serial: "1py-6330mxxx01" }, machines)?.id).toBe("a");
  });
  it("「미확인-」 제조번호는 번호로 잇지 않는다", () => {
    expect(boardOtherMachine({ customerName: "모르는 사람", serial: "미확인-1a2b3c4d" }, machines)).toBeNull();
  });
  it("이름(괄호 덧말 무시)과 모델이 맞으면 타사기계", () => {
    expect(boardOtherMachine({ customerName: "고객다", model: "EG782" }, machines)?.id).toBe("c");
    expect(boardOtherMachine({ customerName: "고객나 ", model: "lt-55" }, machines)?.id).toBe("b");
  });
  it("모델이 다르거나 모델이 없으면 아니다", () => {
    expect(boardOtherMachine({ customerName: "고객가", model: "YT5113" }, machines)).toBeNull();
    expect(boardOtherMachine({ customerName: "고객가", model: "" }, machines)).toBeNull();
    // VP6 ≠ VP60처럼 뒤에 숫자가 이어지면 다른 모델
    expect(boardOtherMachine({ customerName: "고객가", model: "63305" }, machines)).toBeNull();
  });
  it("같은 이름이라도 전화번호가 다르면 동명이인이라 보지 않는다", () => {
    expect(boardOtherMachine({ customerName: "고객가", phone: "010-9999-0000", model: "6330" }, machines)).toBeNull();
    expect(boardOtherMachine({ customerName: "고객가", phone: "01011112222", model: "6330" }, machines)?.id).toBe("a");
    // 작업에 번호가 없으면 이름·모델로
    expect(boardOtherMachine({ customerName: "고객가", model: "6330" }, machines)?.id).toBe("a");
  });
  it("고객을 골랐으면 그 고객의 기계 안에서만 본다", () => {
    expect(boardOtherMachine({ customerId: "c-a", customerName: "다른 이름", model: "6330" }, machines)?.id).toBe("a");
    expect(boardOtherMachine({ customerId: "c-b", customerName: "고객가", model: "6330" }, machines)).toBeNull();
    expect(boardOtherMachine({ customerId: "c-z", model: "6330", serial: "1PY6330MXXX01" }, machines)).toBeNull();
  });
});
