import { describe, expect, it } from "vitest";
import { repairDocNumber, repairPaid, repairSettleHint, repairToStatement, type RepairForStatement, type RepairSettlement } from "./repairStatement";
import { statementHtml } from "./printPartSale";

const posted = (p: Partial<Extract<RepairSettlement, { state: "posted" }>> = {}): RepairSettlement => ({ state: "posted", charged: 140000, paid: 140000, discount: 0, owed: 0, ...p });
const base: RepairForStatement = {
  settlement: posted(),
  id: "ab12cd34-0000", repair_date: "2026-11-25", repair_content: "유압 호스 교체", technician: "직원가",
  labor_cost: 50000, total_cost: 140000, notes: null,
  machine: { model_name: "YT5113A", serial_number: "TJB14104" }, customer: { name: "고객가", phone: "010-1111-2222", address: "강진군" },
  parts: [{ part_number: "1E8420-55430", part_name: "유압호스", quantity: 2, unit_price: 45000 }],
};

describe("수리 거래명세서", () => {
  it("부품 + 공임 줄, 다 받았으면 완납", () => {
    const d = repairToStatement(base);
    expect(repairDocNumber(base)).toBe("RP-261125-AB12");
    expect(d.lines.map((l) => [l.name, l.amount])).toEqual([["유압호스", 90000], ["공임 (직원가)", 50000]]);
    expect(d).toMatchObject({ subtotal: 140000, total: 140000, paid: 140000, payLabel: "완납" });
    expect(d.notes).toContain("YT5113A (TJB14104)");
  });
  it("법인 등 다른 고객에게 청구하면 그 고객 앞으로, 비고에 기계 주인", () => {
    const d = repairToStatement({ ...base, customer: { name: "법인가(주)", phone: null, address: null }, machineOwner: "고객가" });
    expect(d.buyerName).toBe("법인가(주)");
    expect(d.notes).toContain("YT5113A (TJB14104) · 기계 주인 고객가");
  });
  it("외상 수리는 「외상 · 미수금 전액 · 청구합니다」 (0067 뒤로 완납으로 찍히던 것)", () => {
    const d = repairToStatement({ ...base, settlement: posted({ paid: 0, owed: 500000 }) });
    expect(d).toMatchObject({ paid: 0, due: 140000, payLabel: "외상" });
    const html = statementHtml(d);
    expect(html).toContain("정히 청구합니다");
    expect(html).toContain("<span>미수금</span><b>140,000원</b>");
    expect(html).not.toContain("영수합니다");
  });
  it("덜 받았으면 남은 돈만, 할인은 받은 돈이 아니다", () => {
    expect(repairToStatement({ ...base, settlement: posted({ paid: 40000, owed: 100000 }) })).toMatchObject({ paid: 40000, due: 100000, payLabel: "일부 입금" });
    const d = repairToStatement({ ...base, settlement: posted({ paid: 130000, discount: 10000, owed: 0 }) });
    expect(d).toMatchObject({ total: 140000, paid: 130000, due: 0, payLabel: "완납 · 할인 10,000원" });
    expect(statementHtml(d)).toContain("정히 영수합니다");
    expect(statementHtml(d)).toContain("<span>미수금</span><b>0원</b>");
  });
  it("입금전표로 계정에 통째로 낸 돈: 계정에 남은 돈보다 많이 청구하지 않는다", () => {
    expect(repairPaid(posted({ paid: 0, owed: 0 }))).toMatchObject({ paid: 140000, due: 0 });
    expect(repairPaid(posted({ paid: 0, owed: -30000 }))).toMatchObject({ due: 0 });
    expect(repairPaid(posted({ paid: 0, owed: 60000 }))).toMatchObject({ paid: 80000, due: 60000 });
    expect(repairPaid(posted({ paid: 40000, owed: 900000 }))).toMatchObject({ paid: 40000, due: 100000 });
  });
  it("받은 돈을 알 수 없으면(전환일 전·재고 기계·0원) 금액만 찍고 영수·청구라고 하지 않는다", () => {
    for (const settlement of [{ state: "before" }, { state: "stock" }, { state: "none" }] as RepairSettlement[]) {
      const d = repairToStatement({ ...base, settlement });
      expect(d).toMatchObject({ total: 140000, due: null, payLabel: "-" });
      const html = statementHtml(d);
      expect(html).toContain("위와 같이 거래하였습니다");
      expect(html).toContain("<span>받은 금액</span><b>-</b>");
      expect(html).not.toMatch(/정히 (영수|청구)/);
    }
    expect(repairToStatement({ ...base, total_cost: 0, settlement: posted({ charged: 0, paid: 0, owed: 70000 }) })).toMatchObject({ total: 0, due: null });
    expect(repairSettleHint({ settlement: { state: "before" } })).toContain("전환일 전");
    expect(repairSettleHint({ settlement: posted({ paid: 0, owed: 60000 }) })).toContain("남은 돈 60,000원");
  });
  it("무상(서비스): 원래 금액을 남기고 합계 0원, 영수", () => {
    const d = repairToStatement({ ...base, total_cost: 0, is_free_service: true, waived_amount: 140000, free_reason: "보증기간 내 불량" });
    expect(d).toMatchObject({ total: 0, payLabel: "무상(서비스)", freeService: { waived: 140000, reason: "보증기간 내 불량" } });
    const html = statementHtml(d);
    expect(html).toContain("무 상 (서 비 스)");
    expect(html).toContain("140,000원을 무상으로");
    expect(html).toContain("보증기간 내 불량");
    expect(html).toContain("정히 영수합니다");
  });
});
