import { describe, expect, it } from "vitest";
import { defaultPay, NO_DEDUCT, noDeductName, PAY_CODES, splitGross, tradeType, usableTypes, VAT_TYPES, vatNotes, vatOf, vatProblems, vatSide, vatType, vatTypeText } from "./vatTypes";

describe("유형 표", () => {
  it("매출 11~24, 매입 51~64 가 빠짐없이 한 번씩 있다", () => {
    const codes = VAT_TYPES.map((t) => t.code);
    expect(codes).toEqual([...Array.from({ length: 14 }, (_, i) => String(11 + i)), ...Array.from({ length: 14 }, (_, i) => String(51 + i))]);
    expect(new Set(codes).size).toBe(28);
    for (const t of VAT_TYPES) { expect(t.side).toBe(t.code < "50" ? "sale" : "buy"); if (!t.use) expect(t.why).toBeTruthy(); }
  });
  it("서버가 부가세 0 으로만 받는 유형(0166 _gl_manual_vat)은 여기서도 세액이 없는 유형이다", () => {
    const zero = ["12", "13", "16", "18", "19", "20", "23", "24", "52", "53", "58", "59", "60", "62"];
    for (const c of zero) expect(vatType(c)!.tax, c).not.toBe("tax");
    // 그 밖의 쓸 수 있는 유형은 모두 10%
    for (const t of usableTypes()) if (!zero.includes(t.code)) expect(t.tax, t.code).toBe("tax");
  });
  it("고를 수 있는 것만, 매출·매입으로", () => {
    expect(usableTypes("sale").every((t) => t.side === "sale" && t.use)).toBe(true);
    expect(usableTypes().some((t) => ["15", "21", "55", "56", "63", "64"].includes(t.code))).toBe(false);
    expect(vatSide("11")).toBe("sale"); expect(vatSide("57")).toBe("buy"); expect(vatSide("99")).toBeNull();
    expect(vatTypeText("51")).toBe("51 과세"); expect(vatTypeText(null)).toBe("");
  });
  it("분개유형: 카드 유형은 카드, 나머지는 외상. 번호는 1 현금 2 외상 3 혼합 4 카드", () => {
    expect(defaultPay("17")).toBe("card"); expect(defaultPay("57")).toBe("card"); expect(defaultPay("11")).toBe("credit"); expect(defaultPay("61")).toBe("credit");
    expect(PAY_CODES.map((p) => [p.no, p.pay])).toEqual([["1", "cash"], ["2", "credit"], ["3", "mix"], ["4", "card"]]);
  });
  it("공제받지 못하는 까닭은 1~8", () => { expect(NO_DEDUCT.map((r) => r.no)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]); expect(noDeductName("4")).toContain("접대비"); expect(noDeductName("9")).toBeNull(); });
});

describe("부가세 셈", () => {
  it("과세는 10% 반올림, 영세·면세는 0, 음수(반품)도 같은 크기", () => {
    expect(vatOf("11", 1000000)).toBe(100000); expect(vatOf("51", 12345)).toBe(1235); expect(vatOf("51", 12344)).toBe(1234);
    expect(vatOf("12", 1000000)).toBe(0); expect(vatOf("53", 1000000)).toBe(0); expect(vatOf("11", -12345)).toBe(-1235);
  });
  it("부가세가 든 금액을 나눈다 (합은 그대로)", () => {
    expect(splitGross("14", 110000)).toEqual({ supply: 100000, vat: 10000 });
    const s = splitGross("14", 100000); expect(s.supply + s.vat).toBe(100000); expect(s.supply).toBe(90909);
    expect(splitGross("20", 50000)).toEqual({ supply: 50000, vat: 0 });
  });
});

describe("부가세 칸의 문제", () => {
  const v = (over = {}) => ({ type: "51", supply: 100000, vat: 10000, total: 110000, no_deduct: null, ...over });
  it("맞는 것", () => { expect(vatProblems(v())).toEqual([]); expect(vatProblems(v({ type: "12", vat: 0, total: 100000 }))).toEqual([]); expect(vatProblems(v({ supply: -100000, vat: -10000, total: -110000 }))).toEqual([]); });
  it("유형이 없거나 못 쓰는 유형", () => { expect(vatProblems(v({ type: "" }))).toEqual(["유형 번호를 골라 주세요"]); expect(vatProblems(v({ type: "56" }))[0]).toContain("금전"); });
  it("세액 없는 유형에 부가세, 과세에 0, 합계 틀림, 부호 다름", () => {
    expect(vatProblems(v({ type: "53" }))[0]).toContain("부가세가 없는 유형");
    expect(vatProblems(v({ vat: 0, total: 100000 }))[0]).toContain("0원");
    expect(vatProblems(v({ total: 1 })).some((t) => t.includes("합계"))).toBe(true);
    expect(vatProblems(v({ vat: -10000, total: 90000 })).some((t) => t.includes("부호"))).toBe(true);
  });
  it("54 불공은 까닭이 있어야 하고, 다른 유형에는 까닭을 적지 않는다", () => {
    expect(vatProblems(v({ type: "54" }))[0]).toContain("까닭"); expect(vatProblems(v({ type: "54", no_deduct: "4" }))).toEqual([]); expect(vatProblems(v({ no_deduct: "4" }))[0]).toContain("54");
  });
  it("10% 와 많이 다르면 알리기만 한다 (끝전은 넘어간다)", () => { expect(vatNotes({ type: "51", supply: 100000, vat: 10005 })).toEqual([]); expect(vatNotes({ type: "51", supply: 100000, vat: 9000 })).toHaveLength(1); expect(vatNotes({ type: "12", supply: 100000, vat: 0 })).toEqual([]); });
});

describe("장부에 든 거래의 유형 번호", () => {
  const proof = (over = {}) => ({ invoice: null as boolean | null, card: false, cash_receipt: false, deduct: null as boolean | null, proof_type: null, ...over });
  const row = (side: "sale" | "buy", code: string, p = {}, over = {}) => ({ side, code, kind: "auto" as const, proof: proof(p), no_deduct: null, ...over });
  it("손으로 적은 전표는 적은 번호 그대로", () => { expect(tradeType(row("buy", "54", {}, { kind: "manual" }))).toEqual({ code: "54", sure: true }); });
  it("매출: 카드 17·19·18, 현금영수증 22·24·23, 세금계산서 11·12·13, 없으면 14·20", () => {
    expect(tradeType(row("sale", "11", { card: true })).code).toBe("17"); expect(tradeType(row("sale", "12", { card: true })).code).toBe("19"); expect(tradeType(row("sale", "13", { card: true })).code).toBe("18");
    expect(tradeType(row("sale", "11", { cash_receipt: true })).code).toBe("22"); expect(tradeType(row("sale", "12", { cash_receipt: true })).code).toBe("24");
    expect(tradeType(row("sale", "11", { invoice: true }))).toEqual({ code: "11", sure: true });
    expect(tradeType(row("sale", "11", { invoice: false }))).toEqual({ code: "14", sure: true }); expect(tradeType(row("sale", "13", { invoice: false })).code).toBe("20");
    expect(tradeType(row("sale", "12", { invoice: false }))).toMatchObject({ code: "12", sure: false });
  });
  it("세금계산서와 아직 맞춰 보지 않았으면 짐작한 번호에 「확인 전」", () => { expect(tradeType(row("sale", "11"))).toMatchObject({ code: "11", sure: false }); expect(tradeType(row("buy", "53"))).toMatchObject({ code: "53", sure: false }); });
  it("매입: 카드 57·58·59, 현금영수증 61·62, 세금계산서 51·52·53, 공제 못 받으면 54", () => {
    expect(tradeType(row("buy", "51", { card: true, deduct: true }))).toMatchObject({ code: "57", sure: true }); expect(tradeType(row("buy", "51", { card: true }))).toMatchObject({ code: "57", sure: false });
    expect(tradeType(row("buy", "53", { card: true })).code).toBe("58"); expect(tradeType(row("buy", "51", { cash_receipt: true, deduct: true })).code).toBe("61"); expect(tradeType(row("buy", "53", { cash_receipt: true })).code).toBe("62");
    expect(tradeType(row("buy", "51", { invoice: true, deduct: true })).code).toBe("51"); expect(tradeType(row("buy", "51", { invoice: true, deduct: false })).code).toBe("54"); expect(tradeType(row("buy", "52", { invoice: true })).code).toBe("52");
  });
  it("증빙이 없는 과세 매입, 공제받지 않는 카드 매입은 번호가 없다 (신고에 안 들어간다)", () => {
    expect(tradeType(row("buy", "51", { invoice: false })).code).toBeNull(); expect(tradeType(row("buy", "53", { invoice: false })).code).toBe("60");
    expect(tradeType(row("buy", "51", { card: true, deduct: false })).code).toBeNull(); expect(tradeType(row("buy", "52", { cash_receipt: true })).code).toBeNull();
  });
});
