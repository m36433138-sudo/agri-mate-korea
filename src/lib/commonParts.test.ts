import { describe, expect, it } from "vitest";
import { findCommon, groupOfPart, numbersOf, type CommonPart } from "./commonParts";

const p = (o: Partial<CommonPart>): CommonPart => ({ code: "1X9100-20010", name: "풍차베어링", book_name: null, diagram_id: "d", sheets: 1, n: 5, qty: 5, last_on: "2026-12-01", forms: [], note: null, ...o });
describe("자주 나가는 부품", () => {
  it("장부에 적힌 이름으로 종류를 나눈다", () => {
    const g = (name: string | null, book_name: string | null = null) => groupOfPart({ name, book_name });
    expect(["필터D68XL65", "에어크리너(대)", "유압오일필터"].map((n) => g(n))).toEqual(Array(3).fill("필터 · 오일"));
    expect(["오일시일306210", "풍차베어링", "O링(P12"].map((n) => g(n))).toEqual(Array(3).fill("베어링 · 시일"));
    expect(["LB-52", "LC-54(오거입력벨트", "인기체인", "텐션풀", "분할스프로켓"].map((n) => g(n))).toEqual(Array(5).fill("벨트 · 체인"));
    expect(["식부조(T13", "이앙암(식부암) R", "7조예취날R", "묘받이슈"].map((n) => g(n))).toEqual(Array(4).fill("칼날 · 식부"));
    expect([g("마이크로스위"), g("마이크로스위치"), g("두부핀 10X 60"), g("모르는것", "필터")]).toEqual(["그 밖", "전기", "볼트 · 핀", "필터 · 오일"]);
  });
  it("책 번호 다음에 자주 나간 다른 번호를 보인다. 존디어는 우리 재고 번호로", () => {
    expect(numbersOf(p({ code: "1C720C-66620", forms: [{ code: "1C720C-66620", n: 611 }, { code: "1C720C-66620-YNK", n: 530 }, { code: "1C720C-66610", n: 1 }] }))).toEqual([{ code: "1C720C-66620", n: 611 }, { code: "1C720C-66620-YNK", n: 530 }]);
    expect(numbersOf(p({ code: "RE504836", forms: [{ code: "JD-RE504836", n: 77 }] }))).toEqual([{ code: "JD-RE504836", n: 77 }]);
    expect(numbersOf(p({ forms: [] }))).toEqual([{ code: "1X9100-20010", n: 0 }]);
  });
  it("이름과 번호, 정비 책 제목으로 찾는다", () => {
    const list = [p({}), p({ code: "1E6692-33241", name: "ㄷ절단", note: "탈곡 절단날" })];
    expect(findCommon(list, "33241").length).toBe(1);
    expect(findCommon(list, "절단 날").length).toBe(1);
    expect(findCommon(list, " ").length).toBe(2);
  });
});
