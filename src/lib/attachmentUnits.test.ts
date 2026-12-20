import { describe, expect, it } from "vitest";
import { byYear, daysInStock, digitCore, isUnitLedgerLine, ledgerTerm, mountedFromUnits, normModel, sortUnits, summariesByCatalog, unitSummary, type UnitRow } from "./attachmentUnits";

const u = (p: Partial<UnitRow>): UnitRow => ({
  id: Math.random().toString(36), model_name: "KR5500++", serial_number: null, status: "판매완료", entry_date: null,
  purchase_price: null, sale_price: null, sale_date: null, catalog_id: "c1", ...p,
});

describe("normModel", () => {
  it("matches the DB rule", () => {
    expect(normModel("KR 5500++")).toBe("KR5500++");
    expect(normModel("hit550l-5113")).toBe("HIT550L5113");
    expect(normModel("무논정지기 5100 (대호)")).toBe("무논정지기5100대호");
  });
});

describe("unitSummary", () => {
  it("counts stock, sold, mounted and averages only known prices", () => {
    const s = unitSummary([
      u({ status: "재고중", entry_date: "2026-11-02", purchase_price: 2_000_000 }),
      u({ status: "판매완료", entry_date: "2026-03-01", sale_date: "2026-03-05", sale_price: 2_900_000, purchase_price: 2_200_000 }),
      u({ status: "판매완료", entry_date: "2025-05-01", sale_date: "2025-05-01" }),
    ], [{ id: "a", machine_id: "m", name: "x", model: null, serial_number: null, catalog_id: "c1", created_at: null }]);
    expect(s).toMatchObject({ total: 3, stock: 1, sold: 2, mounted: 1, buyAvg: 2_100_000, buyKnown: 2, sellAvg: 2_900_000, sellKnown: 1, lastIn: "2026-11-02", lastSale: "2026-03-05" });
  });
  it("groups by catalog", () => {
    const m = summariesByCatalog([u({ catalog_id: "a" }), u({ catalog_id: "a", status: "재고중" }), u({ catalog_id: "b" }), u({ catalog_id: null })], []);
    expect(m.get("a")?.total).toBe(2);
    expect(m.get("a")?.stock).toBe(1);
    expect(m.get("b")?.sold).toBe(1);
    expect(m.size).toBe(2);
  });
});

describe("byYear / sortUnits / daysInStock", () => {
  it("counts arrivals and sales per year, newest first", () => {
    expect(byYear([u({ entry_date: "2026-01-02", sale_date: "2026-02-01" }), u({ entry_date: "2025-12-30", status: "재고중" })]))
      .toEqual([{ year: "2026", in: 1, sold: 1 }, { year: "2025", in: 1, sold: 0 }]);
  });
  it("lists the oldest stock first and the latest sale first", () => {
    const s = sortUnits([u({ id: "s2", status: "재고중", entry_date: "2026-10-01" }), u({ id: "s1", status: "재고중", entry_date: "2026-01-01" }),
      u({ id: "x1", sale_date: "2025-01-01" }), u({ id: "x2", sale_date: "2026-01-01" })]);
    expect(s.stock.map((r) => r.id)).toEqual(["s1", "s2"]);
    expect(s.sold.map((r) => r.id)).toEqual(["x2", "x1"]);
  });
  it("counts days in stock", () => {
    expect(daysInStock("2026-11-01", "2026-12-01")).toBe(30);
    expect(daysInStock(null, "2026-12-01")).toBeNull();
  });
});

describe("ledger lines", () => {
  it("picks the searchable model word", () => {
    expect(ledgerTerm("KR5500++")).toBe("KR5500");
    expect(ledgerTerm("T860+")).toBe("T860");
    expect(ledgerTerm("30파이(TS타입) SH-500")).toBe("SH-500");
    expect(ledgerTerm("MGW")).toBeNull();
    expect(ledgerTerm("T36")).toBeNull();
  });
  it("keeps machine sale lines and drops part or repair lines", () => {
    expect(isUnitLedgerLine("대호무논정지기KR5500++", "KR5500++")).toBe(true);
    expect(isUnitLedgerLine("무논정지기-KR5500++", "KR5500++")).toBe(true);
    expect(isUnitLedgerLine("휴립복토기제품-T860+", "T860+")).toBe(true);
    expect(isUnitLedgerLine("한우복토기(T860+", "T860+")).toBe(true);
    expect(isUnitLedgerLine("대호베토기발-T860+", "T860+")).toBe(false);
    expect(isUnitLedgerLine("미장날-T860+ (대호)", "T860+")).toBe(false);
    expect(isUnitLedgerLine("보조날개(대호)5300", "KR5300++")).toBe(false);
    expect(isUnitLedgerLine("대호무논정지기KR5300++", "KR5500++")).toBe(false);
  });
  it("finds the number to suggest unlinked look-alikes", () => {
    expect(digitCore("KR5100++")).toBe("5100");
    expect(digitCore("T860+")).toBe("860");
    expect(digitCore("MGW")).toBeNull();
  });
});

describe("mounted units", () => {
  const base: UnitRow = { id: "u1", model_name: "FT08", serial_number: "TFT08-1", status: "재고중", entry_date: "2026-01-02", purchase_price: null, sale_price: null, sale_date: null, catalog_id: "c1" };
  it("lists only units hanging on a machine, pointing at that machine", () => {
    const host = { id: "h1", model_name: "YR08", serial_number: "S-1", status: "재고중", customers: null };
    const rows = mountedFromUnits([
      { ...base, mounted_on: "h1", host },
      { ...base, id: "u2", mounted_on: null },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "u1", machine_id: "h1", model: "FT08", serial_number: "TFT08-1", status: "재고중", machines: host });
  });
  it("counts mounted units in the catalog summary too", () => {
    const units = [{ ...base, mounted_on: "h1" }, { ...base, id: "u2", status: "판매완료", sale_date: "2026-03-01" }];
    const s = summariesByCatalog(units, mountedFromUnits(units)).get("c1")!;
    expect(s).toMatchObject({ total: 2, stock: 1, sold: 1, mounted: 1 });
  });
});
