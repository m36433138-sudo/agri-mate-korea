import { useQuery } from "@tanstack/react-query";
import { GL_KEY, useGlSave } from "@/components/books/booksData";
import { callRpc } from "@/lib/callRpc";
import type { Partner, PartnerCard, PartnerList, PartnerOpeningRow, PartnerOpenings, PartnerSave, PartnerSync } from "@/lib/ledgerBooks";

/** 0166 의 거래처 코드·거래처별 초기이월 함수 읽기와 저장. 열쇠가 ["gl", …] 이라 저장 뒤에 함께 다시 읽는다 */
const get = <T,>(name: string, args: Record<string, unknown>, enabled: boolean) => ({ queryKey: [...GL_KEY, name, args], enabled, staleTime: 60_000, queryFn: () => callRpc<T>(name, args), placeholderData: (o: T | undefined) => o });
export type PartnerQuery = { q?: string; range?: [number, number]; active?: boolean; limit?: number; offset?: number };
export const usePartnerList = (p: PartnerQuery, enabled = true) => useQuery(get<PartnerList>("gl_partner_list", { p }, enabled));
export const usePartnerCard = (code: number | null, company: string) => useQuery({ ...get<PartnerCard>("gl_partner_card", { p: { code, ...(company ? { company } : {}) } }, code !== null), retry: false });
export const usePartnerSync = () => useGlSave<Record<string, never>, PartnerSync>("gl_partner_sync");
export const usePartnerSave = () => useGlSave<{ p: PartnerSave }, Partner>("gl_partner_save");
export const usePartnerOpenings = (company: string) => useQuery(get<PartnerOpenings>("gl_partner_opening_get", { p_company: company }, !!company && company !== "none"));
export const usePartnerOpeningSave = () => useGlSave<{ p: { company_id: string; rev: number; rows: PartnerOpeningRow[] } }, PartnerOpenings>("gl_partner_opening_save");
