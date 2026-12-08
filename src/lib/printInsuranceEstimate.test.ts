import { describe, expect, it } from "vitest";
import { insuranceEstimateHtml, koreanAmount, vatSplit } from "./printInsuranceEstimate";
import type { EstimateItem } from "./insuranceEstimate";

describe("견적서 금액", () => {
  it("한글 금액 (일십·일백처럼 일을 붙인다)", () => {
    expect(koreanAmount(109813)).toBe("일십만구천팔백일십삼");
    expect(koreanAmount(14203519)).toBe("일천사백이십만삼천오백일십구");
    expect(koreanAmount(100000000)).toBe("일억");
    expect(koreanAmount(1005)).toBe("일천오");
    expect(koreanAmount(0)).toBe("영");
  });
  it("부가세 포함 금액을 공급가액+부가세로 나누고 합이 맞는다", () => {
    expect(vatSplit(109813)).toEqual({ supply: 99830, vat: 9983 }); // 얀마 견적서와 같은 값
    const s = vatSplit(14203519);
    expect(s.supply + s.vat).toBe(14203519);
  });
});

describe("견적서 HTML", () => {
  const items: EstimateItem[] = [
    { key: "a", item_type: "부품", part_code: "1E6680-14200", part_name: "체인 <415X226>", quantity: 1, unit_price: 109813, diagram_id: "d1", diagram_title: "주행 체인" },
    { key: "b", item_type: "공임", part_code: "", part_name: "수리 공임", quantity: 1, unit_price: 50000 },
  ];
  const html = insuranceEstimateHtml(items, {
    customerName: "김영수", insuranceCompany: "NH농협손해보험", docNumber: "INS-261123-01",
    company: { company_name: "주식회사 광문", ceo_name: "안정미", business_number: "415-81-53203", stamp_url: "data:image/png;base64,AAA" },
    diagrams: [{ id: "d1", title: "주행 체인", model: "YH7140", imageUrl: "https://x/img.jpg", marks: [{ no: 1, x: 10, y: 20, w: 5, h: 3 }] }],
    printedAt: new Date(2026, 10, 23),
  });
  it("선택한 사업장·대표 (인)·도장·한글 금액이 들어간다", () => {
    expect(html).toContain("주식회사 광문");
    expect(html).toContain("415-81-53203");
    expect(html).toContain('안정미<em>(인)<img src="data:image/png;base64,AAA" alt="직인"></em>');
    expect(html).toContain("일금 일십오만구천팔백일십삼원정");
    expect(html).toContain("YANMAR");
    expect(html).toContain("2026.12.23까지");
  });
  it("도면 쪽에 견적 줄 번호로 형광펜 표시를 하고, 글자는 이스케이프한다", () => {
    expect(html).toContain('class="hl" style="left:10%;top:20%;width:5%;height:3%"><i>1</i>');
    expect(html).toContain("부품 위치 도면 1/1");
    expect(html).toContain("도면 1 · 주행 체인");
    expect(html).toContain("체인 &lt;415X226&gt;");
    expect(html).not.toContain("<415X226>");
  });
  it("보험 견적은 기본으로 부가세 줄과 「부가세 포함」 문구가 없다", () => {
    expect(html).toContain('<div class="total"><span>합계</span><b>159,813원</b></div>');
    expect(html).not.toContain("부가세");
    expect(html).not.toContain("공급가액");
  });
  it("부가세를 켜면 공급가액·부가세로 나눠 적는다", () => {
    const h = insuranceEstimateHtml(items, { customerName: "x", showVat: true });
    expect(h).toContain("견적금액 (부가세 포함)");
    expect(h).toContain("<span>공급가액</span><b>145,285원</b>");
    expect(h).toContain("<span>부가세 (10%)</span><b>14,528원</b>");
    expect(h).toContain("위 금액은 부가세가 포함된 금액입니다.");
  });
  it("도면이 없으면 도면 쪽이 없다", () => {
    const h = insuranceEstimateHtml(items, { customerName: "x" });
    expect(h).not.toContain('class="sheet"');
    expect(h).toContain("<em>(인)</em>");
  });
});

describe("부품 견적서 HTML", () => {
  const items: EstimateItem[] = [
    { key: "a", item_type: "부품", part_code: "1E6680-14200", part_name: "체인", quantity: 2, unit_price: 45000 },
    { key: "b", item_type: "공임", part_code: "", part_name: "교체 공임", quantity: 1, unit_price: 30000 },
  ];
  const html = insuranceEstimateHtml(items, {
    kind: "parts", customerName: "박철민", customerPhone: "010-1234-5678", customerAddress: "장흥군 장흥읍", machine: "YT5113A",
    insuranceCompany: "보험사가 보이면 안 됨", discount: 10000, docNumber: "261201-003", printedAt: new Date(2026, 11, 1),
  });
  it("부품 견적 문구와 고객 주소, 보험 칸 없음", () => {
    expect(html).toContain("PARTS ESTIMATE · 부품 견적");
    expect(html).toContain("장흥군 장흥읍");
    expect(html).toContain("<h3>비 고</h3>");
    expect(html).not.toContain("보험사가 보이면 안 됨");
    expect(html).not.toContain("접수번호");
  });
  it("할인을 빼고 한글 금액·합계·부가세를 낸다", () => {
    expect(html).toContain("<span>할인</span><b>-10,000원</b>");
    expect(html).toContain("일금 일십일만원정"); // 120,000 - 10,000
    expect(html).toContain('<div class="total"><span>합계</span><b>110,000원</b></div>');
    expect(html).toContain("<span>공급가액</span><b>100,000원</b>");
  });
  it("부품 견적도 끄면 부가세 없이 합계만", () => {
    const h = insuranceEstimateHtml(items, { kind: "parts", customerName: "x", discount: 10000, showVat: false });
    expect(h).toContain('<div class="total"><span>합계</span><b>110,000원</b></div>');
    expect(h).not.toContain("부가세");
  });
});
