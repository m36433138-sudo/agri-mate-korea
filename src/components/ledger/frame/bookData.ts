import { useQuery } from "@tanstack/react-query";
import { GL_KEY, useGlSave } from "@/components/books/booksData";
import { callRpc } from "@/lib/callRpc";
import type { Balances, Book, ManualList, ManualStatus, ManualVoucher, Opening, OpeningLine, BookLine } from "@/lib/ledgerBooks";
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

export type ManualSave = { id?: string; rev?: number; d: string; company_id: string; branch: string | null; memo: string | null; lines: BookLine[]; submit: boolean; approve?: boolean };
/** 저장 함수들. 끝나면 ["gl"] 아래를 모두 다시 읽는다. 거절되면 RpcError (hint: accounting_closed …) */
export const useManualSave = () => useGlSave<{ p: ManualSave }, ManualVoucher>("gl_manual_save");
export const useManualDecide = () => useGlSave<{ p: { id: string; rev: number; act: "approve" | "reject" | "reopen"; reason?: string | null } }, ManualVoucher>("gl_manual_decide");
export const useManualDelete = () => useGlSave<{ p: { id: string; rev: number } }>("gl_manual_delete");
export const useOpeningSave = () => useGlSave<{ p: { company_id: string; rev: number; as_of: string; lines: OpeningLine[] } }, Opening>("gl_opening_save");
export const useAccountSave = () => useGlSave<{ p: { code: string; name: string; grp: string | null; is_active: boolean } }>("gl_account_save");
