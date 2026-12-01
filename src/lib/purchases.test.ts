import { describe, expect, it } from "vitest";
import {
  allocatePayments, draftFromReceipt, draftItemsPayload, draftProblem, draftTotals, dueChoices, dueSoon, newDraftItem,
  payBadge, purchaseTitle, summarize, vendorBalance, vendorLedger, type PurchaseRow, type VendorPaymentRow,
} from "./purchases";

const P = (p: Partial<PurchaseRow>): PurchaseRow => ({
  id: Math.random().toString(36), purchase_date: "2026-11-01", vendor_id: "v1", vendor_name: "대호", kind: "parts", source: "manual",
  doc_number: null, branch: "장흥", supply_amount: null, vat_amount: null, total_amount: 100_000, payment_method: "외상",
  due_date: null, tax_invoice: false, photo_paths: [], memo: null, created_at: "2026-11-01T01:00:00Z", ...p,
});
const pay = (p: Partial<VendorPaymentRow>): VendorPaymentRow => ({ id: Math.random().toString(36), vendor_id: "v1", paid_date: "2026-11-20", amount: 0, method: "계좌이체", notes: null, ...p });
const vendor = { id: "v1", name: "대호", opening_balance: 50_000, opening_date: "2026-10-31" };

describe("출금을 오래된 외상부터 채운다", () => {
  const a = P({ id: "a", purchase_date: "2026-11-02", total_amount: 100_000 });
  const b = P({ id: "b", purchase_date: "2026-11-10", total_amount: 200_000 });
  const cash = P({ id: "c", purchase_date: "2026-11-05", payment_method: "현금", total_amount: 30_000 });
  const old = P({ id: "o", purchase_date: "2026-10-15", total_amount: 999_000 }); // 기초 잔액에 이미 들어간 것
  it("기초 잔액 다음 첫 외상, 그다음 둘째", () => {
    const m = allocatePayments([vendor], [b, a, cash, old], [pay({ amount: 120_000 }), pay({ amount: 10_000, paid_date: "2026-10-01" })]);
    expect(m.get("a")).toEqual({ paid: 70_000, remaining: 30_000, state: "일부" });
    expect(m.get("b")).toEqual({ paid: 0, remaining: 200_000, state: "미지급" });
    expect(m.has("c")).toBe(false);
    expect(m.has("o")).toBe(false);
    const all = allocatePayments([vendor], [a, b], [pay({ amount: 400_000 })]);
    expect(all.get("a")?.state).toBe("완납");
    expect(all.get("b")?.state).toBe("완납");
  });
  it("잔액 = 기초 + 외상 − 출금 (기준일 뒤만)", () => {
    expect(vendorBalance(vendor, [a, b, cash, old], [pay({ amount: 120_000 }), pay({ amount: 10_000, paid_date: "2026-10-01" })]))
      .toMatchObject({ purchased: 300_000, paid: 120_000, balance: 230_000, lastPaid: "2026-11-20" });
  });
  it("배지: 바로 결제·외상·일부·완납·결제일 지남", () => {
    const m = allocatePayments([vendor], [a, b], [pay({ amount: 120_000 })]);
    expect(payBadge(cash, m, "2026-12-01")).toMatchObject({ label: "현금 결제", tone: "paid" });
    expect(payBadge(a, m, "2026-12-01")).toMatchObject({ label: "일부 남음", remaining: 30_000 });
    expect(payBadge({ ...b, due_date: "2026-11-30" }, m, "2026-12-01")).toMatchObject({ label: "결제일 지남", overdue: true });
    expect(payBadge(b, m, "2026-12-01")).toMatchObject({ label: "외상", tone: "credit" });
    const done = allocatePayments([vendor], [a], [pay({ amount: 999_999 })]);
    expect(payBadge(a, done, "2026-12-01").label).toBe("완납");
  });
  it("결제 예정: 지난 것 먼저, 다 갚은 것은 뺀다", () => {
    const m = allocatePayments([vendor], [a, b], [pay({ amount: 150_000 })]);
    const list = dueSoon([{ ...a, due_date: "2026-11-25" }, { ...b, due_date: "2026-12-10" }, { ...b, id: "far", due_date: "2027-03-01" }], m, "2026-12-01");
    expect(list.map((r) => [r.id, r.overdue])).toEqual([["b", false]]); // a는 완납
  });
});

describe("거래처 원장", () => {
  it("기초 → 매입·바로 결제·출금, 날짜순 누적", () => {
    const lines = vendorLedger(vendor, [
      P({ id: "a", purchase_date: "2026-11-02", total_amount: 100_000, purchase_items: [{ id: "i", line_no: 1, item_kind: "부품", part_code: "A", name: "필터", quantity: 1, unit_price: 1, amount: 1 }] }),
      P({ id: "c", purchase_date: "2026-11-05", payment_method: "카드", total_amount: 30_000 }),
      P({ id: "o", purchase_date: "2026-10-15", total_amount: 1 }),
    ], [pay({ amount: 70_000, paid_date: "2026-11-20", bank_account: "농협 123" })]);
    expect(lines.map((l) => [l.kind, l.purchase, l.payment, l.balance])).toEqual([
      ["기초", 0, 0, 50_000], ["매입", 100_000, 0, 150_000], ["매입", 30_000, 0, 180_000], ["출금", 0, 30_000, 150_000], ["출금", 0, 70_000, 80_000],
    ]);
    expect(lines[1].text).toBe("부품 · 필터");
    expect(lines[3].text).toBe("카드 (바로 결제)");
    expect(lines[4].text).toContain("농협 123");
  });
});

describe("합계·제목·예정일", () => {
  it("종류별·거래처별 합계와 계산서 안 받은 건수", () => {
    const s = summarize([P({ total_amount: 110_000, tax_invoice: true }), P({ kind: "machine", vendor_name: "얀마", total_amount: 33_000_000, payment_method: "계좌이체" })]);
    expect(s).toMatchObject({ total: 33_110_000, credit: 110_000, count: 2, taxMissing: 1 });
    expect(s.byKind.map((k) => k.kind)).toEqual(["parts", "machine"]);
    expect(s.byVendor[0].vendor).toBe("얀마");
  });
  it("제목: 첫 품목 외 N (운임 같은 기타 줄은 세지 않는다)", () => {
    const it = (name: string, item_kind: "부품" | "기타" = "부품") => ({ name, part_code: null, item_kind });
    expect(purchaseTitle([it("안전핀"), it("볼트"), it("운임", "기타")], "parts")).toBe("안전핀 외 1");
    expect(purchaseTitle([], "machine")).toBe("기계");
  });
  it("결제 예정일 빠른 선택", () => {
    expect(dueChoices("2026-12-01")).toEqual([
      { label: "이달 말", date: "2026-12-31" }, { label: "다음 달 10일", date: "2027-01-10" }, { label: "다음 달 말", date: "2027-01-31" },
    ]);
  });
});

describe("등록 칸", () => {
  it("부가세 포함·별도 합계", () => {
    const items = [newDraftItem("parts", { quantity: 2, unit_price: 50_000 })];
    expect(draftTotals(items, false)).toEqual({ supply: 90_909, vat: 9_091, total: 100_000 });
    expect(draftTotals(items, true)).toEqual({ supply: 100_000, vat: 10_000, total: 110_000 });
  });
  it("막을 것: 거래처·얀마 제조번호·같은 번호·카드", () => {
    const ok = { kind: "machine" as const, vendorName: "얀마", date: "2026-12-01", payment: "외상", cardId: null };
    expect(draftProblem({ ...ok, vendorName: " ", items: [] })).toBe("거래처를 골라 주세요");
    expect(draftProblem({ ...ok, items: [newDraftItem("machine", { name: "YT5113A", quantity: 2, serials: ["A1", ""] })] })).toBe("1번째 줄 얀마 기계는 제조번호를 다 적어야 해요");
    expect(draftProblem({ ...ok, items: [newDraftItem("machine", { name: "YT5113A", quantity: 2, serials: ["A1", "A1"] })] })).toBe("1번째 줄 같은 제조번호를 두 번 적었어요");
    expect(draftProblem({ ...ok, items: [newDraftItem("attachment", { name: "KR5500++", quantity: 1.5 })] })).toBe("1번째 줄 대수는 1~50 사이 정수로 적어 주세요");
    expect(draftProblem({ ...ok, payment: "카드", items: [newDraftItem("other", { name: "운임", unit_price: 1 })] })).toBe("어느 카드로 냈는지 골라 주세요");
    expect(draftProblem({ ...ok, items: [newDraftItem("machine", { name: "YT5113A", serials: ["A1"] })] })).toBeNull();
  });
  it("보낼 줄: 번호 없는 부품은 번호를 만들고, 기계는 대문자 모델과 제조번호, 부가세 별도면 1.1배", () => {
    const out = draftItemsPayload([
      newDraftItem("parts", { name: "유압호스 1/2", quantity: 2, unit_price: 10_000 }),
      newDraftItem("parts", { part_code: "1e6680-14200", name: "체인", unit_price: 5_000 }),
      newDraftItem("machine", { name: "yt5113a", quantity: 1, unit_price: 30_000_000, serials: ["TJB1", "extra"] }),
      newDraftItem("parts", { name: " " }),
    ], "대호 농기", true);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ item_kind: "부품", part_code: expect.stringMatching(/^대호농기-/), unit_price: 11_000, amount: 22_000 });
    expect(out[1]).toMatchObject({ part_code: "1E6680-14200" });
    expect(out[2]).toMatchObject({ item_kind: "기계", model: "YT5113A", serials: ["TJB1"], manufacturer: "얀마", amount: 33_000_000 });
  });
  it("AI가 읽은 명세서 → 칸", () => {
    const d = draftFromReceipt({
      vendor: "대호 농기", business_number: "123-45-67890", date: "2026-11-28", payment_method: "외상", total: 55_000, vat: 5_000, statement_balance: 1_200_000,
      items: [
        { description: "써레 안전핀 KR-01", quantity: 10, unit_price: 3_500, amount: 35_000, category: "부품 매입" },
        { description: "운송비", quantity: null, unit_price: null, amount: 20_000, category: "운송·택배" },
      ],
    }, "2026-12-01");
    expect(d).toMatchObject({ kind: "parts", date: "2026-11-28", vendorName: "대호 농기", statementBalance: 1_200_000, payment: "외상" });
    expect(d.items.map((i) => [i.item_kind, i.part_code, i.quantity, i.unit_price])).toEqual([["부품", "KR-01", 10, 3_500], ["기타", "", 1, 20_000]]);
  });
});
