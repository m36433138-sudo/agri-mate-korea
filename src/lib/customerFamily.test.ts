import { describe, expect, it } from "vitest";
import {
  billingState, cleanupSuggestions, defaultBilling, ieyo, inverseRole, normalizeFamily, pairKey, parseInner, splitParenName,
} from "./customerFamily";

const c = (id: string, name: string) => ({ id, name, phone: null });

describe("splitParenName", () => {
  it("이름(괄호) 를 나눈다", () => {
    expect(splitParenName("손님갑(손님을)")).toEqual({ base: "손님갑", inner: "손님을" });
    expect(splitParenName(" 손님갑 （ 손님을 ） ")).toEqual({ base: "손님갑", inner: "손님을" });
  });
  it("괄호가 앞에 있거나 없으면 null", () => {
    expect(splitParenName("(도암)손님갑")).toBeNull();
    expect(splitParenName("손님갑")).toBeNull();
    expect(splitParenName("손님(갑)(을)")).toBeNull();
  });
});

describe("parseInner", () => {
  it("뒤에 붙은 가족 말: 이 고객이 괄호 속 사람의 그것", () => {
    expect(parseInner("손님정동생")).toContainEqual({ name: "손님정", kin: { word: "동생", aRole: "동생", bRole: "형제·자매" } });
    expect(parseInner("손님정 장인")).toContainEqual({ name: "손님정", kin: { word: "장인", aRole: "장인·장모", bRole: "사위" } });
  });
  it("앞에 붙은 가족 말(점·띄어쓰기): 괄호 속 사람이 이 고객의 그것", () => {
    expect(parseInner("자.손님기")).toContainEqual({ name: "손님기", kin: { word: "자", aRole: "아버지", bRole: "아들" } });
    expect(parseInner("처 손님기")).toContainEqual({ name: "손님기", kin: { word: "처", aRole: "남편", bRole: "아내" } });
  });
  it("한 글자 가족 말은 앞에서 띄어 쓰지 않으면 이름의 일부로 본다", () => {
    expect(parseInner("부산댁").some((x) => x.kin?.word === "부" && x.name === "산댁")).toBe(false);
  });
  it("첫 후보는 괄호 속 전체", () => {
    expect(parseInner("손님을")[0]).toEqual({ name: "손님을", kin: null });
  });
});

describe("cleanupSuggestions", () => {
  it("괄호 속 이름이 다른 고객 한 분과 맞으면 이름 정리 + 가족 연결", () => {
    const s = cleanupSuggestions([c("1", "손님갑(손님을)"), c("2", "손님을"), c("3", "손님병(도암)")]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ key: pairKey("1", "2"), a: { id: "1", newName: "손님갑" }, b: { id: "2", newName: null }, aRole: "가족", bRole: "가족", kinWord: null, aDupes: [] });
  });
  it("서로 괄호에 상대를 적어 둔 사이는 한 줄로, 둘 다 이름 정리, 가족 말 쪽 관계를 쓴다", () => {
    const s = cleanupSuggestions([c("1", "손님정(손님병)"), c("2", "손님병(손님정동생)")]);
    expect(s).toHaveLength(1);
    const x = s[0];
    expect([x.a.newName, x.b.newName].sort()).toEqual(["손님병", "손님정"]);
    // 손님병은 손님정의 동생
    const who = x.a.id === "2" ? { aRole: x.aRole, bRole: x.bRole } : { aRole: x.bRole, bRole: x.aRole };
    expect(who).toEqual({ aRole: "동생", bRole: "형제·자매" });
  });
  it("앞에 붙은 「자.」: 괄호 속 사람이 아들", () => {
    const [x] = cleanupSuggestions([c("1", "손님무(자.손님기)"), c("2", "손님기")]);
    expect(x).toMatchObject({ a: { id: "1", newName: "손님무" }, b: { id: "2" }, aRole: "아버지", bRole: "아들" });
  });
  it("이름을 정리하면 똑같은 이름의 고객이 이미 있으면 알려 준다 (같은 분이면 합치기)", () => {
    const [x] = cleanupSuggestions([c("1", "손님임(손님계)"), c("2", "손님계"), c("3", "손님임")]);
    expect(x.aDupes.map((d) => d.id)).toEqual(["3"]);
  });
  it("괄호 속 이름이 여러 고객과 맞거나 아무와도 안 맞으면 건너뛴다", () => {
    expect(cleanupSuggestions([c("1", "손님갑(손님을)"), c("2", "손님을"), c("3", "손님을")])).toEqual([]);
    expect(cleanupSuggestions([c("1", "손님갑(장흥)"), c("2", "손님을")])).toEqual([]);
  });
  it("이미 연결된 사이는 뺀다", () => {
    expect(cleanupSuggestions([c("1", "손님갑(손님을)"), c("2", "손님을")], new Set([pairKey("2", "1")]))).toEqual([]);
  });
  it("정확한 이름이 괄호 이름보다 먼저", () => {
    const [x] = cleanupSuggestions([c("1", "손님갑(손님을)"), c("2", "손님을"), c("3", "손님을(장흥)")]);
    expect(x.b.id).toBe("2");
  });
});

describe("billing", () => {
  it("지금 상태", () => {
    expect(billingState({ id: "a", bill_to: "b" }, { id: "b", bill_to: null })).toBe("a_to_b");
    expect(billingState({ id: "a", bill_to: null }, { id: "b", bill_to: "a" })).toBe("b_to_a");
    expect(billingState({ id: "a", bill_to: "h" }, { id: "b", bill_to: "h" })).toBe("both_in");
    expect(billingState({ id: "a", bill_to: null }, { id: "b", bill_to: null })).toBe("separate");
  });
  it("기본: 천년경영 계정이 한쪽만 있으면 그쪽 장부로 함께", () => {
    expect(defaultBilling(false, true)).toBe("a_to_b");
    expect(defaultBilling(true, false)).toBe("b_to_a");
    expect(defaultBilling(true, true)).toBe("separate");
    expect(defaultBilling(false, false)).toBe("separate");
  });
  it("반대쪽 관계 짐작", () => {
    expect(inverseRole("아들")).toBe("아버지");
    expect(inverseRole("아내")).toBe("남편");
    expect(inverseRole("누나")).toBe("동생");
    expect(inverseRole("모르는말")).toBe("가족");
  });
  it("받침에 맞춘 이에요/예요", () => {
    expect(ieyo("아들")).toBe("이에요");
    expect(ieyo("아버지")).toBe("예요");
    expect(ieyo("형제·자매")).toBe("예요");
  });
  it("RPC 결과 정리", () => {
    expect(normalizeFamily(null)).toEqual({ bill_to: null, head: null, members: [], relations: [], outstanding: {} });
    expect(normalizeFamily({ outstanding: { x: "1200" } }).outstanding).toEqual({ x: 1200 });
  });
});
