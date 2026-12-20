/**
 * 고객 과세 구분 (migration 0101).
 * 천년경영에서처럼 고객마다 정한다: 과세는 합계에 부가세 10%가 들어 있고(공급가 = 합계 ÷ 1.1),
 * 영세율(농업인 영세율 대상 등)과 면세는 같은 값을 받되 공급가 = 합계, 부가세 0.
 */
export type TaxType = "과세" | "영세" | "면세";

export const TAX_TYPES: TaxType[] = ["과세", "영세", "면세"];

/** 칩·배지에 쓰는 이름 */
export const TAX_TYPE_LABEL: Record<TaxType, string> = { 과세: "과세", 영세: "영세율", 면세: "면세" };

/** 고객 등록·수정 칩 아래 짧은 설명 */
export const TAX_TYPE_HINT: Record<TaxType, string> = {
  과세: "부가세 10% 포함",
  영세: "부가세 0",
  면세: "부가세 없음",
};

export function asTaxType(v: unknown): TaxType {
  return v === "영세" || v === "면세" ? v : "과세";
}

/** 합계를 공급가·부가세로 나눈다 (DB ledger_entries_tax 와 같은 규칙: 과세만 ÷1.1 반올림) */
export function taxSplit(total: number, t: TaxType = "과세"): { supply: number; vat: number } {
  const sum = Math.round(Number(total) || 0);
  if (t !== "과세") return { supply: sum, vat: 0 };
  const supply = Math.round(sum / 1.1);
  return { supply, vat: sum - supply };
}

/**
 * 원장 줄들의 과세 구분으로 명세서 한 장의 구분을 정한다.
 * 금액 있는 매출 줄이 모두 영세율(또는 모두 면세)이면 그 구분, 섞였거나 모르면 과세.
 */
export function taxTypeOfLines(lines: { tax_type?: string | null; total?: number | null }[]): TaxType {
  const kinds = new Set(lines.filter((l) => Number(l.total ?? 0) !== 0 && l.tax_type).map((l) => asTaxType(l.tax_type)));
  return kinds.size === 1 ? [...kinds][0] : "과세";
}
