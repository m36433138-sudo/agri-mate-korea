import { describe, expect, it } from "vitest";
import type { PurchaseRow } from "@/lib/purchases";
import {
  adjustmentsNet, cashToPay, emptyLine, fromAiRead, lineKind, lineProblems, machineCandidates, modelScore, parseShortDate,
  partsCompare, recalcLine, settlementFlags, settlementTotals, type Settlement, type SettlementLine,
  type CandidateMachine, type SettlementUnit, unitIncentiveOf, unitSupplyOf, unitTotalOf, fitForAi, halves,
} from "@/lib/yanmarSettlement";

// 모두 지어낸 숫자
const machine = (over: Partial<SettlementLine> = {}): SettlementLine => ({
  ...emptyLine(1), label: "YT1000-A", qty: 2, unit_price: 1000, supply: 2000, vat_incl: 2200,
  incentives: [{ name: "기본장려금", amount: 100, rate: 0.05 }, { name: "대리점평가", amount: 50, rate: null }],
  cash_fee: 66, deduct_bill: 150, deduct_cash: 216, due_bill: 2050, due_bill_on: "2027-01-31", due_cash: 1984, ...over,
});

const purchase = (over: Partial<PurchaseRow> = {}): PurchaseRow => ({
  id: "p1", purchase_date: "2026-03-10", vendor_id: "v", vendor_name: "얀마", kind: "machine", source: "manual", doc_number: null, branch: "장흥",
  supply_amount: 0, vat_amount: 0, total_amount: 0, payment_method: "어음", due_date: null, tax_invoice: false, photo_paths: [], memo: null,
  created_at: "2026-03-10T00:00:00Z", purchase_items: [], ...over,
});

describe("얀마 정산서", () => {
  it("짧은 날짜를 읽는다", () => {
    expect(parseShortDate("(26.11.15)")).toBe("2026-11-15");
    expect(parseShortDate("27.2.8")).toBe("2027-02-08");
    expect(parseShortDate("2026-12-25")).toBe("2026-12-25");
    expect(parseShortDate("모름")).toBeNull();
  });

  it("줄 이름으로 종류를 나눈다", () => {
    expect(lineKind("부품매출", null)).toBe("parts");
    expect(lineKind("유상수리", null)).toBe("repair");
    expect(lineKind("외상매출금", null)).toBe("other");
    expect(lineKind("판촉물매출", 1)).toBe("other");
    expect(lineKind("YH1000-X", 1)).toBe("machine");
    expect(lineKind("PIPE,DIVIDER(6)NEW", 1)).toBe("other");
    expect(lineKind("YNK-AB100", 1, 300_000)).toBe("other");
    expect(lineKind("YK100RK", 1, 2_500_000)).toBe("machine");
  });

  it("계산이 맞는 줄은 문제 없음, 틀린 칸은 알려 준다", () => {
    expect(lineProblems(machine())).toEqual([]);
    expect(lineProblems(machine({ vat_incl: 2300, due_bill: 2150, due_cash: 2084 }))).toContain("공급가×1.1이 VAT포함과 달라요");
    expect(lineProblems(machine({ deduct_bill: 160 }))).toContain("장려금 합이 어음결제시 장려금과 달라요");
    expect(lineProblems(machine({ due_cash: 1900 }))).toContain("현금 수금대상이 VAT포함 − 장려금·수수료와 달라요");
    expect(lineProblems(machine({ qty: null }))).toContain("기계 줄에 대수가 없어요");
  });

  it("합계: 만기일별 어음, 현금으로만 받는 줄", () => {
    const promo: SettlementLine = { ...emptyLine(2, "other"), label: "판촉물매출", qty: 1, supply: 100, vat_incl: 110, due_cash: 110 };
    const t = settlementTotals([machine(), machine({ due_bill_on: "2027-02-28" }), promo]);
    expect(t.machines).toBe(4);
    expect(t.vat_incl).toBe(4510);
    expect(t.bills).toEqual([{ due_on: "2027-01-31", amount: 2050 }, { due_on: "2027-02-28", amount: 2050 }]);
    expect(t.cash_only).toBe(110);
    expect(t.due_cash).toBe(1984 * 2 + 110);
  });

  it("현금으로 낼 돈 = 현금 수금대상 + 이월 + 공제·가산", () => {
    const s = { lines: [machine()], carry_over: 10, adjustments: [{ label: "조기결제수수료", amount: -300, side: "pay" as const }, { label: "50시간비용", amount: 20, side: "collect" as const }] };
    expect(adjustmentsNet(s.adjustments)).toBe(-280);
    expect(cashToPay(s)).toBe(1984 + 10 - 280);
  });

  it("모델 점수: 같음 3, 꼬리 빠짐 2, 머리 빠짐 1", () => {
    expect(modelScore("YT1000-PH", "yt1000ph")).toBe(3);
    expect(modelScore("YT1000-PH", "YT1000")).toBe(2);
    expect(modelScore("YNK-RW100", "RW100")).toBe(1);
    expect(modelScore("YT1000", "YH1000")).toBe(0);
  });

  it("기계 줄 후보: 이 줄에 이은 것 먼저, 다른 줄에 이은 것·범위 밖·다른 모델은 빼고, 같은 지점 매입·매입가 빈 것 먼저", () => {
    const line = machine({ id: "L1", label: "YT1000-A" });
    const m = (id: string, model: string, over: Partial<CandidateMachine> = {}): CandidateMachine => ({
      id, model_name: model, serial_number: `S-${id}`, status: "재고중", machine_type: "새기계", manufacturer: "얀마",
      entry_date: "2026-03-10", sale_date: null, purchase_price: null, customer_name: null, purchase: null, ...over,
    });
    const ms = [
      m("a", "YT1000-A", { purchase_price: 5000 }),
      m("b", "YT1000-A"),
      m("c", "YT1000-A", { purchase: { item_id: "i", amount: 0, purchase_date: "2026-03-09", branch: "장흥", payment: "어음" } }),
      m("d", "YT1000", { entry_date: "2025-01-01" }),
      m("e", "YH2000"),
      m("f", "YT1000-A"),
      m("g", "YT1000"),
    ];
    const units: SettlementUnit[] = [
      { id: "u1", line_id: "L1", machine_id: "d", purchase_item_id: null, unit_supply: 1, unit_total: 1, price_set: true, item_set: false },
      { id: "u2", line_id: "OTHER", machine_id: "f", purchase_item_id: null, unit_supply: 1, unit_total: 1, price_set: true, item_set: false },
    ];
    const c = machineCandidates(line, "2026-03-01", "장흥", ms, units);
    expect(c.map((x) => x.id)).toEqual(["d", "c", "b", "a", "g"]);
    expect(c[1].sameBranch).toBe(true);
    expect(c[3].unpriced).toBe(false);
  });

  it("한 대 값: 공급가는 기계 매입가로, VAT포함은 매입 전표로, 장려금은 따로", () => {
    const l = machine({ qty: 2, supply: 2001, vat_incl: 2201, deduct_bill: 101 });
    expect(unitSupplyOf(l)).toBe(1001);
    expect(unitTotalOf(l)).toBe(1101);
    expect(unitIncentiveOf(l)).toBe(51);
  });

  it("부품매출은 그 달·그 지점 얀마 부품 명세서 공급가 합(반품 뺌)과 비교", () => {
    const parts = { ...emptyLine(3, "parts"), label: "부품매출", qty: null, supply: 1000, vat_incl: 1100 };
    const ps = [
      purchase({ id: "1", kind: "parts", purchase_date: "2026-03-02", supply_amount: 700, total_amount: 770 }),
      purchase({ id: "2", kind: "parts", purchase_date: "2026-03-30", supply_amount: 400, total_amount: 440 }),
      purchase({ id: "3", kind: "parts", purchase_date: "2026-03-15", supply_amount: 50, total_amount: 55, is_return: true }),
      purchase({ id: "4", kind: "parts", purchase_date: "2026-04-01", supply_amount: 999, total_amount: 1099 }),
      purchase({ id: "5", kind: "parts", purchase_date: "2026-03-05", branch: "강진", supply_amount: 999, total_amount: 1099 }),
    ];
    const r = partsCompare(parts, "2026-03-01", "장흥", ps);
    expect(r.statements).toBe(1050);
    expect(r.diff).toBe(-50);
    expect(r.count).toBe(3);
  });

  it("카드에 띄울 것: 계산 틀린 줄, 아직 못 이은 대수, 부품 차이", () => {
    const s: Settlement = {
      id: "S", settle_month: "2026-03-01", branch: "장흥", carry_over: 0, bill_cash_fee: 0, e_bill_issue_on: null, cash_due_on: null,
      adjustments: [], file_path: null, source: "manual", note: null,
      lines: [machine({ id: "L1" }), { ...emptyLine(2, "parts"), id: "L2", label: "부품매출", qty: null, supply: 100, vat_incl: 110 }],
    };
    const f = settlementFlags(s, [], [{ id: "u", line_id: "L1", machine_id: "m", purchase_item_id: null, unit_supply: 1, unit_total: 1, price_set: true, item_set: false }]);
    expect(f).toEqual({ wrongLines: 0, unlinked: 1, partsDiff: null, partsNoStatements: true });
  });

  it("AI 판독 → 편집할 정산서: 지점·달·부호·날짜", () => {
    const s = fromAiRead({
      is_settlement: true, month: "2026-3", dealer: "강진대리점", carry_over: 0, bill_cash_fee: null, e_bill_issue_on: "26.06.25", cash_due_on: "(26.05.15)",
      adjustments: [{ label: "조기결제수수료", amount: 300, side: "pay" }, { label: "50시간비용", amount: -20, side: "collect" }],
      lines: [{ label: "YT1000-A", unit_price: 10_000_000, qty: 2, supply: 20_000_000, vat_incl: 22_000_000, incentives: [{ name: "기본장려금", amount: 1_000_000, rate: 0.05 }],
        cash_fee: 660_000, deduct_bill: 1_000_000, deduct_cash: 1_660_000, due_bill: 21_000_000, due_bill_on: "26.07.31", due_cash: 20_340_000, extra: [], note: null }],
    }, "장흥");
    expect(s.settle_month).toBe("2026-03-01");
    expect(s.branch).toBe("강진");
    expect(s.cash_due_on).toBe("2026-05-15");
    expect(s.adjustments.map((a) => a.amount)).toEqual([-300, 20]);
    expect(s.lines[0].kind).toBe("machine");
    expect(s.lines[0].due_bill_on).toBe("2026-07-31");
    expect(lineProblems(s.lines[0])).toEqual([]);
  });

  it("공급가를 고치면 VAT포함·수금대상이 따라간다 (직접 바꾼 칸은 그대로)", () => {
    const prev = machine();
    const next = recalcLine(prev, { ...prev, supply: 3000 });
    expect(next.vat_incl).toBe(3300);
    expect(next.due_bill).toBe(3300 - 150);
    expect(next.due_cash).toBe(3300 - 216);
    const typed = recalcLine({ ...prev, vat_incl: 9999 }, { ...prev, vat_incl: 9999, supply: 3000 });
    expect(typed.vat_incl).toBe(9999);
  });

  it("AI에 보낼 그림 크기: 긴 변 2576, 칸 수 4784 안, 작은 그림은 그대로", () => {
    const a = fitForAi(3100, 1700);
    expect(a.w).toBeLessThanOrEqual(2576);
    expect(Math.ceil(a.w / 28) * Math.ceil(a.h / 28)).toBeLessThanOrEqual(4784);
    const b = fitForAi(3100, 2080);
    expect(Math.ceil(b.w / 28) * Math.ceil(b.h / 28)).toBeLessThanOrEqual(4784);
    expect(Math.abs(b.w / b.h - 3100 / 2080)).toBeLessThan(0.01);
    expect(fitForAi(800, 600)).toEqual({ w: 800, h: 600 });
    const [all, left, right] = halves(1000);
    expect(all).toEqual({ x: 0, width: 1000 });
    expect(left.width).toBe(540);
    expect(right.x + right.width).toBe(1000);
    expect(right.x).toBe(460);
  });
});
