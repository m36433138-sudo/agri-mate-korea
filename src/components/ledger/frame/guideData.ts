import type { VoucherOne } from "@/lib/ledgerBooks";

/** 아래 분개 칸이 그리는 전표 한 장 = gl_voucher 가 주는 모양 (src/lib/ledgerBooks.ts VoucherOne). 화면이 들고 있는 전표를 넘길 때도 이 모양으로 */
export type SplitVoucher = VoucherOne;

/** 저절로 만든 전표의 원래 화면 (「원본 열기」). 세무·마감 전표 화면의 것과 같은 길 */
const ORIGIN: Record<string, { t: string; to?: (id: string) => string }> = {
  repair: { t: "수리", to: () => "/repairs" }, part_sale: { t: "부품 판매" }, machine: { t: "기계 판매" }, slip: { t: "거래 입력" }, manual: { t: "직접 입력" }, gl_manual: { t: "손으로 친 전표", to: (id) => `/books?tab=entry&v=${id}` },
  insurance: { t: "보험수리", to: () => "/insurance-repairs" }, purchase: { t: "매입", to: (id) => `/purchases?purchase=${id}` }, expense: { t: "지출", to: () => "/expenses" }, bank: { t: "통장", to: () => "/bank?tab=tx" },
  advance: { t: "맡아 둔 계약금", to: () => "/receivables?tab=advance" }, fixed_asset: { t: "장부 자산", to: () => "/accounting?tab=assets" },
};
/** 원래 기록의 이름과 그 화면 주소 (갈 곳이 없으면 to 없음) */
export function originOf(v: { origin_type: string | null; origin_id: string | null }): { label: string; to?: string } | null {
  const o = v.origin_type ? ORIGIN[v.origin_type] : undefined;
  return o ? { label: o.t, to: o.to && v.origin_id ? o.to(v.origin_id) : undefined } : null;
}
