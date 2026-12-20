import { describe, expect, it } from "vitest";
import { customerMatches, filterCustomers } from "./customerSearch";

const a = { name: "고객가", phone: "010-1111-2222", address: "전남 장흥군 가상읍 예시마을 1길" };
const b = { name: "고객가", phone: "010-3333-4444", address: "전남 강진군 예시면 다른마을 2길" };
const c = { name: "법인가(주)", phone: null, phone2: "061-555-6666", address: null };

describe("customerMatches", () => {
  it("이름·주소·연락처 일부로 찾는다", () => {
    expect(customerMatches(a, "고객")).toBe(true);
    expect(customerMatches(a, "예시마을")).toBe(true);
    expect(customerMatches(a, "1111")).toBe(true);
    expect(customerMatches(a, "없는말")).toBe(false);
  });

  it("하이픈 없이 친 연락처도 찾는다", () => {
    expect(customerMatches(a, "01011112222")).toBe(true);
    expect(customerMatches(a, "11112222")).toBe(true);
    expect(customerMatches(c, "0615556666")).toBe(true);
    expect(customerMatches(b, "01011112222")).toBe(false);
  });

  it("띄어 쓴 낱말은 모두 맞아야 한다 (동명이인을 마을로 좁히기)", () => {
    expect(customerMatches(a, "고객가 장흥")).toBe(true);
    expect(customerMatches(b, "고객가 장흥")).toBe(false);
    expect(filterCustomers([a, b, c], "고객가 강진")).toEqual([b]);
  });

  it("빈 검색어는 모두 보여 준다", () => {
    expect(filterCustomers([a, b, c], "  ")).toHaveLength(3);
    expect(filterCustomers(undefined, "고객")).toEqual([]);
  });
});
