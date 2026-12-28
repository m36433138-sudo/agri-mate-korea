import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { FLOW_KEY } from "@/hooks/useFlow";
import { callRpc } from "@/lib/callRpc";
import type { BetweenData, RulesBoard, SplitData } from "@/lib/companyRules";
import type { FlowRun } from "@/lib/flows";
import { todayKst } from "@/lib/kstDate";
import type { TaxCalendarData } from "@/lib/taxCalendar";
import { vatKeys, type VatDetail, type VatReady, type ZeroData } from "@/lib/vatPrep";

/** 사업자·부가세·세무 달력 자료는 모두 ["vat", …] 아래라 한 번에 다시 읽는다 */
export const VAT_KEY = ["vat"] as const;
const q = <T,>(name: string, key: unknown[], args: Record<string, unknown>, enabled = true) => ({ queryKey: [...VAT_KEY, name, ...key], enabled, staleTime: 30_000, queryFn: () => callRpc<T>(name, args) });

export const useRulesBoard = (enabled = true) => useQuery(q<RulesBoard>("company_rules_board", [], {}, enabled));
export const useCompanySplit = (from: string, to: string, enabled = true) => useQuery(q<SplitData>("company_split", [from, to], { p_from: from, p_to: to }, enabled));
export const useBetween = (from: string, to: string, enabled = true) => useQuery(q<BetweenData>("company_between", [from, to], { p_from: from, p_to: to }, enabled));
export const useTaxCalendar = (from: string, to: string) => useQuery(q<TaxCalendarData>("tax_calendar", [from, to], { p_from: from, p_to: to }));
export const useVatReady = (company: string | null, key: string) => useQuery(q<VatReady>("vat_ready", [company, key], { p_company: company, p_key: key }, !!company));
export const useVatDetail = (company: string | null, key: string, enabled = true) => useQuery(q<VatDetail>("vat_detail", [company, key], { p_company: company, p_key: key }, !!company && enabled));
export const useZeroRate = (company: string | null, from: string, to: string) => useQuery(q<ZeroData>("zero_rate_sales", [company, from, to], { p_company: company, p_from: from, p_to: to }));

/** 저장 RPC 하나: 끝나면 부가세·순서·기한·지출·통장 숫자를 다시 읽는다 */
export function useVatSave<A extends Record<string, unknown>, R = unknown>(name: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => callRpc<R>(name, args),
    onSettled: () => { for (const queryKey of [VAT_KEY, FLOW_KEY, ["due"], ["expenses"]]) void qc.invalidateQueries({ queryKey }); },
  });
}

const PICK = "vat.pick";
type Pick = { company: string | null; key: string };
const readPick = (): Partial<Pick> => { try { return JSON.parse(sessionStorage.getItem(PICK) ?? "{}"); } catch { return {}; } };
/** 보고 있는 사업자와 신고 기간. 「부가세 신고 준비」 순서에서 넘어오면 그 순서의 것으로 연다 */
export function useVatPick() {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [pick, setPick] = useState<Pick>(() => {
    const run = qc.getQueryData<FlowRun>([...FLOW_KEY, "run", params.get("back")]);
    const old = readPick(), keys = vatKeys(todayKst(), true);
    return run?.flow === "vat_prep" ? { company: run.company, key: run.subject } : { company: old.company ?? null, key: old.key && keys.includes(old.key) ? old.key : keys[0] };
  });
  const set = (p: Partial<Pick>) => setPick((o) => { const n = { ...o, ...p }; try { sessionStorage.setItem(PICK, JSON.stringify(n)); } catch { /* 저장이 막혀도 화면은 그대로 */ } return n; });
  return { ...pick, set };
}
/** 신고 기간 키 → 날짜 (SQL _vat_range 와 같다) */
export function keyRange(key: string): [string, string] {
  const y = key.slice(0, 4), n = Number(key.slice(5)), last = key[4] === "h" ? n * 6 : n * 3, first = last - (key[4] === "h" ? 5 : 2);
  const p = (v: number) => String(v).padStart(2, "0");
  return [`${y}-${p(first)}-01`, `${y}-${p(last)}-${p(new Date(Date.UTC(Number(y), last, 0)).getUTCDate())}`];
}
export const won = (n: number | null | undefined) => `${Math.round(n ?? 0).toLocaleString("ko-KR")}원`;
export const md = (d: string | null | undefined) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : "");
