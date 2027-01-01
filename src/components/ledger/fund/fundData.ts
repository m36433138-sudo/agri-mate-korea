import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callRpc } from "@/lib/callRpc";
import type { FundDaily, FundOutlook, FundPlan, FundPlans, FundPlanSave } from "@/lib/funds";

/**
 * 자금 화면이 읽는 것 (0166). 통장·자금 권한(view_bank)이 없으면 서버가 거절하고, 화면은 그 글을 그대로 보인다.
 * 열쇠는 ["fund", …]: 계획을 적거나 지우면 이 아래를 모두 다시 읽는다. 통장 화면에서 거래를 정리한 것은 1분 뒤나 「다시 읽기」로 따라온다.
 */
export const FUND_KEY = ["fund"] as const;
const keep = <T,>(o: T | undefined) => o;
export const useFundDaily = (on: string, enabled = true) => useQuery({ queryKey: [...FUND_KEY, "daily", on], enabled, staleTime: 60_000, placeholderData: keep<FundDaily>, queryFn: () => callRpc<FundDaily>("fund_daily", { p_on: on }) });
export const useFundOutlook = (from: string, to: string, enabled = true) => useQuery({ queryKey: [...FUND_KEY, "outlook", from, to], enabled, staleTime: 60_000, placeholderData: keep<FundOutlook>, queryFn: () => callRpc<FundOutlook>("fund_outlook", { p_from: from, p_to: to }) });
export const useFundPlans = (p: { from?: string; to?: string; done?: boolean } = {}, enabled = true) => useQuery({ queryKey: [...FUND_KEY, "plans", p], enabled, staleTime: 60_000, placeholderData: keep<FundPlans>, queryFn: () => callRpc<FundPlans>("fund_plan_list", { p }) });
function useFundSave<A, R>(name: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (p: A) => callRpc<R>(name, { p }), onSettled: () => void qc.invalidateQueries({ queryKey: FUND_KEY }) });
}
export const usePlanSave = () => useFundSave<FundPlanSave, FundPlan>("fund_plan_save");
export const usePlanDelete = () => useFundSave<{ id: string; rev: number }, unknown>("fund_plan_delete");
