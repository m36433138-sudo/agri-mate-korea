import { describe, expect, it } from "vitest";
import type { HometaxRow, Party } from "./hometaxExcel";
import { defaultChoice, fillOptions, planCounts, planVendors, syncPayload, vendorNameKey, type VendorLite } from "./taxVendors";

// 번호·상호는 모두 지어낸 것
const party = (no: string | null, name: string, ceo: string | null = "대표가"): Party => ({ id: no ? { type: "biz_no", no } : { type: "resident_masked", no: "900101-1******" }, sub: null, name, ceo, email: null });
let seq = 0;
const inv = (sup: Party, total = 110_000): HometaxRow => ({
  line: ++seq, confirmNum: `n${seq}`, writeDate: "2026-12-10", issueDate: null, sendDate: null, docKind: "세금계산서", taxType: "과세", purpose: null, modified: false,
  supplier: sup, buyer: party("0000000001", "우리"), supply: Math.round(total / 1.1), vat: total - Math.round(total / 1.1), total, raw: {}, items: [], masked: false,
});
const v = (id: string, name: string, business_number: string | null = null): VendorLite => ({ id, name, business_number });

describe("업체 이름 비교", () => {
  it("(주)·주식회사·띄어쓰기·기호를 빼고 본다", () => {
    expect(vendorNameKey("업체A농기(주)")).toBe(vendorNameKey("주식회사 업체A 농기"));
    expect(vendorNameKey("㈜업체-B")).toBe("업체b");
    expect(vendorNameKey("유한회사 업체C")).toBe("업체c");
    expect(vendorNameKey("업체A농기")).not.toBe(vendorNameKey("업체A농기계부품"));
  });
});

describe("홈택스 매입 공급자 ↔ 업체관리", () => {
  const vendors = [
    v("v1", "업체A", "000-00-00031"),          // 번호가 같다 → 그대로
    v("v2", "업체B상사"),                       // 번호 없는 같은 이름 → 번호 채우기
    v("v3", "업체C"), v("v4", "업체C"),          // 같은 이름 둘 → 골라야
    v("v5", "업체D", "000-00-00099"),           // 이름은 같은데 다른 번호
    v("v6", "업체E", "000-00-00055"), v("v7", "업체E지점", "0000000055"), // 같은 번호 둘
    v("v8", "업체F농기"),
  ];
  const rows = [
    inv(party("0000000031", "업체A(주)")), inv(party("0000000031", "업체A(주)"), 220_000),
    inv(party("0000000032", "(주)업체B상사")),
    inv(party("0000000033", "업체C")),
    inv(party("0000000034", "업체D")),
    inv(party("0000000055", "업체E")),
    inv(party("0000000036", "새업체")),
    inv(party(null, "개인가", null)),
  ];
  const plan = planVendors(rows, vendors);
  const by = (name: string) => plan.find((r) => r.name === name)!;

  it("번호로 먼저, 없으면 번호 없는 같은 이름 업체로 맞춘다", () => {
    expect(by("업체A(주)")).toMatchObject({ state: "matched", vendor: { id: "v1" }, count: 2, total: 330_000 });
    expect(by("(주)업체B상사")).toMatchObject({ state: "fill", vendor: { id: "v2" } });
    expect(by("업체C")).toMatchObject({ state: "pick", vendor: null });
    expect(by("업체C").candidates.map((x) => x.id)).toEqual(["v3", "v4"]);
    expect(by("업체D")).toMatchObject({ state: "other_no" });
    expect(by("업체E")).toMatchObject({ state: "same_no" });
    expect(by("새업체")).toMatchObject({ state: "create" });
    expect(by("개인가")).toMatchObject({ state: "no_number", bizNo: null });
    expect(plan[0].state).toBe("pick"); // 고를 것부터
    expect(plan.at(-1)!.state).toBe("matched");
  });

  it("처음엔 하나뿐인 같은 이름엔 번호 적기, 없으면 새로, 애매하면 그대로 둔다", () => {
    expect(defaultChoice(by("(주)업체B상사"))).toEqual({ kind: "fill", vendorId: "v2" });
    expect(defaultChoice(by("새업체"))).toEqual({ kind: "create" });
    for (const n of ["업체C", "업체D", "업체E", "개인가", "업체A(주)"]) expect(defaultChoice(by(n))).toEqual({ kind: "skip" });
  });

  it("보낼 줄: 고른 대로, 이어진 줄·번호 없는 줄은 빼고", () => {
    expect(syncPayload(plan, {})).toEqual([
      { biz_no: "0000000032", name: "(주)업체B상사", ceo: "대표가", vendor_id: "v2" },
      { biz_no: "0000000036", name: "새업체", ceo: "대표가" },
    ]);
    const picked = syncPayload(plan, { [by("업체C").key]: { kind: "fill", vendorId: "v4" }, [by("새업체").key]: { kind: "skip" }, [by("업체D").key]: { kind: "create" } });
    expect(picked.map((x) => [x.name, x.vendor_id ?? "새로"])).toEqual([["업체C", "v4"], ["업체D", "새로"], ["(주)업체B상사", "v2"]]);
    expect(planCounts(plan, {})).toEqual({ matched: 1, fill: 1, create: 1, left: 3, noNumber: 1 });
  });

  it("우리 사업장끼리 주고받은 계산서의 공급자는 거래처로 만들지 않는다", () => {
    const mixed = [inv(party("0000000002", "우리지점")), inv(party("0000000036", "새업체"))];
    expect(planVendors(mixed, vendors, ["000-00-00001", "000-00-00002", null]).map((r) => r.name)).toEqual(["새업체"]);
  });

  it("직접 고를 업체는 번호 없는 곳만, 이름이 비슷한 것부터", () => {
    const opts = fillOptions(by("(주)업체B상사"), vendors).map((x) => x.id);
    expect(opts[0]).toBe("v2");
    expect(opts).not.toContain("v1");
    expect(opts).toHaveLength(4);
  });
});
