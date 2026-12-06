import { describe, expect, it } from "vitest";
import { signedWon, slipLineAmount, slipLineQty, slipMoney, slipResultText } from "./ledgerSlip";
import { mjOverlaps, mjHitText, mjWindow, overlapAdvice, overlapMinusPreset } from "./mjOverlap";
import { buildLedger, ledgerToStatement, similarLedgerLines, type LedgerLine } from "./customerLedger";

const L = (p: Partial<{ qty: string; price: string; minus: boolean }>) => ({ qty: "1", price: "", ...p });

describe("거래 입력 빼기(−) 줄", () => {
  it("빼기 줄은 음수 금액·음수 수량", () => {
    expect(slipLineAmount(L({ price: "7,000,000", minus: true }))).toBe(-7_000_000);
    expect(slipLineQty(L({ qty: "2", minus: true }))).toBe(-2);
    expect(slipLineAmount(L({ qty: "2", price: "15000" }))).toBe(30_000);
  });

  it("손님 A: 잔액 700만원에 「중고 트랙터 반납」 −700만원 → 잔액에서 700만원 빠짐", () => {
    const m = slipMoney([L({ price: "7000000", minus: true })], "", "");
    expect(m).toMatchObject({ plus: 0, minus: 7_000_000, total: -7_000_000, paid: 0, refund: 0, balanceChange: -7_000_000 });
    expect(slipResultText(m)).toBe("잔액에서 7,000,000원이 빠졌어요.");
  });

  it("합계가 음수면 받은 돈은 무시하고, 돌려준 돈은 뺀 금액까지만", () => {
    const m = slipMoney([L({ price: "50000", minus: true })], "10000", "80000");
    expect(m.paid).toBe(0);
    expect(m.refund).toBe(50_000);
    expect(m.balanceChange).toBe(0);
    expect(slipResultText(m)).toBe("손님에게 50,000원을 돌려줬어요. 잔액은 그대로예요.");
    const part = slipMoney([L({ price: "50000", minus: true })], "", "20000");
    expect(part.balanceChange).toBe(-30_000);
    expect(slipResultText(part)).toBe("잔액에서 30,000원이 빠졌어요. (그 자리에서 20,000원 돌려줌)");
  });

  it("더하기·빼기를 섞으면 합계로: 새 부품 10만 − 헌 부품 3만, 7만 받음", () => {
    const m = slipMoney([L({ price: "100000" }), L({ price: "30000", minus: true })], "70000", "");
    expect(m).toMatchObject({ plus: 100_000, minus: 30_000, total: 70_000, paid: 70_000, refund: 0, balanceChange: 0 });
    expect(slipResultText(m)).toBe("모두 받은 거래예요.");
    expect(slipResultText(slipMoney([L({ price: "100000" })], "40000", ""))).toBe("외상 60,000원은 거래 원장 잔액에 더해졌어요.");
  });

  it("음수 표시", () => {
    expect(signedWon(-7_000_000)).toBe("−7,000,000원");
    expect(signedWon(1234)).toBe("1,234원");
  });

  it("원장: 빼기 줄은 잔액을 줄이고, 두 번 적기 경고에는 안 걸린다", () => {
    const line = (p: Partial<LedgerLine>): LedgerLine => ({
      key: "k", date: "2026-12-03", kind: "sale", source: "app", group: "app:s1", code: null, name: "x", spec: null, qty: 1, unit: null,
      unitPrice: 0, supply: 0, vat: 0, total: 0, paid: 0, discount: 0, isFree: false, waived: 0, time: null, book: "app", ...p,
    });
    const v = buildLedger([
      line({ key: "c", kind: "carry", total: 7_000_000, date: "2026-11-30", book: "new", account: "new:1" }),
      line({ key: "a", name: "중고 트랙터 반납", qty: -1, unitPrice: 7_000_000, total: -7_000_000 }),
    ], "2026-12-01", "2026-12-31");
    expect(v.opening).toBe(7_000_000);
    expect(v.closing).toBe(0);
    expect(similarLedgerLines([{ entry_date: "2026-12-03", item_name: "중고 트랙터", total_amount: 7_000_000, origin_type: "machine", origin_id: "m1" }], [-7_000_000])).toEqual([]);
  });

  it("빼기 전표의 거래명세서는 「차감」", () => {
    const d = ledgerToStatement([{
      key: "a", date: "2026-12-03", kind: "sale", source: "app", group: "app:s1", code: null, name: "중고 트랙터 반납", spec: null, qty: -1, unit: null,
      unitPrice: 7_000_000, supply: -6_363_636, vat: -636_364, total: -7_000_000, paid: 0, discount: 0, isFree: false, waived: 0, time: null,
    }], { name: "손님 A" });
    expect(d.total).toBe(-7_000_000);
    expect(d.payLabel).toBe("차감 (반납·반품)");
  });
});

describe("천년경영 겹침", () => {
  const mj = [
    { entry_date: "2026-08-10", item_name: "중고콤바인-전주인", total_amount: 48_000_000 },
    { entry_date: "2026-09-01", item_name: "엔진오일", total_amount: 60_000 },
    { entry_date: "2026-09-01", item_name: "공임", total_amount: 90_000 },
    { entry_date: "2026-10-02", item_name: "필터", total_amount: 150_000 },
  ];

  it("손님 B: 판매가 4,800만원 = 8/10 천년경영 「중고콤바인」", () => {
    const h = mjOverlaps(mj, [48_000_000]);
    expect(h).toEqual([{ date: "2026-08-10", names: "중고콤바인-전주인", amount: 48_000_000, kind: "line" }]);
    expect(mjHitText(h[0])).toBe("2026-08-10 천년경영 「중고콤바인-전주인」 48,000,000원");
  });

  it("그날 합계로도 찾고, 10만원 밑은 안 본다", () => {
    expect(mjOverlaps(mj, [150_000])).toEqual([
      { date: "2026-10-02", names: "필터", amount: 150_000, kind: "line" },
      { date: "2026-09-01", names: "엔진오일 외 1줄 (그날 합계)", amount: 150_000, kind: "day" },
    ]);
    expect(mjOverlaps(mj, [60_000])).toEqual([]);
    expect(mjOverlaps(mj, [-48_000_000])).toEqual([]);
  });

  it("미수 함께로 두 장부를 같이 볼 때 그날 합계는 장부마다 따로 낸다", () => {
    const two = [
      { entry_date: "2026-09-05", item_name: "오일", total_amount: 100_000, owner: "son" },
      { entry_date: "2026-09-05", item_name: "필터", total_amount: 100_000, owner: "dad" },
      { entry_date: "2026-09-06", item_name: "벨트", total_amount: 120_000, owner: "dad" },
      { entry_date: "2026-09-06", item_name: "공임", total_amount: 80_000, owner: "dad" },
    ];
    expect(mjOverlaps(two, [200_000])).toEqual([{ date: "2026-09-06", names: "벨트 외 1줄 (그날 합계)", amount: 200_000, kind: "day" }]);
  });

  it("비교 기간은 전환일 전 1년 (전환일은 빼고)", () => {
    expect(mjWindow("2026-12-01")).toEqual(["2025-12-01", "2026-12-01"]);
  });

  it("100만원 아래는 전환일 전 60일 안만 본다 (공임 10만원 같은 우연은 거른다)", () => {
    // 전환일 2026-12-01 → 60일 전 2026-10-02부터
    expect(mjOverlaps(mj, [150_000], undefined, "2026-12-01")).toEqual([
      { date: "2026-10-02", names: "필터", amount: 150_000, kind: "line" },
    ]);
    // 큰 금액은 1년 안 전부
    expect(mjOverlaps(mj, [48_000_000], undefined, "2026-12-01")).toHaveLength(1);
  });

  it("(−)로 지우기: 같은 금액 빼기 줄 한 장", () => {
    const p = overlapMinusPreset({ origin_type: "repair", app_date: "2026-12-02", amount: 350_000, app_names: "공임 · YT5113", mj_date: "2026-11-28", mj_names: "수리" });
    expect(p.lines).toEqual([{ name: "겹친 거래 취소 (천년경영 11/28)", spec: "수리", qty: 1, price: 350_000, minus: true }]);
    expect(p.memo).toContain("앱 2026-12-02 수리 「공임 · YT5113」");
    expect(overlapAdvice({ origin_type: "machine" })).toContain("판매일");
  });
});
