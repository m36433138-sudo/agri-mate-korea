/**
 * 매입가가 어떤 기준으로 적힌 값인지 (migration 0142 price_basis).
 * 얀마 명세서·정산서는 공급가(부가세 뺀 값), 업체 매입 전표는 부가세를 넣은 값이라 섞이면 10%가 어긋난다.
 * 비어 있으면 0142 전의 매입가이거나 손으로 고친 값이라 기준을 모른다.
 */
export type PriceBasis = "공급가" | "포함";

/** 매입가 아래에 작게 보일 말. 매입가가 없으면 null */
export function priceBasisNote(price: number | string | null | undefined, basis: string | null | undefined): string | null {
  if (!(Number(price) > 1)) return null; // 1원은 「가격 모름」 자리값
  return basis === "공급가" ? "부가세 뺀 값" : basis === "포함" ? "부가세 넣은 값" : "부가세 기준 모름";
}
