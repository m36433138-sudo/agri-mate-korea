import { describe, expect, it } from "vitest";
import { fromLedgerEntries, type LedgerEntryRow, type LedgerLine } from "./customerLedger";
import { changeField, editBlock, editChanges, editFields, editForm, editNotes, editProblem, editSet, toNum } from "./ledgerEdit";
import { deleteBlock, moveBlock } from "./ledgerMove";

const line = (p: Partial<LedgerEntryRow>): LedgerLine => fromLedgerEntries([{ id: "x", book: "new", source_key: "k", entry_date: "2026-11-28", kind: "sale", item_code: null, item_name: "엔진오일", spec: null, quantity: 2, unit: null, unit_price: 1000,
  supply_amount: 1818, vat_amount: 182, total_amount: 2000, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null, ...p }])[0];
const app = (origin_type: string, p: Partial<LedgerEntryRow> = {}) => line({ book: "app", origin_type, origin_id: "o1", entry_date: "2026-12-25", ...p });
const range = { min: null, max: "2026-12-23" };

describe("원장 줄 고치기", () => {
  it("줄 종류마다 고칠 칸이 다르고, 수리·반납·이월·구천년은 어디서 고치는지 알려 준다", () => {
    expect(editFields(line({}))).toEqual(["date", "name", "spec", "quantity", "unit_price", "total"]);
    expect(editFields(line({ kind: "payment", paid_amount: 5 }))).toEqual(["date", "paid", "discount", "name"]);
    expect(editFields(line({ kind: "memo" }))).toEqual(["date", "name"]);
    expect(editFields(app("slip"))).toEqual(["date", "name", "spec", "quantity", "unit_price", "total"]);
    expect(editFields(app("payment", { kind: "payment" }))).toEqual(["date", "paid", "method", "pay_note"]);
    expect(editFields(app("payment", { kind: "discount" }))).toEqual(["date", "discount", "pay_note"]);
    expect(editFields(app("manual"))).toEqual(["date", "name", "total"]);
    expect(editFields(app("part_sale"))).toEqual(["date", "quantity", "unit_price"]);
    expect(editFields(app("machine", { item_name: "기계 판매 · 얀마 YT1" }))).toEqual(["date", "total"]);
    expect(editBlock(app("machine", { item_name: "매출 취소(반납) · 얀마 YT1" }))).toContain("기계 화면");
    expect(editBlock(app("machine", { kind: "payment", item_name: "보상 중고 (대물) · YT1" }))).toContain("기계 화면");
    expect(editBlock(app("repair"))).toContain("수리 이력");
    expect(editBlock(app("insurance", { item_name: "보험수리 · YT1" }))).toContain("청구 취소");
    expect(moveBlock(app("insurance"))).toContain("청구 취소");
    expect(deleteBlock(app("insurance"))).toContain("청구 취소");
    expect(editBlock(app("machine", { kind: "payment", item_name: "입금(현금) · 그 자리에서 받은 돈" }))).toContain("그 자리에서");
    expect(editBlock(line({ kind: "carry" }))).toContain("정정");
    expect(editBlock(line({ book: "old-jh" }))).toContain("구천년");
    expect(editFields(app("repair"))).toEqual([]);
  });

  it("수량·단가를 바꾸면 금액이 따라오고, 바뀐 칸만 보낸다", () => {
    const l = line({}), from = editForm(l);
    expect(editSet(l, from, from)).toEqual({});
    const q = changeField(from, "quantity", "3");
    expect(q.total).toBe("3000");
    expect(editSet(l, from, q)).toEqual({ quantity: 3, unit_price: 1000, total: 3000 });
    expect(editSet(l, from, changeField(from, "total", "1,900"))).toEqual({ quantity: 2, unit_price: 1000, total: 1900 });
    expect(editSet(l, from, changeField(changeField(from, "date", "2026-11-27"), "spec", " 5L "))).toEqual({ date: "2026-11-27", spec: "5L" });
    const p = line({ kind: "payment", paid_amount: 500, total_amount: 0, quantity: null });
    expect(editSet(p, editForm(p), changeField(editForm(p), "paid", "600"))).toEqual({ paid: 600 });
    const s = app("part_sale");
    expect(editSet(s, editForm(s), changeField(editForm(s), "unit_price", "900"))).toEqual({ unit_price: 900 });
    expect([toNum("1,234"), toNum("−5"), toNum("-"), toNum("")]).toEqual([1234, -5, null, null]);
  });

  it("저장할 수 없으면 까닭을 알려 준다", () => {
    const l = line({}), f = editForm(l), bad = (k: Parameters<typeof changeField>[1], v: string, x = l, r: { min: string | null; max: string } = range) => editProblem(x, changeField(editForm(x), k, v), r);
    expect(editProblem(l, f, range)).toBeNull();
    expect(bad("date", "2026-12-24")).toContain("2026-12-23");
    expect(bad("date", "")).toContain("날짜");
    expect(bad("name", " ")).toContain("품목 이름");
    expect(bad("quantity", "0")).toContain("지우기");
    expect(bad("total", "")).toContain("금액");
    expect(bad("quantity", "-2")).toBeNull(); // 빼기 줄도 고친다
    expect(bad("total", "0")).toBeNull(); // 무상으로
    const s = app("part_sale"), r2 = { min: "2026-12-24", max: "2026-12-26" };
    expect(bad("quantity", "0", s, r2)).toContain("지우기");
    expect(bad("quantity", "1.5", s, r2)).toContain("1개 이상");
    expect(bad("date", "2026-12-20", s, r2)).toContain("2026-12-24");
    expect(bad("total", "0", app("manual"), r2)).toContain("지우기");
    expect(bad("paid", "0", app("payment", { kind: "payment", paid_amount: 5 }), r2)).toContain("지우기");
    expect(editProblem(line({ entry_date: "2026-12-24" }), editForm(line({ entry_date: "2026-12-24" })), range)).toBeNull(); // 날짜를 안 바꿨으면 범위를 따지지 않는다
  });

  it("원장 말고 또 바뀌는 것과, 고치기 전 → 뒤를 알려 준다", () => {
    expect(editNotes(line({ item_code: "P-1" }), { quantity: 3 })).toEqual([]); // 천년경영 줄은 재고와 상관없다
    expect(editNotes(app("slip", { item_code: "P-1" }), { quantity: 3, date: "2026-12-26" })).toHaveLength(2);
    expect(editNotes(app("machine", { item_name: "기계 판매 · YT1" }), { total: 3 })[0]).toContain("판매가");
    expect(editChanges({ date: "2026-11-28", total: 2000, spec: null }, { date: "2026-11-28", total: 3000, spec: "5L" })).toEqual(["규격 없음 → 5L", "금액 2,000 → 3,000"]);
    expect(editChanges(null, {})).toEqual([]);
  });
});
