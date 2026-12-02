import { describe, expect, it } from "vitest";
import { daysInStock, defaultTitle, isPublicListing, marketCategory, marketItem, marketManufacturer, publishProblems, usedSummary, type UsedListing, type UsedRow } from "./usedMachines";

const L = (p: Partial<UsedListing> = {}): UsedListing => ({
  id: "l1", machine_id: "m1", public_id: "ab12cd34ef56", status: "listed", publish_market: true, title: null, asking_price: 23_000_000, min_price: 21_000_000,
  price_negotiable: true, model_year: 2019, hours: 820, horsepower: 113, rows_count: null, grade: "A", tire_condition: "양호", region: "전남 장흥",
  description: "캐빈·에어컨", highlights: ["캐빈", "로더"], photo_ids: ["p1", "p2"], seller_name: null, seller_phone: null, memo: "손님 김씨 문의",
  listed_at: "2026-11-20T00:00:00Z", sold_at: null, updated_at: "2026-12-01T00:00:00Z", ...p,
});
const M = { model_name: "YT5113A", manufacturer: "얀마", classification: "농업용트랙터" };

describe("마켓 변환", () => {
  it("종류·제조사를 마켓 목록에 맞춘다", () => {
    expect([marketCategory("농업용트랙터"), marketCategory("콤바인"), marketCategory("이앙기"), marketCategory("관리기"), marketCategory("기타")])
      .toEqual(["tractor", "combine", "transplanter", "cultivator", "other"]);
    expect([marketManufacturer("구보다"), marketManufacturer("얀마"), marketManufacturer("LS"), marketManufacturer("펜트")]).toEqual(["구보타", "얀마", "LS", "기타"]);
  });
  it("제목이 없으면 연식·제조사·모델·종류·마력으로 만든다", () => {
    expect(defaultTitle(L(), M)).toBe("2019년식 얀마 YT5113A 트랙터 113마력");
    expect(defaultTitle(L({ model_year: null, horsepower: null, rows_count: 6 }), { model_name: "YR6D", manufacturer: "얀마", classification: "이앙기" })).toBe("얀마 YR6D 이앙기 6조");
  });
  it("밖으로는 정해진 칸만 — 최저가·메모는 안 나간다", () => {
    const it = marketItem(L(), M, ["u1", "u2"], { name: "주식회사 광문", phone: "061-000-0000" });
    expect(it).toMatchObject({ external_id: "ab12cd34ef56", category: "tractor", manufacturer: "얀마", price: 23_000_000, hours: 820, region: "전남", is_sold: false, status: "listed", seller_name: "주식회사 광문", images: ["u1", "u2"] });
    expect(JSON.stringify(it)).not.toMatch(/21000000|김씨|min_price|memo|machine_id/);
    // 전 주인·면세유는 화면에만 — 마켓으로 안 나간다
    const withOwner = { ...L(), prev_owner_name: "박전주", prev_owner_phone: "010-9999-8888", fuel_card_status: "pending" } as UsedListing;
    expect(JSON.stringify(marketItem(withOwner, M, [], { name: "x", phone: "y" }))).not.toMatch(/박전주|9999|fuel|prev_owner/);
  });
  it("마켓에 보이는 것: 올리기 켠 판매중·예약중, 판매완료는 30일까지", () => {
    const now = Date.parse("2026-12-02T00:00:00Z");
    expect(isPublicListing(L(), now)).toBe(true);
    expect(isPublicListing(L({ publish_market: false }), now)).toBe(false);
    expect(isPublicListing(L({ status: "preparing" }), now)).toBe(false);
    expect(isPublicListing(L({ status: "sold", sold_at: "2026-11-20T00:00:00Z" }), now)).toBe(true);
    expect(isPublicListing(L({ status: "sold", sold_at: "2026-10-01T00:00:00Z" }), now)).toBe(false);
  });
  it("올리기 전 빠진 것", () => {
    expect(publishProblems(L(), M)).toEqual([]);
    expect(publishProblems(L({ status: "preparing", asking_price: null, photo_ids: [] }), M)).toHaveLength(3);
  });
});

describe("화면 계산", () => {
  it("재고 일수·요약", () => {
    expect(daysInStock("2026-11-01", null, "2026-12-02")).toBe(31);
    expect(daysInStock("2026-11-01", "2026-11-11", "2026-12-02")).toBe(10);
    const row = (p: Partial<UsedListing>, price: number, st = "재고중") => ({ ...L(p), machines: { id: "m", model_name: "x", manufacturer: null, classification: null, serial_number: null, status: st, entry_date: null, purchase_price: price, sale_price: null, sale_date: null, notes: null } }) as UsedRow;
    const s = usedSummary([row({ status: "preparing", publish_market: false, asking_price: null }, 10), row({}, 20), row({ status: "sold" }, 30, "판매완료")]);
    expect(s).toMatchObject({ inStock: 2, onMarket: 1, stockCost: 30, asking: 23_000_000, priced: 1, margin: 23_000_000 - 20 });
    expect(s.by.sold).toBe(1);
  });
});
