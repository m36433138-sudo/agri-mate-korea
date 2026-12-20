import { describe, expect, it } from "vitest";
import {
  boardCustomerSuggestions, boardMismatch, draftState, isGenericModel, machineKind, modelFits, nameCore,
  pickBoardCustomer, pickBoardMachine,
} from "./boardRepairMatch";

const A = { id: "a", name: "가손님", phone: "010-1111-2222" };
const A2 = { id: "a2", name: "가손님(관산)", phone: "010-9999-8888" };
const B = { id: "b", name: "나손님", phone: "010-3333-4444" };
const BN = { id: "bn", name: "나손님", phone: null };

describe("nameCore / machineKind / isGenericModel / modelFits", () => {
  it("이름은 공백·괄호 덧말을 뗀다", () => {
    expect(nameCore(" 가 손님(관산) ")).toBe("가손님");
  });
  it("기종 말을 묶는다", () => {
    expect(machineKind("농업용 트랙터")).toBe("트랙터");
    expect(machineKind("농업용트랙터")).toBe("트랙터");
    expect(machineKind("콤바인")).toBe("콤바인");
    expect(machineKind("기타")).toBeNull();
  });
  it("모델명이 기종 이름뿐인 기계", () => {
    expect(isGenericModel("콤바인")).toBe(true);
    expect(isGenericModel("중고 트랙터")).toBe(true);
    expect(isGenericModel("")).toBe(true);
    expect(isGenericModel("YH7140-X")).toBe(false);
  });
  it("모델 맞추기: 뒤에 붙은 글자는 같은 모델, 숫자가 이어지면 다른 시리즈", () => {
    expect(modelFits("YH7140", "YH7140-X")).toBe(true);
    expect(modelFits("VP6", "VP60Z-F")).toBe(false);
    expect(modelFits("YT5", "YT5113")).toBe(false);
    expect(modelFits("YH7140", "YH6140")).toBe(false);
  });
});

describe("pickBoardCustomer", () => {
  it("이름과 전화번호가 둘 다 맞는 고객 한 명", () => {
    expect(pickBoardCustomer({ customerName: "가손님", phone: "01011112222" }, [A, A2, B])).toEqual({ customer: A, how: "이름·전화번호" });
  });
  it("두 번째 번호로도 찾는다", () => {
    const c = { id: "c", name: "가손님", phone: "010-0000-0000", phone2: "010-1111-2222" };
    expect(pickBoardCustomer({ customerName: "가손님", phone: "010-1111-2222" }, [c, A2])?.customer).toBe(c);
  });
  it("번호가 같아도 이름이 다르면 고르지 않는다", () => {
    expect(pickBoardCustomer({ customerName: "다손님", phone: "010-1111-2222" }, [A])).toBeNull();
  });
  it("같은 이름인데 번호가 다르면 (동명이인일 수 있어) 고르지 않는다", () => {
    expect(pickBoardCustomer({ customerName: "나손님", phone: "010-5555-6666" }, [B])).toBeNull();
  });
  it("같은 이름 고객이 번호 없이 한 명뿐이면 이름으로", () => {
    expect(pickBoardCustomer({ customerName: "나손님", phone: "010-5555-6666" }, [BN])).toEqual({ customer: BN, how: "이름" });
  });
  it("작업에 번호가 없으면 같은 이름이 딱 한 명일 때만", () => {
    expect(pickBoardCustomer({ customerName: "나손님" }, [B])?.how).toBe("이름");
    expect(pickBoardCustomer({ customerName: "나손님" }, [B, BN])).toBeNull();
    expect(pickBoardCustomer({ customerName: "가손님" }, [A, A2])).toBeNull();
  });
  it("이름이 비면 고르지 않는다", () => {
    expect(pickBoardCustomer({ customerName: "", phone: "010-1111-2222" }, [A])).toBeNull();
  });
});

describe("boardCustomerSuggestions", () => {
  it("이름이 같은 고객 → 번호가 같은 고객 순", () => {
    const other = { id: "o", name: "라손님", phone: "010-1111-2222" };
    expect(boardCustomerSuggestions({ customerName: "가손님", phone: "010-1111-2222" }, [B, other, A2, A]).map((c) => c.id)).toEqual(["a", "a2", "o"]);
  });
});

const combineX = { id: "m1", model_name: "YH7140-X", serial_number: "YMJL0012", classification: "콤바인" };
const genericCombine = { id: "m2", model_name: "콤바인", serial_number: "미확인-1", classification: "콤바인" };
const planter = { id: "m3", model_name: "YR8DZAG-F", serial_number: "YMJN0008", classification: "이앙기" };
const tractor = { id: "m4", model_name: "YT5113", serial_number: "T1", classification: "농업용트랙터" };

describe("pickBoardMachine (그 손님의 기계 안에서만)", () => {
  it("모델이 맞는 기계 (YH7140 → YH7140-X)", () => {
    expect(pickBoardMachine({ machineType: "콤바인", model: "YH7140" }, [planter, combineX])).toEqual({ machine: combineX, how: "모델" });
  });
  it("제조번호가 맞으면 그것", () => {
    expect(pickBoardMachine({ machineType: "콤바인", model: "", serial: "ymjl-0012" }, [genericCombine, combineX])?.machine).toBe(combineX);
  });
  it("기계 칸 「콤바인」이 모델명 「콤바인」 기계와 모델로 이어지지 않는다", () => {
    // 모델이 YH7140인데 그 손님 콤바인이 모델 모르는 「콤바인」 한 대뿐이면 기종으로만 잇는다
    expect(pickBoardMachine({ machineType: "콤바인", model: "YH7140" }, [genericCombine])).toEqual({ machine: genericCombine, how: "기종" });
    // 모델을 아는 다른 콤바인이 있으면 고르지 않는다
    expect(pickBoardMachine({ machineType: "콤바인", model: "YH7140" }, [{ ...combineX, model_name: "YH6140" }])).toBeNull();
  });
  it("모델 칸이 비면 같은 기종 한 대", () => {
    expect(pickBoardMachine({ machineType: "농업용 트랙터", model: "" }, [tractor, planter])).toEqual({ machine: tractor, how: "기종" });
    expect(pickBoardMachine({ machineType: "콤바인", model: "" }, [combineX, genericCombine])).toBeNull();
  });
  it("기종이 다르면 모델이 비슷해도 고르지 않는다", () => {
    expect(pickBoardMachine({ machineType: "이앙기", model: "YT5113" }, [tractor])).toBeNull();
  });
  it("기종·모델을 모르면 한 대뿐일 때만", () => {
    expect(pickBoardMachine({ machineType: "기타", model: "" }, [tractor])).toEqual({ machine: tractor, how: "한 대" });
    expect(pickBoardMachine({ machineType: "", model: "" }, [tractor, planter])).toBeNull();
  });
  it("모델 후보가 둘 이상이면 고르지 않는다", () => {
    const x2 = { ...combineX, id: "m5", model_name: "YH7140-XA" };
    expect(pickBoardMachine({ machineType: "콤바인", model: "YH7140" }, [combineX, x2])).toBeNull();
    expect(pickBoardMachine({ machineType: "콤바인", model: "YH7140-X" }, [combineX, x2])?.machine).toBe(combineX);
  });
});

describe("boardMismatch", () => {
  it("다른 손님 이름·다른 기계를 짚는다", () => {
    const out = boardMismatch({ customerName: "가손님", machineType: "콤바인", model: "YH7140" }, { customerName: "나손님", machine: tractor });
    expect(out).toHaveLength(3);
    expect(out[0]).toContain("가손님");
  });
  it("같은 손님(괄호 덧말)·맞는 기계면 없음", () => {
    expect(boardMismatch({ customerName: "가손님", machineType: "콤바인", model: "YH7140" }, { customerName: "가손님(관산)", machine: combineX })).toEqual([]);
  });
  it("모델 모르는 기계는 모델 차이로 치지 않는다", () => {
    expect(boardMismatch({ customerName: "가손님", machineType: "콤바인", model: "YH7140" }, { customerName: "가손님", machine: genericCombine })).toEqual([]);
  });
});

describe("draftState (작업현황판 한 칸의 임시 수리)", () => {
  const d = (x: Partial<{ is_finalized: boolean; repair_id: string | null; converted_at: string | null; customer_name: string | null }>) =>
    ({ is_finalized: false, repair_id: null, converted_at: null, customer_name: "가손님", ...x });
  it("없음 / 쓰는 중", () => {
    expect(draftState(null, "가손님").kind).toBe("none");
    expect(draftState(d({}), "가손님").kind).toBe("open");
  });
  it("이미 올림 → 다시 못 올린다", () => {
    expect(draftState(d({ is_finalized: true, repair_id: "r1" }), "가손님(관산)")).toEqual({ kind: "converted", repairId: "r1" });
  });
  it("repair_id가 없는 예전 전환은 삭제가 아니라 이미 올린 작업으로 잠근다", () => {
    expect(draftState(d({ is_finalized: true }), "가손님").kind).toBe("legacy");
  });
  it("연결됐던 수리이력이 실제로 지워진 작업만 다시 연다", () => {
    expect(draftState(d({ is_finalized: true, converted_at: "2026-12-15T00:00:00Z" }), "가손님").kind).toBe("orphaned");
  });
  it("같은 칸의 예전 다른 손님 작업은 새 작업으로", () => {
    expect(draftState(d({ is_finalized: true, repair_id: "r1" }), "나손님").kind).toBe("stale");
    expect(draftState(d({}), "나손님").kind).toBe("stale");
  });
});
