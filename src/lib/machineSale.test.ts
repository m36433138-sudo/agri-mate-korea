import { describe, expect, it } from "vitest";
import { emptySaleForm, salePayload, saleProblems, saleSummary, type SaleForm } from "./machineSale";

const F = (p: Partial<SaleForm> = {}): SaleForm => ({ ...emptySaleForm("2026-12-02", "23000000"), ...p });

describe("판매 처리", () => {
  it("구매자 세 가지: 기존·새 고객(연락처 없어도)·이름 모름", () => {
    expect(saleProblems(F())).toEqual(["구매자(고객)를 골라 주세요"]);
    expect(saleProblems(F({ buyerMode: "new", newName: "박새손" }))).toEqual([]);
    expect(saleProblems(F({ buyerMode: "unknown" }))).toEqual([]);
    expect(saleProblems(F({ buyerMode: "unknown" }), true)).toEqual(["고객 연결은 고객을 골라야 해요"]);
    expect(salePayload(F({ buyerMode: "new", newName: " 박새손 ", newPhone: "" }), "m1").buyer).toEqual({ mode: "new", name: "박새손", phone: "", address: null });
    expect(salePayload(F({ buyerMode: "unknown", unknownName: "장날 손님" }), "m1").buyer).toEqual({ mode: "unknown", name: "장날 손님" });
  });

  it("보상 중고: 새로 적기는 모델·보상가, 얀마는 제조번호까지, 구매자 기계 고르기는 기존 고객만", () => {
    const t = { on: true, mode: "new" as const, machineId: "", model: "", manufacturer: "얀마", classification: "농업용트랙터", serial: "", price: "" };
    expect(saleProblems(F({ buyerMode: "unknown", tradeIn: t }))).toEqual(["보상 중고 모델명을 적어 주세요", "얀마 보상 중고는 제조번호를 적어 주세요", "보상가(매입가)를 넣어 주세요"]);
    expect(saleProblems(F({ buyerMode: "unknown", tradeIn: { ...t, model: "L5018", manufacturer: "구보다", price: "9,000,000" } }))).toEqual([]);
    expect(saleProblems(F({ buyerMode: "unknown", tradeIn: { ...t, mode: "existing", price: "1" } }))).toEqual(["구매자 기계에서 고르려면 기존 고객을 골라 주세요"]);
    const p = salePayload(F({ buyerMode: "existing", customerId: "c1", tradeIn: { ...t, mode: "existing", machineId: "m9", price: "6,000,000" } }), "m1");
    expect(p.trade_in).toEqual({ mode: "existing", machine_id: "m9", price: 6_000_000 });
    expect(salePayload(F({ tradeIn: { ...t, on: false } }), "m1").trade_in).toBeNull();
  });

  it("전 주인: 이미 고객으로 이어져 있으면 다시 등록하지 않는다", () => {
    const po = { name: "김영수", phone: "010-1111-2222", fuel: "done" as const, register: true, linked: true };
    expect(salePayload(F({ prevOwner: po }), "m1").prev_owner).toEqual({ name: "김영수", phone: "010-1111-2222", fuel_card_status: "done", register: false });
    expect(salePayload(F({ prevOwner: { ...po, linked: false } }), "m1").prev_owner?.register).toBe(true);
  });

  it("타사기계 고객 연결은 판매가 없이", () => {
    const p = salePayload(F({ customerId: "c1", price: "" }), "m1", true);
    expect(saleProblems(F({ customerId: "c1", price: "" }), true)).toEqual([]);
    expect(p).toMatchObject({ link_only: true, sale_price: null, trade_in: null });
  });

  it("요약", () => {
    expect(saleSummary(F({ customerId: "c1", customerLabel: "김영수 (010-1111-2222)" }))).toBe("김영수에게 2,300만원 판매");
    expect(saleSummary(F({ buyerMode: "unknown", tradeIn: { on: true, mode: "new", machineId: "", model: "l5018", manufacturer: "구보다", classification: "", serial: "", price: "1" } })))
      .toBe("이름 모름에게 2,300만원 판매 · 보상 중고 L5018 재고 등록");
  });
});
