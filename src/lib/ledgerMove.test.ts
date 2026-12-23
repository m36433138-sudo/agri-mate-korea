import { describe, expect, it } from "vitest";
import { fromLedgerEntries, type LedgerEntryRow } from "./customerLedger";
import { carryAsk, carryNote, dayRange, deleteItems, deleteNotes, fixCall, fixReasons, machineActText, mjAhead, mjKeepNote, moveItems, moveItemTitle, moveKeys, nextDay, wrongPreset } from "./ledgerMove";

const row = (p: Partial<LedgerEntryRow>): LedgerEntryRow => ({
  id: "x", book: "new", legacy_customer_code: "a1", source_key: "k", entry_date: "2026-07-27", kind: "sale", item_code: null, item_name: "품목", spec: null,
  quantity: 1, unit: null, unit_price: 0, supply_amount: 0, vat_amount: 0, total_amount: 0, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null, ...p,
});
const lines = fromLedgerEntries([
  row({ source_key: "c", kind: "carry", total_amount: 100 }),
  row({ source_key: "m1", item_name: "필터", quantity: 2, unit_price: 5000, total_amount: 10000 }),
  row({ source_key: "m2", item_name: "공임", quantity: 1, unit_price: 0, total_amount: 30000, entry_date: "2026-08-10" }),
  row({ source_key: "m3", kind: "memo", item_name: "메모" }),
  row({ source_key: "m4", kind: "payment", paid_amount: 7000 }),
  row({ source_key: "repair:r1:1", book: "app", origin_type: "repair", origin_id: "r1", item_name: "벨트", total_amount: 200 }),
  row({ source_key: "repair:r1:2", book: "app", origin_type: "repair", origin_id: "r1", item_name: "공임", total_amount: 300 }),
  row({ source_key: "machine:h1:1", book: "app", origin_type: "machine", origin_id: "h1", item_name: "트랙터", total_amount: 900 }),
  row({ source_key: "o1", book: "old-jh", total_amount: 5 }),
]);

describe("거래 옮기기", () => {
  it("천년경영은 한 줄씩, CSGM 거래는 거래째 묶고 이월은 뺀다", () => {
    const items = moveItems(lines);
    expect(items.map((i) => [i.id, i.amount, !!i.blocked])).toEqual([["m1", 10000, false], ["m2", 30000, false], ["m3", 0, false], ["m4", -7000, false], ["repair:r1", 500, false], ["machine:h1", 900, false], ["o1", 5, true]]);
    const r = items.find((i) => i.id === "repair:r1")!;
    expect([moveItemTitle(r), moveKeys([r])]).toEqual(["벨트 외 1줄", ["repair:r1:1", "repair:r1:2"]]);
  });
  it("이월 설명: 천년경영도 옮겼는지에 따라", () => {
    const c = (how: "already" | "adjusted" | "ask") => ({ carry: [{ side: "from" as const, date: "2026-11-27", before: 1, after: 2, how }], ask: how === "ask" });
    expect(carryNote(c("already"))).toContain("잔액은 그대로");
    expect(carryNote(c("adjusted"))).toContain("이월도 같이");
    expect(carryNote(c("ask"))).toBeNull();
    expect(carryNote({ carry: [], ask: false })).toBeNull();
    expect(carryNote({})).toBeNull();
    expect(carryNote(c("adjusted"), "edit")).toContain("천년경영에서도 고쳐 주세요");
    expect(carryNote(c("already"), "delete")).toContain("이미 지운 거래라");
    expect(carryAsk("delete")).toEqual({ question: expect.stringContaining("이미 지웠나요?"), yes: "네, 이미 지웠어요" });
    expect(mjKeepNote("edit")).toContain("다시 올려도 고친 대로");
  });
  it("잘못 올린 줄 빼기: 매출 줄만, 수량×단가가 안 맞으면 합계로, 재고 연결은 하지 않는다", () => {
    expect(wrongPreset(lines)).toEqual({ memo: "잘못 올린 거래 빼기 (7/27·8/10)", lines: [
      { name: "필터", spec: undefined, qty: 2, price: 5000, minus: true }, { name: "공임", spec: undefined, qty: 1, price: 30000, minus: true }] });
    expect(wrongPreset(lines.filter((l) => l.kind !== "sale"))).toBeNull();
  });
  it("날짜", () => {
    expect([dayRange("2026-07-27", "2026-09-21"), dayRange("2026-07-27", "2026-07-27"), nextDay("2026-12-31")]).toEqual(["7/27~9/21", "7/27", "2027-01-01"]);
    expect([mjAhead("2026-12-01", "2026-12-23"), mjAhead("2026-12-24", "2026-12-23"), mjAhead(null, "2026-12-23")]).toEqual([true, false, false]);
  });
});

describe("거래 지우기", () => {
  it("천년경영 줄은 한 줄씩, CSGM 거래는 거래째 지우고, 구천년만 막는다", () => {
    const items = deleteItems(lines);
    expect(items.filter((i) => !i.blocked).map((i) => i.id)).toEqual(["m1", "m2", "m3", "m4", "repair:r1", "machine:h1"]);
    expect(items.find((i) => i.id === "o1")!.blocked).toContain("참고용");
  });
  it("원장 말고 또 바뀌는 것을 알려 준다", () => {
    const items = deleteItems(lines);
    expect(deleteNotes(items.filter((i) => i.id === "repair:r1"))).toEqual(["수리 이력에서도 지워지고, 쓴 부품은 재고로 돌아가요"]);
    expect(deleteNotes(items.filter((i) => i.id === "machine:h1"))).toEqual([]);
    const slip = (code: string | null) => deleteItems(fromLedgerEntries([row({ source_key: "app:s1:1", book: "app", origin_type: "slip", origin_id: "s1", item_code: code, total_amount: 5 })]));
    expect([deleteNotes(slip("P-1")).length, deleteNotes(slip(null)).length]).toEqual([1, 0]);
    const m = { machine_id: "m", model: "YT1", serial: null, status: "재고중" };
    expect([machineActText({ ...m, act: "stock" }), machineActText({ ...m, act: "kept" }), machineActText({ ...m, status: "판매완료", act: "kept" })])
      .toEqual(["YT1 — 재고로 돌아가요", "YT1 — 지금처럼 재고에 그대로 있어요", "YT1 — 기계 정보는 지금 그대로 둬요"]);
  });
});

describe("잔액 정정", () => {
  const base = { customerId: "c1", date: "2026-12-23", method: "통장", item: "", memo: "확인" };
  it("줄어야 하면 줄이는 까닭만, 늘어야 하면 늘리는 까닭만 보인다", () => {
    expect(fixReasons(-1).map((r) => r.id)).toEqual(["paid", "discount", "wrong", "other"]);
    expect(fixReasons(1).map((r) => r.id)).toEqual(["missing", "refund"]);
    expect(fixReasons(0)).toEqual([]);
  });
  it("까닭마다 입금·할인·거래 입력으로 적는다", () => {
    expect(fixCall({ ...base, diff: -500, reason: "paid" })).toEqual({ rpc: "record_customer_payment", p: { customer_id: "c1", amount: 500, discount: 0, method: "통장", paid_date: "2026-12-23", note: "확인" } });
    expect(fixCall({ ...base, diff: -500, reason: "discount" })).toMatchObject({ rpc: "record_customer_payment", p: { amount: 0, discount: 500 } });
    expect(fixCall({ ...base, diff: -500, reason: "wrong" })).toMatchObject({ rpc: "post_ledger_slip", p: { lines: [{ name: "잘못 올린 거래 빼기", qty: -1, unit_price: 500 }] } });
    expect(fixCall({ ...base, diff: 500, reason: "refund" })).toMatchObject({ p: { lines: [{ name: "환불 지급(통장)", qty: 1 }] } });
    expect(fixCall({ ...base, diff: 500, reason: "missing", item: "오일" })).toMatchObject({ p: { lines: [{ name: "오일", qty: 1, unit_price: 500 }] } });
  });
  it("빠진 것은 문장으로 알린다", () => {
    expect(fixCall({ ...base, diff: 0, reason: "paid" })).toContain("맞는 잔액");
    expect(fixCall({ ...base, diff: 500, reason: "paid" })).toContain("왜 다른지");
    expect(fixCall({ ...base, diff: 500, reason: "missing" })).toContain("무슨 거래");
  });
});
