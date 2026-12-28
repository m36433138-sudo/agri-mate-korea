import { describe, expect, it } from "vitest";
import { keyPerContent, missingText, negativeText, newKey, saveErrorText } from "./saveKey";

describe("저장 열쇠", () => {
  it("uuid 모양이고 매번 다르다", () => {
    expect(newKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newKey()).not.toBe(newKey());
  });
  it("고치는 창: 내용이 같으면 같은 열쇠, 바뀌면 새 열쇠", () => {
    const key = keyPerContent();
    const a = key({ memo: "가" });
    expect(key({ memo: "가" })).toBe(a);
    const b = key({ memo: "나" });
    expect(b).not.toBe(a);
    key.done(); // 저장이 끝난 뒤 같은 내용을 또 저장하면 새 저장
    expect(key({ memo: "나" })).not.toBe(b);
  });
  it("인터넷이 끊긴 오류만 다시 누르라고 안내하고, 거절된 까닭은 그대로 보여 준다", () => {
    for (const m of ["TypeError: Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) expect(saveErrorText(new Error(m))).toContain("두 번 들어가지 않아요");
    expect(saveErrorText({ message: "마감한 기간이에요" })).toBe("마감한 기간이에요");
  });
  it("재고 안내 글", () => {
    expect(negativeText([{ branch: "장흥", part_code: "A-1", part_name: "볼트", quantity: -2 }])).toBe("다음 부품의 재고가 마이너스입니다:\n[장흥] A-1 볼트 (-2)");
    expect(missingText(["A", "B", "C", "D", "E"].map((part_code) => ({ branch: "장흥", part_code })))).toContain("5가지는 재고 숫자가 안 바뀌었어요: A(장흥), B(장흥), C(장흥), D(장흥) 외 1가지");
  });
});
