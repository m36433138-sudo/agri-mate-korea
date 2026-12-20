import { describe, expect, it } from "vitest";
import { buildLedger, fromLedgerEntries, fromPartSale, fromRepair, ledgerToStatement, ledgerYears, monthCounts, newBookView, oldBookCount, periodOf, statementTaxType, type LedgerEntryRow, type LedgerLine } from "./customerLedger";

const row = (o: Partial<LedgerEntryRow> & Pick<LedgerEntryRow, "source_key" | "entry_date" | "kind">): LedgerEntryRow => ({
  id: o.source_key, item_code: null, item_name: "", spec: null, quantity: null, unit: null, unit_price: 0, supply_amount: 0, vat_amount: 0,
  total_amount: 0, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null, ...o,
});

const mj = fromLedgerEntries([
  row({ source_key: "mjc:1:2025-01-02", entry_date: "2025-01-02", kind: "carry", item_name: "전기이월", total_amount: 100000 }),
  row({ source_key: "mjc:1:2026-01-05", entry_date: "2026-01-05", kind: "carry", item_name: "전기이월", total_amount: 999999 }), // 다음 해 파일 이월이 앞 마감과 다르면 「이월 조정」 줄로 맞춘다
  row({ source_key: "mj:250310-1", entry_date: "2025-03-10", kind: "sale", item_code: "A1", item_name: "엔진오일", quantity: 2, unit_price: 22000, supply_amount: 40000, vat_amount: 4000, total_amount: 44000 }),
  row({ source_key: "mj:250310-2", entry_date: "2025-03-10", kind: "sale", item_code: "B2", item_name: "필터", quantity: 1, total_amount: 0, is_free: true }),
  row({ source_key: "mjp:1:2025-03-12", entry_date: "2025-03-12", kind: "payment", item_name: "입금(통장)", paid_amount: 120000 }),
  row({ source_key: "mj:260105-1", entry_date: "2026-01-05", kind: "sale", item_name: "벨트", total_amount: 33000, supply_amount: 30000, vat_amount: 3000 }),
  row({ source_key: "mj:260105-2", entry_date: "2026-01-05", kind: "discount", item_name: "할인", discount_amount: 3000 }),
]);

describe("고객 거래 원장", () => {
  it("연도·월 목록과 이월·잔액", () => {
    expect(ledgerYears(mj)).toEqual([2026, 2025]);
    expect(monthCounts(mj, 2025)[2]).toBe(3);
    const y25 = buildLedger(mj, ...periodOf(2025, null));
    expect(y25.opening).toBe(100000);
    expect(y25.closing).toBe(100000 + 44000 - 120000);
    expect(y25.sum).toMatchObject({ total: 44000, supply: 40000, vat: 4000, paid: 120000, free: 1 });
    expect(y25.days.map((d) => d.date)).toEqual(["2025-03-10", "2025-03-12"]);
    const jan26 = buildLedger(mj, ...periodOf(2026, 1));
    expect(jan26.opening).toBe(24000);
    expect(jan26.closing).toBe(999999 + 33000 - 3000);
    expect(jan26.days[0].lines.find((l) => l.kind === "adjust")?.total).toBe(999999 - 24000);
    expect(periodOf(2026, 2)).toEqual(["2026-02-01", "2026-02-28"]);
  });

  it("앱 수리: 부품·공임·입금, 무상이면 0원으로 원래 금액만 남김", () => {
    const r = { id: "r1", repair_date: "2026-11-20", repair_content: "오일 교환", technician: "김", labor_cost: 30000, total_cost: 74000,
      machines: { model_name: "YT5113" }, repair_parts: [{ quantity: 2, unit_price: 22000, parts: { part_number: "A1", part_name: "엔진오일" } }] };
    const lines = fromRepair(r, 24000);
    expect(lines.map((l) => [l.kind, l.total, l.paid])).toEqual([["sale", 44000, 0], ["sale", 30000, 0], ["payment", 0, 50000]]);
    const free = fromRepair({ ...r, total_cost: 0, is_free_service: true, waived_amount: 74000, free_reason: "보증" });
    expect(free.filter((l) => l.kind === "sale").every((l) => l.total === 0 && l.isFree)).toBe(true);
    expect(free.some((l) => l.name.includes("보증"))).toBe(true);
    const v = buildLedger(free, ...periodOf(2026, 11));
    expect(v.closing).toBe(0);
    expect(v.sum.freeAmount).toBe(74000);
  });

  it("앱 부품 판매와 거래명세서 만들기", () => {
    const s = fromPartSale({ id: "s1", sale_date: "2026-11-21", subtotal: 50000, discount: 5000, total_amount: 45000, paid_amount: 20000, payment_method: "현금",
      part_sale_items: [{ part_code: "C3", part_name: "호스", quantity: 1, unit_price: 50000 }] });
    expect(buildLedger(s, ...periodOf(2026, 11)).closing).toBe(25000);
    const d = ledgerToStatement([...mj.filter((l) => l.date === "2025-03-10")], { name: "손님정" }, 144000);
    expect(d.lines.map((l) => [l.name, l.amount, !!l.free])).toEqual([["엔진오일", 44000, false], ["필터", 0, true]]);
    expect(d).toMatchObject({ total: 44000, paid: 0, payLabel: "외상", date: "2025-03-10" });
    expect(d.notes).toContain("144,000");
  });
});

describe("구천년·신천년 합치기", () => {
  const L = (o: Partial<LedgerEntryRow> & Pick<LedgerEntryRow, "source_key" | "entry_date" | "kind">): LedgerEntryRow => row(o);
  const lines = fromLedgerEntries([
    L({ source_key: "old-jh:mjc:1:2024-01-01", book: "old-jh", legacy_customer_code: "1", entry_date: "2024-01-01", kind: "carry", total_amount: 100 }),
    L({ source_key: "old-jh:mj:1", book: "old-jh", legacy_customer_code: "1", entry_date: "2025-05-01", kind: "sale", total_amount: 50 }),
    L({ source_key: "old-gj:mjc:7:2024-01-01", book: "old-gj", legacy_customer_code: "7", entry_date: "2024-01-01", kind: "carry", total_amount: 5 }),
    // 신천년 첫 이월 = 구천년 10/31 잔액(155)을 옮기며 120으로 고침
    L({ source_key: "new:mjc:9:2025-04-01", book: "new", legacy_customer_code: "9", entry_date: "2025-04-01", kind: "carry", total_amount: 120 }),
    L({ source_key: "new:mj:2", book: "new", legacy_customer_code: "9", entry_date: "2025-12-01", kind: "sale", total_amount: 10 }),
    // 2026 연초 이월을 0으로 정리
    L({ source_key: "new:mjc:9:2026-01-01", book: "new", legacy_customer_code: "9", entry_date: "2026-01-01", kind: "carry", total_amount: 0 }),
    L({ source_key: "new:mj:3", book: "new", legacy_customer_code: "9", entry_date: "2026-02-01", kind: "sale", total_amount: 7 }),
  ]);
  it("구천년 이월을 장흥·강진 모두 세고, 신천년 이월과의 차이·연초 정리를 조정 줄로 넣어 신천년 잔액과 맞춘다", () => {
    const y25 = buildLedger(lines, ...periodOf(2025, null));
    expect(y25.opening).toBe(105);
    const adj = y25.days.flatMap((d) => d.lines).find((l) => l.kind === "adjust");
    expect(adj).toMatchObject({ date: "2025-11-01", total: 120 - 155 });
    expect(y25.closing).toBe(130);
    const all = buildLedger(lines, "2000-01-01", "2099-12-31");
    expect(all.closing).toBe(7); // 신천년: 0(연초 이월) + 7
  });
});

describe("장부는 신천년 이월부터", () => {
  const L = (o: Partial<LedgerEntryRow> & Pick<LedgerEntryRow, "source_key" | "entry_date" | "kind">): LedgerEntryRow => row(o);
  const lines = fromLedgerEntries([
    L({ source_key: "old-gj:mjc:1:2024-01-02", book: "old-gj", legacy_customer_code: "1", entry_date: "2024-01-02", kind: "carry", total_amount: 1000 }),
    L({ source_key: "old-gj:mj:1", book: "old-gj", legacy_customer_code: "1", entry_date: "2025-06-01", kind: "sale", total_amount: 500 }),
    // 구천년 장흥에만 남은 잔액: 신천년으로 넘어오지 않았다
    L({ source_key: "old-jh:mjc:2:2024-01-01", book: "old-jh", legacy_customer_code: "2", entry_date: "2024-01-01", kind: "carry", total_amount: 450 }),
    L({ source_key: "new:mjc:9:2025-04-01", book: "new", legacy_customer_code: "9", entry_date: "2025-04-01", kind: "carry", total_amount: 1500 }),
    L({ source_key: "new:mj:2", book: "new", legacy_customer_code: "9", entry_date: "2025-11-20", kind: "sale", total_amount: 30 }),
    L({ source_key: "new:mj:3", book: "new", legacy_customer_code: "9", entry_date: "2026-03-02", kind: "payment", paid_amount: 200 }),
  ]);
  it("구천년 줄을 빼면 첫 잔액이 신천년 이월이고 조정 줄이 없다", () => {
    const shown = newBookView(lines);
    expect(oldBookCount(lines)).toBe(1);
    expect(ledgerYears(shown)).toEqual([2026, 2025]);
    const y25 = buildLedger(shown, ...periodOf(2025, null));
    expect(y25.opening).toBe(1500);
    expect(y25.days.flatMap((d) => d.lines).some((l) => l.kind === "adjust")).toBe(false);
    expect(y25.closing).toBe(1530);
    expect(buildLedger(shown, "0000-01-01", "9999-12-31").closing).toBe(1330);
  });
  it("구천년을 펼쳐도 지금 잔액은 같고, 2025-11-01 줄이 신천년 이월로 맞춘다", () => {
    const y25 = buildLedger(lines, ...periodOf(2025, null));
    expect(y25.opening).toBe(1450);
    const adj = y25.days.flatMap((d) => d.lines).find((l) => l.kind === "adjust");
    expect(adj).toMatchObject({ date: "2025-11-01", total: 1500 - 1950 });
    expect(adj?.name).toContain("여기부터 신천년 장부");
    expect(buildLedger(lines, "0000-01-01", "9999-12-31").closing).toBe(1330);
  });
});

describe("미수는 신천년 기준", () => {
  it("신천년에 없는 구천년 고객은 2025-11-01에 잔액을 0으로 정리한다", () => {
    const lines = fromLedgerEntries([
      row({ source_key: "old-gj:mjc:3:2024-01-01", book: "old-gj", legacy_customer_code: "3", entry_date: "2024-01-01", kind: "carry", total_amount: 300 }),
      row({ source_key: "old-gj:mj:1", book: "old-gj", legacy_customer_code: "3", entry_date: "2025-03-01", kind: "sale", total_amount: 50 }),
      row({ source_key: "old-jh:mj:2", book: "old-jh", legacy_customer_code: "8", entry_date: "2025-05-01", kind: "sale", total_amount: 20 }),
    ]);
    expect(buildLedger(lines, ...periodOf(2025, 10)).closing).toBe(370);
    const nov = buildLedger(lines, ...periodOf(2025, 11));
    expect(nov.days[0].lines[0]).toMatchObject({ kind: "adjust", total: -370 });
    expect(nov.closing).toBe(0);
  });
});

describe("거래 원장에서 바로 넣은 거래·입금", () => {
  it("앱 입력 전표는 전표끼리 묶고, 앱 입금은 입금 줄, 천년경영 기간 안의 앱 줄은 뺀다", async () => {
    const { fromLedgerEntries, fromAppPayments, afterCutoff, appSlipOf, buildLedger } = await import("./customerLedger");
    const rows = [
      { id: "a", book: "app", source_key: "app:s1:1", entry_date: "2026-12-01", kind: "sale" as const, item_name: "공임", spec: null, item_code: null, quantity: 1, unit: null, unit_price: 50000, supply_amount: 45455, vat_amount: 4545, total_amount: 50000, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null },
      { id: "b", book: "app", source_key: "app:s1:2", entry_date: "2026-12-01", kind: "sale" as const, item_name: "엔진오일", spec: "4L", item_code: null, quantity: 2, unit: null, unit_price: 38000, supply_amount: 69091, vat_amount: 6909, total_amount: 76000, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null },
      { id: "c", book: "app", source_key: "app:s0:1", entry_date: "2026-11-20", kind: "sale" as const, item_name: "이미 천년경영에", spec: null, item_code: null, quantity: 1, unit: null, unit_price: 9000, supply_amount: 0, vat_amount: 0, total_amount: 9000, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null },
    ];
    const lines = fromLedgerEntries(rows);
    expect(lines.map((l) => [l.source, l.group])).toEqual([["app", "app:s1"], ["app", "app:s1"], ["app", "app:s0"]]);
    expect(appSlipOf("app:s1:memo")).toBe("s1");
    expect(appSlipOf("new:mj:1")).toBeNull();
    const pays = fromAppPayments([{ id: "p1", amount: 30000, paid_date: "2026-12-01", method: "현금", notes: "거래 때 받은 돈" }, { id: "p2", amount: 96000, paid_date: "2026-12-05", method: "계좌이체", notes: "농협" }]);
    expect(pays.map((p) => p.name)).toEqual(["입금(현금)", "입금(계좌이체) · 농협"]);
    const shown = afterCutoff([...lines, ...pays], "2026-11-26");
    expect(shown.map((l) => l.key)).toEqual(["app:s1:1", "app:s1:2", "fp:p1", "fp:p2"]);
    const v = buildLedger(shown, "2026-01-01", "2026-12-31");
    expect(v.closing).toBe(0);
    expect(v.sum.total).toBe(126000);
    expect(v.sum.paid).toBe(126000);
  });
});

describe("입금전표 할인", () => {
  it("할인은 할인 줄로, 통장은 입금 줄에", async () => {
    const { fromAppPayments, buildLedger } = await import("./customerLedger");
    const ls = fromAppPayments([
      { id: "a", amount: 1000000, paid_date: "2026-12-01", method: "계좌이체", notes: null, bank_account: "농협 301-0151", is_discount: false },
      { id: "b", amount: 50000, paid_date: "2026-12-01", method: "할인", notes: "끝전", is_discount: true },
    ]);
    expect(ls.map((l) => [l.kind, l.name, l.paid, l.discount])).toEqual([["payment", "입금(계좌이체) 농협 301-0151", 1000000, 0], ["discount", "할인 · 끝전", 0, 50000]]);
    const v = buildLedger(ls, "2026-01-01", "2026-12-31");
    expect(v.sum.paid).toBe(1000000);
    expect(v.sum.discount).toBe(50000);
  });
});

describe("장부 전환일", () => {
  const row = (p: Record<string, unknown>) => ({
    id: String(p.source_key), book: "new", legacy_customer_code: "A1", item_name: "-", spec: null, item_code: null, quantity: null, unit: null, unit_price: 0,
    supply_amount: 0, vat_amount: 0, total_amount: 0, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null, ...p,
  }) as never;

  it("전환일 전은 천년경영, 전환일부터는 CSGM 줄만 — 잔액이 계정(이월 + CSGM 거래)과 같다", async () => {
    const { bookLines, fromLedgerEntries, buildLedger } = await import("./customerLedger");
    const rows = [
      row({ source_key: "mj:1", entry_date: "2025-04-01", kind: "carry", total_amount: 5_000_000 }),
      row({ source_key: "mj:2", entry_date: "2026-11-10", kind: "sale", total_amount: 1_000_000 }),
      row({ source_key: "mj:3", entry_date: "2026-11-20", kind: "payment", paid_amount: 300_000 }),
      // 병행 기간에 천년경영에도 적어 가져온 12월 줄: 비교용이라 장부에서 뺀다
      row({ source_key: "mj:4", entry_date: "2026-12-01", kind: "sale", total_amount: 130_000 }),
      // CSGM 줄 (수리 한 건 = 부품 + 공임, 그 자리 입금)
      row({ source_key: "repair:r1:1", book: "app", entry_date: "2026-12-01", kind: "sale", item_name: "오일필터", item_code: "1A1000-40000", quantity: 2, unit_price: 15000, total_amount: 30_000, origin_type: "repair", origin_id: "r1" }),
      row({ source_key: "repair:r1:2", book: "app", entry_date: "2026-12-01", kind: "sale", item_name: "공임", total_amount: 100_000, origin_type: "repair", origin_id: "r1" }),
      row({ source_key: "payment:p1:1", book: "app", entry_date: "2026-12-01", kind: "payment", item_name: "입금(현금)", paid_amount: 30_000, origin_type: "payment", origin_id: "p1" }),
      // 기계 판매 + 보상 대물
      row({ source_key: "machine:h1:1", book: "app", entry_date: "2026-12-02", kind: "sale", item_name: "기계 판매 · 얀마 YT6145", total_amount: 100_000_000, origin_type: "machine", origin_id: "h1" }),
      row({ source_key: "machine:h2:1", book: "app", entry_date: "2026-12-02", kind: "payment", item_name: "보상 중고 (대물)", paid_amount: 63_000_000, origin_type: "machine", origin_id: "h2" }),
    ];
    const b = bookLines(rows, "2026-12-01");
    expect(b.hiddenMj).toBe(1);
    const lines = fromLedgerEntries(b.rows);
    expect(lines.filter((l) => l.source !== "mjsoft").map((l) => [l.source, l.group])).toEqual([
      ["repair", "repair:r1"], ["repair", "repair:r1"], ["app_pay", "payment:p1"], ["machine", "machine:h1"], ["machine", "machine:h2"],
    ]);
    expect(lines.find((l) => l.source === "app_pay")?.originId).toBe("p1");
    const all = buildLedger(lines, "0000-01-01", "9999-12-31");
    // 이월 570만 (500만 + 100만 − 30만) + 수리 13만 − 입금 3만 + 기계 1억 − 대물 6,300만
    expect(all.closing).toBe(5_700_000 + 130_000 - 30_000 + 100_000_000 - 63_000_000);
    const dec = buildLedger(lines, "2026-12-01", "2026-12-31");
    expect(dec.opening).toBe(5_700_000);
    expect(dec.sum.total).toBe(100_130_000);
  });

  it("전환일을 모르면(예전 DB) 다 쓴다", async () => {
    const { bookLines } = await import("./customerLedger");
    const rows = [row({ source_key: "x", entry_date: "2026-12-05", kind: "sale" })];
    expect(bookLines(rows, null)).toEqual({ rows, hiddenMj: 0 });
  });
});

describe("두 번 적기 막기", () => {
  it("같은 금액 줄이나 거래 합계를 찾고, 작은 금액은 건너뛴다", async () => {
    const { similarLedgerLines, nearbyRange } = await import("./customerLedger");
    const rows = [
      { entry_date: "2026-12-01", item_name: "기계 판매 · 기타 TR36", total_amount: 12_000_000, origin_type: "machine", origin_id: "h1", kind: "sale" },
      { entry_date: "2026-12-01", item_name: "SENSOR,HEADER-UNIT", total_amount: 1_845_000, origin_type: "repair", origin_id: "r1", kind: "sale" },
      { entry_date: "2026-12-01", item_name: "요소수", total_amount: 15_000, origin_type: "repair", origin_id: "r1", kind: "sale" },
      { entry_date: "2026-12-01", item_name: "공임", total_amount: 150_000, origin_type: "repair", origin_id: "r1", kind: "sale" },
    ];
    expect(similarLedgerLines(rows, [12_000_000])).toEqual(["12/01 기계 판매 「기계 판매 · 기타 TR36」 12,000,000원"]);
    expect(similarLedgerLines(rows, [2_010_000])).toEqual(["12/01 수리 「SENSOR,HEADER-UNIT 외 2줄」 2,010,000원"]);
    expect(similarLedgerLines(rows, [15_000])).toEqual([]);
    expect(similarLedgerLines(rows, [999_000])).toEqual([]);
    expect(nearbyRange("2026-12-01")).toEqual(["2026-11-24", "2026-12-08"]);
  });
});

describe("미수 함께: 가족 대표 장부의 이름표", () => {
  it("이름표 줄은 원장과 거래명세서에 누구 거래인지 붙는다", async () => {
    const { fromLedgerEntries, ledgerToStatement } = await import("./customerLedger");
    const base = { book: "app", spec: null, item_code: null, quantity: 1, unit: null, supply_amount: 0, vat_amount: 0, paid_amount: 0, discount_amount: 0, is_free: false, recorded_at: null, origin_type: "repair", origin_id: "r1" };
    const lines = fromLedgerEntries([
      { ...base, id: "a", source_key: "repair:r1:1", entry_date: "2026-12-03", kind: "sale" as const, item_name: "공임", unit_price: 100000, total_amount: 100000, for_customer_id: "son" },
      { ...base, id: "b", source_key: "repair:r2:1", entry_date: "2026-12-03", kind: "sale" as const, item_name: "필터", unit_price: 20000, total_amount: 20000, origin_id: "r2" },
      { ...base, id: "c", source_key: "repair:r3:1", entry_date: "2026-12-03", kind: "memo" as const, item_name: "무상 점검", unit_price: 0, total_amount: 0, origin_id: "r3", for_customer_id: "gone" },
    ], new Map([["son", "손님아들"]]));
    expect(lines.map((l) => [l.forCustomerId, l.forName])).toEqual([["son", "손님아들"], [null, null], ["gone", "가족"]]);
    const doc = ledgerToStatement(lines, { name: "손님아빠" });
    expect(doc.lines.map((l) => l.name)).toEqual(["[손님아들] 공임", "필터"]);
    expect(doc.notes).toContain("[가족] 무상 점검");
  });
});

describe("명세서 부가세 구분", () => {
  const line = (p: Partial<LedgerLine>): LedgerLine => ({
    key: "k", date: "2026-12-05", kind: "sale", source: "app", group: "g", code: null, name: "부품", spec: null, qty: 1, unit: null,
    unitPrice: 0, supply: 0, vat: 0, total: 0, paid: 0, discount: 0, isFree: false, waived: 0, time: null, ...p,
  });
  it("CSGM 줄은 적힌 구분, 천년경영 줄은 부가세 0이면 영세율", () => {
    expect(statementTaxType([line({ total: 1000, supply: 1000, taxType: "영세" }), line({ total: 500, supply: 500, vat: 0 })])).toBe("영세");
    expect(statementTaxType([line({ total: 1100, supply: 1000, vat: 100 }), line({ total: 500, supply: 500, taxType: "영세" })])).toBe("과세");
    expect(statementTaxType([line({ kind: "payment", total: 0, paid: 1000 }), line({ total: 2200, supply: 2000, vat: 200, taxType: "과세" })])).toBe("과세");
  });
});
