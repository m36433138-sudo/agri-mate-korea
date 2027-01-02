import { describe, expect, it } from "vitest";
import { passwordError, passwordProblem } from "./password";

describe("비밀번호 바꾸기", () => {
  it("저장 전에 막는 것", () => {
    expect(passwordProblem("", "tractor77", "tractor77")).toContain("지금 비밀번호");
    expect(passwordProblem("old1234", "abc12", "abc12")).toContain("8자");
    expect(passwordProblem("tractor77", "tractor77", "tractor77")).toContain("다른");
    expect(passwordProblem("old1234", "01012345678", "01012345678")).toContain("숫자만");
    expect(passwordProblem("old1234", "tractor77", "tractor78")).toContain("서로 달라요");
    expect(passwordProblem("old1234", "가".repeat(30), "가".repeat(30))).toContain("길어요");
    expect(passwordProblem("old1234", "tractor77", "tractor77")).toBeNull();
  });
  it("서버가 거절한 까닭", () => {
    expect(passwordError({ message: "Invalid login credentials" })).toContain("맞지 않아요");
    expect(passwordError({ code: "same_password" })).toContain("다른");
    expect(passwordError({ code: "weak_password" })).toContain("쉬운");
    expect(passwordError(new Error("fetch failed"))).toContain("인터넷");
  });
});
