import { describe, expect, it } from "vitest";
import {
  lastPartPrice, monthlyReport, priceHistory, priceKeys, reportYears, returnTotals, returnableLines, vendorMonthly,
  allocatePayments, applyVatMode, draftFromReceipt, draftItemsPayload, draftProblem, draftTotals, dueChoices, dueSoon, guessVatMode, payChangeProblem, printedBalance, samePurchases, newDraftItem, revatPurchase, revatUnit, vatModeLabel, vatModeOf, vatTotals,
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
  it("부가세 구분 네 가지: 포함·별도·면세·영세", () => {
    const items = [newDraftItem("parts", { quantity: 12, unit_price: 50_000 })];
    expect(draftTotals(items, "포함")).toEqual({ supply: 545_455, vat: 54_545, total: 600_000 });
    expect(draftTotals(items, "별도")).toEqual({ supply: 600_000, vat: 60_000, total: 660_000 });
    expect(draftTotals(items, "면세")).toEqual({ supply: 600_000, vat: 0, total: 600_000 });
    expect(draftTotals(items, "영세")).toEqual({ supply: 600_000, vat: 0, total: 600_000 });
    expect(vatModeOf(null)).toBe("포함");
    expect(vatModeOf("면세")).toBe("면세");
    expect(vatModeLabel(undefined)).toBe("부가세 포함");
    expect(draftItemsPayload(items, "업체A", "면세")[0]).toMatchObject({ unit_price: 50_000, amount: 600_000 });
    expect(draftItemsPayload(items, "업체A", "별도")[0]).toMatchObject({ unit_price: 55_000, amount: 660_000 });
  });
  it("저장한 매입 부가세 고치기: 적은 금액은 그대로, 합계만 다시", () => {
    const inc = { total_amount: 600_000, supply_amount: null, vat_mode: null };
    expect(revatPurchase(inc, "별도")).toEqual({ from: "포함", supply: 600_000, vat: 60_000, total: 660_000 });
    expect(revatPurchase(inc, "영세")).toEqual({ from: "포함", supply: 600_000, vat: 0, total: 600_000 });
    const exc = { total_amount: 660_000, supply_amount: 600_000, vat_mode: "별도" };
    expect(revatPurchase(exc, "포함")).toEqual({ from: "별도", supply: 545_455, vat: 54_545, total: 600_000 });
    expect(revatPurchase(exc, "면세").total).toBe(600_000);
    expect(revatUnit(50_000, "포함", "별도")).toBe(55_000);
    expect(revatUnit(55_000, "별도", "포함")).toBe(50_000);
    expect(revatUnit(55_000, "별도", "면세")).toBe(50_000);
  });
  it("명세서 합계로 별도인지 알아보기", () => {
    const items = [{ description: "필터", quantity: 12, unit_price: 50_000, amount: 600_000, category: "부품 매입" }];
    expect(guessVatMode({ items, total: 660_000, vat: 60_000 })).toBe("별도");
    expect(guessVatMode({ items, total: 600_000, vat: 54_545 })).toBe("포함");
    expect(guessVatMode({ items, total: null, vat: null })).toBe("포함");
  });

  it("지출 영수증 줄에 부가세 구분을 입힌다: 별도면 낸 금액으로, 합계는 vatTotals 와 같게", () => {
    const rows = [{ amount: 50_000, unit_price: 50_000, vat: null }, { amount: 333, unit_price: null, vat: null }, { amount: 333, unit_price: 111, vat: null }, { amount: 333, unit_price: 111, vat: null }];
    const out = applyVatMode(rows, "별도");
    expect(out.reduce((s, r) => s + r.amount, 0)).toBe(vatTotals(50_999, "별도").total);
    expect(out[0].unit_price).toBe(55_000);
    expect(out[1].unit_price).toBeNull();
    expect(out.every((r, i) => r.amount - r.vat! === rows[i].amount)).toBe(true);
    expect(applyVatMode(rows, "포함")).toBe(rows);
    expect(applyVatMode(rows, "면세").map((r) => [r.amount, r.vat])).toEqual(rows.map((r) => [r.amount, 0]));
    expect(applyVatMode([], "별도")).toEqual([]);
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

describe("반품", () => {
  const item = (p: Partial<NonNullable<PurchaseRow["purchase_items"]>[number]>) => ({ id: Math.random().toString(36), line_no: 1, item_kind: "부품" as const, part_code: "H-1", name: "호스", quantity: 5, unit_price: 10_000, amount: 50_000, ...p });
  const orig = P({ id: "o1", purchase_date: "2026-11-02", total_amount: 4_652_000, purchase_items: [
    item({ part_code: "H-1", quantity: 5, amount: 50_000 }),
    item({ part_code: "h-1", quantity: 1, amount: 10_000 }),
    item({ item_kind: "작업기", part_code: null, name: "KR5500++", quantity: 1, unit_price: 2_300_000, amount: 2_300_000, machine_id: "m1", machines: { id: "m1", model_name: "KR5500++", serial_number: "S1", status: "재고중" } }),
    item({ item_kind: "작업기", part_code: null, name: "KR5500++", quantity: 1, unit_price: 2_300_000, amount: 2_300_000, machine_id: "m2", machines: { id: "m2", model_name: "KR5500++", serial_number: "S2", status: "판매완료" } }),
  ] });
  const ret = P({ id: "r1", is_return: true, return_of: "o1", purchase_date: "2026-11-10", total_amount: 30_000, purchase_items: [item({ part_code: "H-1", quantity: 3, amount: 30_000 })] });
  it("반품할 수 있는 것: 같은 번호는 합쳐 남은 수량, 판 기계는 뺀다", () => {
    const lines = returnableLines(orig, [orig, ret]);
    expect(lines[0]).toMatchObject({ kind: "부품", part_code: "H-1", bought: 6, returned: 3, left: 3, unit_price: 10_000 });
    expect(lines.filter((l) => l.kind === "작업기").map((l) => l.kind === "작업기" && l.machine_id)).toEqual(["m1"]);
  });
  it("외상 반품은 갚은 것처럼, 미지급·합계·원장에서 뺀다", () => {
    const m = allocatePayments([{ ...vendor, opening_balance: 0, opening_date: null }], [orig, ret], []);
    expect(m.get("o1")).toMatchObject({ paid: 30_000, state: "일부" });
    expect(vendorBalance({ ...vendor, opening_balance: 0, opening_date: null }, [orig, ret], [])).toMatchObject({ purchased: 4_652_000, returned: 30_000, balance: 4_622_000 });
    expect(summarize([orig, ret])).toMatchObject({ total: 4_622_000, returns: 30_000, returnCount: 1 });
    expect(payBadge(ret, m, "2026-12-01")).toMatchObject({ label: "반품 · 미지급에서 뺌", tone: "return" });
    const refund = { ...ret, id: "r2", payment_method: "계좌이체" };
    const lines = vendorLedger({ ...vendor, opening_balance: 0, opening_date: null }, [orig, refund], []);
    expect(lines.map((l) => [l.kind, l.purchase, l.payment, l.balance])).toEqual([
      ["기초", 0, 0, 0], ["매입", 4_652_000, 0, 4_652_000], ["반품", -30_000, 0, 4_622_000], ["환불", 0, -30_000, 4_652_000],
    ]);
  });
});

describe("단가 이력", () => {
  const buy = (date: string, vendor_name: string, code: string, unit: number, qty = 1) => P({ id: `${date}${vendor_name}${code}`, purchase_date: date, vendor_name, purchase_items: [{ id: "i", line_no: 1, item_kind: "부품", part_code: code, name: "연료 필터", quantity: qty, unit_price: unit, amount: unit * qty }] });
  const rows = [buy("2026-09-01", "얀마", "119802-55710", 20_000, 10), buy("2026-11-05", "얀마", "119802-55710", 21_000, 10), buy("2026-10-01", "장흥 유압", "119802-55710", 19_000, 5), buy("2026-10-02", "얀마", "A-1", 5_000)];
  it("찾을 말로 부품을 고르고 많이 산 순", () => {
    const keys = priceKeys(rows, "55710");
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ code: "119802-55710", count: 3, last: { date: "2026-11-05", unit_price: 21_000 } });
    expect(priceKeys(rows, "").map((k) => k.code)).toEqual(["119802-55710", "A-1"]);
    expect(priceKeys(rows, "필터")).toHaveLength(2);
  });
  it("최저·최고·가중 평균·거래처별 최근", () => {
    const h = priceHistory(rows, "P:119802-55710");
    expect(h).toMatchObject({ min: 19_000, max: 21_000, qty: 25, avg: 20_200, last: { vendor: "얀마", unit_price: 21_000 } });
    expect(h.vendors.map((v) => [v.vendor, v.unit_price])).toEqual([["장흥 유압", 19_000], ["얀마", 21_000]]);
    expect(lastPartPrice(rows, " 119802-55710 ")?.unit_price).toBe(21_000);
    expect(lastPartPrice(rows, "없음")).toBeNull();
  });
});

describe("월별·거래처별 현황", () => {
  const rows = [
    P({ purchase_date: "2026-11-02", kind: "parts", total_amount: 100_000 }),
    P({ purchase_date: "2026-11-20", kind: "machine", vendor_name: "얀마", total_amount: 30_000_000 }),
    P({ purchase_date: "2026-11-25", kind: "parts", total_amount: 20_000, is_return: true }),
    P({ purchase_date: "2025-11-05", kind: "parts", total_amount: 50_000 }),
  ];
  it("월별 종류·반품·합계와 작년 같은 달", () => {
    const r = monthlyReport(rows, 2026);
    expect(r.months[10]).toMatchObject({ month: 11, byKind: { parts: 100_000, machine: 30_000_000, attachment: 0, other: 0 }, returns: 20_000, total: 30_080_000, prevTotal: 50_000 });
    expect(r.total.total).toBe(30_080_000);
    expect(r.total.prevTotal).toBe(50_000);
  });
  it("거래처별 월 매입, 고를 해", () => {
    const v = vendorMonthly(rows, 2026);
    expect(v.map((x) => [x.vendor, x.total])).toEqual([["얀마", 30_000_000], ["대호", 80_000]]);
    expect(v[1].months[10]).toBe(80_000);
    expect(reportYears(rows, 2027)).toEqual([2027, 2026, 2025]);
  });
});

describe("반품 부가세", () => {
  const lines = [{ amount: 100_000 }];
  it("줄이 공급가인 매입(얀마 명세서)은 부가세를 더하고, 부가세 포함 매입은 그대로", () => {
    expect(returnTotals({ vat_mode: null, supply_amount: 100_000, vat_amount: 10_000, total_amount: 110_000, purchase_items: lines }, 10_000)).toEqual({ supply: 10_000, vat: 1_000, total: 11_000 });
    expect(returnTotals({ vat_mode: "포함", supply_amount: 90_909, vat_amount: 9_091, total_amount: 100_000, purchase_items: lines }, 11_000)).toEqual({ supply: 10_000, vat: 1_000, total: 11_000 });
    // 부가세가 안 적힌 예전 매입: 반품도 부가세를 지어내지 않는다
    expect(returnTotals({ vat_mode: null, supply_amount: null, vat_amount: null, total_amount: 100_000, purchase_items: lines }, 11_000)).toEqual({ supply: 11_000, vat: 0, total: 11_000 });
  });
  it("면세·영세 매입은 부가세가 없다", () => {
    expect(returnTotals({ vat_mode: "영세", supply_amount: 100_000, vat_amount: 0, total_amount: 100_000, purchase_items: lines }, 11_000)).toEqual({ supply: 11_000, vat: 0, total: 11_000 });
    expect(returnTotals({ vat_mode: null, supply_amount: 100_000, vat_amount: 0, total_amount: 100_000, purchase_items: lines }, 11_000).vat).toBe(0);
  });
});
describe("반품은 실제로 받은 수량까지", () => {
  const items = [
    { id: "a", line_no: 1, item_kind: "부품" as const, part_code: "Q-1", name: "큐", quantity: 5, unit_price: 1000, amount: 5000 },
    { id: "b", line_no: 2, item_kind: "부품" as const, part_code: "Q-2", name: "큐2", quantity: 2, unit_price: 500, amount: 1000 },
  ];
  const receiptItems = [{ part_code: "Q-1", received_qty: 3, status: "received" }, { part_code: "Q-2", received_qty: 0, status: "missing" }];
  it("부분 입고: 받은 3개까지, 안 온 부품은 빠진다", () => {
    const orig = P({ id: "o", purchase_items: items, part_receipts: { status: "done", part_receipt_items: receiptItems } });
    const ret = P({ id: "r", is_return: true, return_of: "o", purchase_items: [{ ...items[0], id: "c", quantity: 1, amount: 1000 }] });
    expect(returnableLines(orig, [orig])).toEqual([expect.objectContaining({ part_code: "Q-1", bought: 5, received: 3, left: 3 })]);
    expect(returnableLines(orig, [orig, ret])[0]).toMatchObject({ received: 3, returned: 1, left: 2 });
  });
  it("입고 취소면 부품 반품 없음, 입고 기록이 없으면 산 수량 기준", () => {
    expect(returnableLines(P({ purchase_items: items, part_receipts: { status: "cancelled", part_receipt_items: [] } }), [])).toEqual([]);
    expect(returnableLines(P({ purchase_items: items, part_receipts: null }), []).map((l) => l.kind === "부품" && l.left)).toEqual([5, 2]);
  });
});

describe("이미 갚은 매입·명세서 잔액·두 번 올린 명세서", () => {
  const p = (x: Partial<PurchaseRow>): PurchaseRow => ({
    id: "p1", purchase_date: "2026-12-18", vendor_id: "v1", vendor_name: "가나상사", kind: "parts", source: "statement", branch: "장흥",
    total_amount: 1_000_000, payment_method: "외상", due_date: null, tax_invoice: false, is_return: false, ...x,
  } as PurchaseRow);
  const v = { id: "v1", name: "가나상사", opening_balance: 0, opening_date: null };
  const pay = (amount: number, paid_date: string) => ({ id: "x", vendor_id: "v1", paid_date, amount, method: "계좌이체", notes: null });
  const two = [p({ id: "a", statement_balance: 2_000_000 }), p({ id: "b", branch: "강진", statement_balance: 1_000_000, created_at: "2026-12-21" })];

  it("출금으로 갚은 외상 매입은 「계좌이체」로 못 바꾼다 (같은 돈이 두 번 빠진다)", () => {
    const alloc = allocatePayments([v], two, [pay(2_000_000, "2026-12-21")]);
    expect(payChangeProblem(two[0], "계좌이체", alloc)).toContain("1,000,000원");
    expect(payChangeProblem(two[0], "어음", alloc)).toBeNull();
    expect(payChangeProblem(two[0], "계좌이체", allocatePayments([v], two, []))).toBeNull();
    expect(payChangeProblem({ ...two[0], payment_method: "계좌이체" }, "외상", alloc)).toBeNull();
  });
  it("명세서 잔액은 명세서 날짜까지의 우리 계산과 견준다 (같은 날 여러 장이면 큰 잔액)", () => {
    expect(printedBalance(v, two, [pay(2_000_000, "2026-12-21")])).toEqual({ date: "2026-12-18", printed: 2_000_000, ours: 2_000_000, diff: 0 });
    expect(printedBalance(v, [two[1]], [])).toMatchObject({ diff: 0 });
    expect(printedBalance(v, [p({ statement_balance: 1_500_000 })], [])).toMatchObject({ diff: 500_000 });
    // 그날 바로 낸 매입, 같은 날 먼저 보낸 돈
    expect(printedBalance(v, [p({ payment_method: "계좌이체", statement_balance: 1_000_000 })], [])).toMatchObject({ diff: 0 });
    expect(printedBalance(v, [p({ statement_balance: 400_000 })], [pay(600_000, "2026-12-18")])).toMatchObject({ diff: 0 });
    expect(printedBalance(v, [p({})], [])).toBeNull();
  });
  it("같은 거래처·날짜·금액 매입을 찾는다", () => {
    expect(samePurchases(two, { vendorId: "v1", vendorName: "가나상사", date: "2026-12-18", total: 1_000_000 })).toHaveLength(2);
    expect(samePurchases(two, { vendorId: null, vendorName: " 가나상사 ", date: "2026-12-18", total: 1_000_005 })).toHaveLength(2);
    expect(samePurchases(two, { vendorId: "v1", vendorName: "가나상사", date: "2026-12-19", total: 1_000_000 })).toEqual([]);
    expect(samePurchases(two, { vendorId: null, vendorName: "", date: "2026-12-18", total: 1_000_000 })).toEqual([]);
  });
});
