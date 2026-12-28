import { describe, expect, it } from "vitest";
import {
  mistakenSale, onWalkinBook, restoredNotes,
  daysSince, emptyReturnForm, returnStats, emptySaleForm, returnPayload, returnProblems, returnRefund, suggestedRefund, saleEventLabel, salePayload, saleProblems, saleSummary,
  type ReturnForm, type SaleForm,
} from "./machineSale";

const F = (p: Partial<SaleForm> = {}): SaleForm => ({ ...emptySaleForm("2026-12-02", "23000000"), ...p });

describe("판매 처리", () => {
  it("구매자 세 가지: 기존·새 고객(연락처 없어도)·이름 모름", () => {
    expect(saleProblems(F())).toEqual(["구매자(고객)를 골라 주세요"]);
    expect(saleProblems(F({ buyerMode: "new", newName: "새손님" }))).toEqual([]);
    expect(saleProblems(F({ buyerMode: "unknown" }))).toEqual([]);
    // 1원으로 팔았다가 다시 들이는 것을 막는다 (0원 = 값을 안 받음은 된다)
    expect(saleProblems({ ...F({ buyerMode: "unknown" }), price: "1" })[0]).toContain("판매가가 1원이에요");
    expect(saleProblems({ ...F({ buyerMode: "unknown" }), price: "0" })).toEqual([]);
    expect(saleProblems({ ...F({ buyerMode: "unknown" }), price: "10000" })).toEqual([]);
    expect(saleProblems(F({ buyerMode: "unknown" }), true)).toEqual(["고객 연결은 고객을 골라야 해요"]);
    expect(salePayload(F({ buyerMode: "new", newName: " 새손님 ", newPhone: "" }), "m1").buyer).toEqual({ mode: "new", name: "새손님", phone: "", address: null });
    expect(salePayload(F({ buyerMode: "unknown", unknownName: "장날 손님" }), "m1").buyer).toEqual({ mode: "unknown", name: "장날 손님" });
  });

  it("이름 모름은 장부 전환일 뒤면 현장 손님 장부에: 지점과 받은 방법을 묻는다", () => {
    const u = F({ buyerMode: "unknown" });
    expect(onWalkinBook(u, "2026-12-01")).toBe(true);
    expect(onWalkinBook({ ...u, date: "2026-11-30" }, "2026-12-01")).toBe(false);
    expect(onWalkinBook(F(), "2026-12-01")).toBe(false);
    expect(onWalkinBook(u, null)).toBe(false);
    expect(saleProblems(u, false, true)).toEqual(["어느 지점에서 팔았는지 골라 주세요", "돈을 어떻게 받았는지 골라 주세요 (외상이면 새 고객으로 등록해요)"]);
    const ok = { ...u, walkin: { branch: "장흥", method: "현금" } };
    expect(saleProblems(ok, false, true)).toEqual([]);
    expect(salePayload(ok, "m1", false, true).walkin).toEqual({ branch: "장흥", method: "현금" });
    expect(salePayload(ok, "m1")).not.toHaveProperty("walkin");
  });

  it("보상 중고: 새로 적기는 모델·보상가, 얀마는 제조번호까지, 구매자 기계 고르기는 기존 고객만", () => {
    const t = { on: true, mode: "new" as const, machineId: "", takenKey: "", model: "", manufacturer: "얀마", classification: "농업용트랙터", serial: "", price: "" };
    expect(saleProblems(F({ buyerMode: "unknown", tradeIn: t }))).toEqual(["보상 중고 모델명을 적어 주세요", "얀마 보상 중고는 제조번호를 적어 주세요", "보상가(쳐 준 값)를 넣어 주세요. 값을 안 쳐 줬으면 0을 적어요"]);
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
    expect(saleSummary(F({ buyerMode: "unknown", tradeIn: { on: true, mode: "new", machineId: "", takenKey: "", model: "l5018", manufacturer: "구보다", classification: "", serial: "", price: "1" } })))
      .toBe("이름 모름에게 2,300만원 판매 · 보상 중고 L5018 재고 등록");
  });
});

describe("판매 취소(반납)", () => {
  const T = [{ machineId: "t1", model: "EF453T", price: 6_000_000, status: "재고중" }];
  const R = (p: Partial<ReturnForm> = {}): ReturnForm => ({ ...emptyReturnForm("2026-12-05"), reason: "마음에 안 듦", ...p });

  it("환불액 = 판매가 − 공제 − 돌려주는 보상 중고값", () => {
    expect(returnRefund(23_000_000, "500,000", T, { t1: "back" })).toBe(16_500_000);
    expect(returnRefund(23_000_000, "500000", T, { t1: "keep" })).toBe(22_500_000);
    expect(returnRefund(1_000, "5,000", [], {})).toBe(0);
    // 아직 안 받은 돈은 돌려줄 돈이 아니다. 잔액을 모르면 전액, 선수(마이너스 잔액)면 전액
    expect([suggestedRefund(30_000_000, 0), suggestedRefund(30_000_000, 30_000_000), suggestedRefund(30_000_000, 100_000_000), suggestedRefund(30_000_000, 10_000_000), suggestedRefund(30_000_000, -5), suggestedRefund(30_000_000, null)])
      .toEqual([30_000_000, 0, 0, 20_000_000, 30_000_000, 30_000_000]);
  });

  it("빠진 것: 사유, 반납일이 판매일보다 빠름, 보상 중고 고르기, 이미 팔린 보상 중고", () => {
    expect(returnProblems(R({ reason: " " }), [], "2026-12-01")).toEqual(["반납 사유를 적어 주세요"]);
    expect(returnProblems(R({ date: "2026-11-30" }), [], "2026-12-01")).toEqual(["반납일이 판매일(2026-12-01)보다 빨라요"]);
    expect(returnProblems(R(), T, "2026-12-01")).toEqual(["보상 중고 EF453T을(를) 돌려줄지 우리가 가질지 골라 주세요"]);
    expect(returnProblems(R({ tradeIns: { t1: "back" } }), [{ ...T[0], status: "판매완료" }], "2026-12-01")).toEqual(["보상 중고 EF453T은(는) 이미 재고가 아니라 돌려줄 수 없어요"]);
    expect(returnProblems(R({ tradeIns: { t1: "keep" } }), [{ ...T[0], status: "판매완료" }], "2026-12-01")).toEqual([]);
    // 돌려준 돈이 있으면 방법도 (세무사 자료에 「현금」인지 「통장」인지 남게)
    expect(returnProblems(R(), [], "2026-12-01", 3_000_000)).toEqual(["돈을 어떻게 돌려줬는지 골라 주세요"]);
    expect(returnProblems(R({ method: "계좌이체" }), [], "2026-12-01", 3_000_000)).toEqual([]);
    expect(returnPayload(R({ method: "계좌이체" }), "m1", 3_000_000, []).refund_method).toBe("계좌이체");
    expect(returnPayload(R({ method: "계좌이체", refund: "0", refundTouched: true }), "m1", 3_000_000, [])).not.toHaveProperty("refund_method");
    expect(returnProblems(R({ refundTouched: true, refund: "" }), [], null)).toEqual(["환불액을 넣어 주세요 (안 돌려주면 0)"]);
  });

  it("보내는 값: 직접 고친 환불액이 우선, 면세유는 「모름」이면 다시 확인(정리 전)", () => {
    const p = returnPayload(R({ deduction: "500,000", tradeIns: { t1: "back" } }), "m1", 23_000_000, T);
    expect(p).toMatchObject({ machine_id: "m1", refund_amount: 16_500_000, deduction: 500_000, fuel_moved: true, trade_ins: [{ machine_id: "t1", action: "back" }] });
    expect(returnPayload(R({ refund: "10,000,000", refundTouched: true, fuel: "no" }), "m1", 23_000_000, []).refund_amount).toBe(10_000_000);
    expect(returnPayload(R({ fuel: "no" }), "m1", 1, []).fuel_moved).toBe(false);
  });

  it("판매 뒤 며칠, 이력 글자", () => {
    expect(daysSince("2026-11-01", "2026-12-05")).toBe(34);
    expect(daysSince(null, "2026-12-05")).toBeNull();
    expect(saleEventLabel("return")).toBe("판매 취소(반납)");
    expect(saleEventLabel("trade_in_back")).toBe("보상 중고 돌려줌");
  });
});

describe("판매 실적의 반납", () => {
  it("기간 안 반납만, 최근 것부터, 환불·공제 합계", () => {
    const rows = [
      { event_date: "2026-11-30", price: 16_500_000, deduction: 500_000 },
      { event_date: "2026-12-03", price: 8_000_000, deduction: null },
      { event_date: "2026-12-01", price: 0, deduction: 300_000 },
    ];
    const s = returnStats(rows, "2026-12-01", "2026-12-31");
    expect(s.count).toBe(2);
    expect(s.refund).toBe(8_000_000);
    expect(s.deduction).toBe(300_000);
    expect(s.list.map((r) => r.event_date)).toEqual(["2026-12-03", "2026-12-01"]);
    expect(returnStats([], "2026-01-01", "2026-12-31")).toMatchObject({ count: 0, refund: 0, deduction: 0 });
  });
});

describe("잘못 누른 판매 되돌리기", () => {
  const h = (event_type: string, event_date: string, created_at: string) => ({ event_type, event_date, created_at });
  const old = h("trade_in", "2026-03-10", "2026-12-23T09:00"), sale = h("sale", "2026-12-28", "2026-12-28T08:17"), back = h("trade_in", "2026-12-28", "2026-12-28T08:18");
  it("팔고 그날 바로 다시 들인 기계만 권한다 (순서는 저장한 때로)", () => {
    expect(mistakenSale([back, sale, old])).toBe(sale);
    expect(mistakenSale([sale, old])).toBeNull();
    expect(mistakenSale([old, sale, { ...back, event_date: "2026-12-30" }])).toBeNull();
    expect(mistakenSale([old, sale, back, h("sale", "2026-12-29", "2026-12-29T10:00")])).toBeNull();
    expect(mistakenSale([old, sale, back, h("owner_change", "2026-12-29", "2026-12-29T10:00")])).toBe(sale); // 거래가 아닌 기록은 상관없다
    expect(mistakenSale(undefined)).toBeNull();
  });
  it("같이 되돌아오는 칸을 말로 알려 준다", () => {
    expect(restoredNotes({ storage_location: "강진 얀마", purchase_price: 17000000 })).toEqual(["보관 위치 강진 얀마, 매입가 17,000,000원도 팔기 전대로 돌아와요"]);
    expect(restoredNotes({ notes: "키 두 개" })).toEqual([]);
  });
});
