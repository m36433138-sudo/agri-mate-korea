import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GL_KEY, useGlSave } from "@/components/books/booksData";
import { callRpc } from "@/lib/callRpc";
import type { Balances, Book, BookLine, BulkAct, BulkResult, FundDaily, FundOutlook, FundPlan, FundPlanSave, FundPlans, ManualList, ManualStatus, ManualVat, ManualVoucher, Opening, OpeningLine, Partner, PartnerCard, PartnerKind, PartnerList,
  PartnerOpeningRow, PartnerOpenings, PartnerSave, PartnerSync, Trades, VoucherOne } from "@/lib/ledgerBooks";
import type { BookArgs } from "./useBookPick";

/**
 * 0164 함수 읽기. 모두 ["gl", 함수 이름, 인자] 열쇠라 저장(useGlSave)이나 「다시 셈하기」 뒤에 함께 다시 읽는다.
 * 조건이 바뀌는 동안에는 앞의 결과를 흐리게 보여 줄 수 있게 그대로 둔다 (isPlaceholderData).
 */
const get = <T,>(name: string, args: Record<string, unknown>, enabled: boolean) => ({ queryKey: [...GL_KEY, name, args], enabled, staleTime: 60_000, queryFn: () => callRpc<T>(name, args), placeholderData: (o: T | undefined) => o });

export type BalancesArgs = BookArgs & { by: "account" | "partner" | "day" | "month"; keys?: string[] };
/** gl_balances: 계정·거래처·날·달마다 기초(open)와 차변·대변 */
export const useBalances = (p: BalancesArgs, enabled = true) => useQuery(get<Balances>("gl_balances", { p }, enabled));

export type BookQuery = BookArgs & { keys?: string[]; partner?: string; q?: string; limit?: number; offset?: number };
/** gl_book: 한 계정(chart.keysOf(code))이나 거래처의 줄. 잔액(bal)은 나눠 읽어도 이어진다 */
export const useBook = (p: BookQuery, enabled = true) => useQuery(get<Book>("gl_book", { p }, enabled));

export type ManualQuery = BookArgs & { status?: ManualStatus; q?: string; limit?: number; offset?: number };
/** gl_manual_list: 손으로 친 전표 */
export const useManualList = (p: ManualQuery, enabled = true) => useQuery(get<ManualList>("gl_manual_list", { p }, enabled));

/** gl_opening_get: 한 사업자의 기초 잔액. 사업자를 고르기 전에는 읽지 않는다 */
export const useOpening = (company: string, enabled = true) => useQuery(get<Opening>("gl_opening_get", { p_company: company }, enabled && !!company && company !== "none"));

export type ManualSave = { id?: string; rev?: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; submit: boolean; approve?: boolean; client_key?: string; partner?: string | null; pc?: number | null; vat?: ManualVat | null };
/** 저장 함수들. 끝나면 ["gl"] 아래를 모두 다시 읽는다. 거절되면 RpcError (hint: accounting_closed …) */
export const useManualSave = () => useGlSave<{ p: ManualSave }, ManualVoucher>("gl_manual_save");
export const useManualDecide = () => useGlSave<{ p: { id: string; rev: number; act: "approve" | "reject" | "reopen"; reason?: string | null } }, ManualVoucher>("gl_manual_decide");
export const useManualDelete = () => useGlSave<{ p: { id: string; rev: number } }>("gl_manual_delete");
export const useOpeningSave = () => useGlSave<{ p: { company_id: string; rev: number; as_of: string; lines: OpeningLine[] } }, Opening>("gl_opening_save");
export const useAccountSave = () => useGlSave<{ p: { code: string; name: string; grp: string | null; is_active: boolean } }>("gl_account_save");

// ───────── 0166 ─────────
/** gl_manual_bulk: 체크한 전표 여러 장을 한 번에 (베끼기·옮기기·올리기·승인·지우기). 못 한 것은 skipped 에 까닭과 함께 온다 */
export const useManualBulk = () => useGlSave<{ p: { ids: string[]; act: BulkAct; d?: string } }, BulkResult>("gl_manual_bulk");
/** gl_voucher: 아래 분개 칸에 보일 전표 한 장. id = 장부 줄의 전표 id, manual = 아직 승인 안 된 손 전표의 id */
export const useVoucher = (p: { id?: string | null; key?: string | null; manual?: string | null } | null, enabled = true) =>
  useQuery({ ...get<VoucherOne>("gl_voucher", { p: p ?? {} }, enabled && !!(p?.id || p?.key || p?.manual)), placeholderData: undefined, retry: false });

export type PartnerQuery = { q?: string; kind?: PartnerKind; range?: [number | null, number | null]; active?: boolean; limit?: number; offset?: number };
/** gl_partner_list: 거래처 코드 (코드도움·거래처 코드 화면). missing > 0 이면 「코드 만들기」(usePartnerSync)를 권한다 */
export const usePartners = (p: PartnerQuery = {}, enabled = true) => useQuery(get<PartnerList>("gl_partner_list", { p }, enabled));
export const fetchPartners = (p: PartnerQuery) => callRpc<PartnerList>("gl_partner_list", { p });
export const usePartnerSync = () => useGlSave<Record<string, never>, PartnerSync>("gl_partner_sync");
export const usePartnerSave = () => useGlSave<{ p: PartnerSave }, Partner | { removed: true }>("gl_partner_save");
/** gl_partner_card: 가이드 칸의 거래처 정보와 자동분개 추천. 이름이나 코드가 있을 때만 읽는다 */
export const usePartnerCard = (p: { code?: number | null; name?: string | null; company?: string; branch?: string }, enabled = true) =>
  useQuery({ ...get<PartnerCard>("gl_partner_card", { p }, enabled && !!(p.code || p.name?.trim())), retry: false });

/** gl_partner_opening_get / _save: 거래처별 초기이월 (사업자 기초 잔액을 거래처로 나눈 것) */
export const usePartnerOpenings = (company: string, enabled = true) => useQuery(get<PartnerOpenings>("gl_partner_opening_get", { p_company: company }, enabled && !!company && company !== "none"));
export const usePartnerOpeningSave = () => useGlSave<{ p: { company_id: string; rev: number; rows: PartnerOpeningRow[] } }, PartnerOpenings>("gl_partner_opening_save");

export type TradeQuery = BookArgs & { side?: "sale" | "buy" | "all"; type?: string; q?: string; limit?: number; offset?: number };
/** gl_trades: 부가세 칸이 있는 전표 (매입매출장·부가세 신고서) */
export const useTrades = (p: TradeQuery, enabled = true) => useQuery(get<Trades>("gl_trades", { p }, enabled));

/** 자금: 통장 권한으로 읽는다. 전표와는 따로 ["fund"] 열쇠라 계획을 고치면 이쪽만 다시 읽는다 */
export const FUND_KEY = ["fund"] as const;
const fund = <T,>(name: string, args: Record<string, unknown>, enabled: boolean) => ({ queryKey: [...FUND_KEY, name, args], enabled, staleTime: 60_000, queryFn: () => callRpc<T>(name, args), placeholderData: (o: T | undefined) => o });
export const useFundDaily = (on: string, enabled = true) => useQuery(fund<FundDaily>("fund_daily", { p_on: on }, enabled && !!on));
export const useFundOutlook = (from: string, to: string, enabled = true) => useQuery(fund<FundOutlook>("fund_outlook", { p_from: from, p_to: to }, enabled && !!from && !!to));
export const useFundPlans = (p: { from?: string; to?: string; done?: boolean } = {}, enabled = true) => useQuery(fund<FundPlans>("fund_plan_list", { p }, enabled));
function useFundSave<A extends Record<string, unknown>, R>(name: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (args: A) => callRpc<R>(name, args), onSettled: () => void qc.invalidateQueries({ queryKey: FUND_KEY }) });
}
export const useFundPlanSave = () => useFundSave<{ p: FundPlanSave }, FundPlan>("fund_plan_save");
export const useFundPlanDelete = () => useFundSave<{ p: { id: string; rev: number } }, { deleted: boolean }>("fund_plan_delete");
