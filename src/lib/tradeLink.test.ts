import { describe, expect, it } from "vitest";
import { dayText, linkNotes, priceText, saleParams, suggestTaken, takenKey, takenParams, type LinkPreview, type TakenOption } from "./tradeLink";
import { emptySaleForm, salePayload, saleProblems, saleSummary } from "./machineSale";

const taken = (p: Partial<TakenOption>): TakenOption => ({ trade_in_id: "t1", machine_id: "m1", model: "YR8D", serial: null, status: "재고중", date: "2026-06-01", price: 0, ...p });

describe("보상 중고 잇기", () => {
  it("이력이 있으면 이력으로, 중고 입고로 넣은 재고면 기계로 가리킨다", () => {
    expect(takenParams(takenKey(taken({})))).toEqual({ trade_in_id: "t1", machine_id: null });
    expect(takenParams(takenKey(taken({ trade_in_id: null })))).toEqual({ trade_in_id: null, machine_id: "m1" });
    expect(saleParams("m:x")).toEqual({ sale_id: null, sale_machine_id: "x" });
  });

  it("0원·1원으로 적어 둔 인수가는 빈칸, 날짜는 읽기 쉽게", () => {
    expect([0, 1, null, 3_000_000].map(priceText)).toEqual(["", "", "", "3000000"]);
    expect([dayText("2026-06-01", "2026-12-24"), dayText("2025-11-03", "2026-12-24")]).toEqual(["6월 1일", "2025년 11월 3일"]);
  });

  it("판매일에 가까운 중고부터 권하고 1년 넘은 것은 안 권한다", () => {
    const list = [taken({ trade_in_id: "old", date: "2025-03-01" }), taken({ trade_in_id: "june" }), taken({ trade_in_id: "dec", date: "2026-12-10" })];
    expect(suggestTaken(list, "2026-12-22").map((t) => t.trade_in_id)).toEqual(["dec", "june"]);
  });

  it("미리보기 말: 원장에 적히는 날, 전환일 전, 0원, 떼기", () => {
    const p: LinkPreview = { trade_in_id: "t", machine_id: "m", before: 5000, after: 4200, ledger_date: "2026-12-26", switch_date: "2026-12-24" };
    expect(linkNotes(p, "link", 800)[0]).toContain("2026-12-26");
    expect(linkNotes({ ...p, after: 5000, ledger_date: null }, "link", 800)[0]).toContain("천년경영");
    expect(linkNotes(p, "link", 0)[0]).toContain("0원");
    expect(linkNotes({ ...p, after: 5000 }, "unlink", 0)[1]).toContain("안 바뀌어요");
  });

  it("판매 창: 이미 받아 둔 중고를 고르면 새로 들이지 않고 그 기록을 넘긴다", () => {
    const f = emptySaleForm("2026-12-22", "40000000");
    Object.assign(f, { customerId: "c", customerLabel: "고객가 (010)" });
    f.tradeIn = { ...f.tradeIn, on: true, mode: "taken" };
    expect(saleProblems(f)).toEqual(["이미 받아 둔 중고에서 골라 주세요", "보상가(쳐 준 값)를 넣어 주세요. 값을 안 쳐 줬으면 0을 적어요"]);
    f.tradeIn = { ...f.tradeIn, takenKey: "h:t1", price: "8,000,000" };
    expect(saleProblems(f)).toEqual([]);
    expect(salePayload(f, "new").trade_in).toEqual({ mode: "taken", trade_in_id: "t1", machine_id: null, price: 8_000_000 });
    expect(saleSummary(f)).toBe("고객가에게 4,000만원 판매 · 받아 둔 중고를 보상 중고로 이음");
    expect(saleProblems({ ...f, buyerMode: "unknown" })).toContain("받아 둔 중고를 이으려면 기존 고객을 골라 주세요");
  });
});
