import { useQuery } from "@tanstack/react-query";
import { GL_KEY } from "@/components/books/booksData";
import { callRpc } from "@/lib/callRpc";
import type { GlVoucher } from "@/lib/glAccounts";
import type { BookLine, ManualStatus } from "@/lib/ledgerBooks";

/**
 * 가이드 칸과 아래 분개 칸이 읽는 0166 함수. 모양의 주인은 src/lib/ledgerBooks.ts (core) 이고, 거기에 같은 이름이 생기면 이 파일은 그것을 다시 내보내기만 한다.
 */
/** gl_partner_card(p {name? | code?}): 거래처 한 곳의 정보. 주민등록번호는 절대 오지 않는다 (사업자번호만) */
export type PartnerCard = {
  code: number | null; name: string; kind: "customer" | "vendor" | "bank" | "card" | "etc" | null; bizno: string | null;
  /** 계정마다 남은 잔액 (차변 − 대변) */
  balances: { k: string; bal: number }[];
  /** 최근 전표 8장 */
  recent: { id: string; d: string; source: string; memo: string | null; total: number }[];
  /** 이 거래처에서 자주 쓴 분개 (최근 400일): 차변 계정과 대변 계정의 조합과 횟수 */
  combos: { dr: string[]; cr: string[]; n: number }[];
};
export const usePartnerCard = (partner: string | number | null | undefined, enabled = true) => {
  const p = typeof partner === "number" ? { code: partner } : { name: (partner ?? "").trim() };
  return useQuery({ queryKey: [...GL_KEY, "gl_partner_card", p], enabled: enabled && (typeof partner === "number" || !!(partner ?? "").trim()), staleTime: 60_000, queryFn: () => callRpc<PartnerCard>("gl_partner_card", { p }), retry: false });
};

/** gl_voucher(p {id | key}): 전표 한 장. 손 전표면 manual 에 rev·상태·고칠 수 있는지가 온다 */
export type SplitVoucher = Omit<GlVoucher, "lines" | "vat" | "flags" | "frozen" | "for_month" | "detail" | "updated_at" | "grp" | "bizno" | "total"> & {
  lines: BookLine[]; total?: number; frozen?: boolean; flags?: string[]; vat?: Record<string, unknown> | null;
  manual?: { id: string; rev: number; no: number; status: ManualStatus; can_edit: boolean; created_by_name?: string | null } | null;
};
export const useVoucher = (at: { id?: string | null; key?: string | null }, enabled = true) => {
  const p = at.id ? { id: at.id } : { key: at.key };
  return useQuery({ queryKey: [...GL_KEY, "gl_voucher", p], enabled: enabled && !!(at.id || at.key), staleTime: 30_000, queryFn: () => callRpc<SplitVoucher | null>("gl_voucher", { p }), retry: false });
};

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
