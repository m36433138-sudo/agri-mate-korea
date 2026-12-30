import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { GL_KEY, useAccounts } from "@/components/books/booksData";
import { callRpc } from "@/lib/callRpc";
import { buildChart, type Chart, type CustomAccount } from "@/lib/chart";

export type AccountList = { can_write: boolean; rows: CustomAccount[] };
/**
 * 계정과목표 한 벌: 표준 계정 + 전산 계정(관리자가 바꾼 번호) + 우리가 더한 계정.
 * 더한 계정을 읽지 못해도(권한·통신) 표준 계정으로 화면은 열리고 customError 로 알린다.
 */
export function useChart(): { chart: Chart | undefined; custom: CustomAccount[]; canWrite: boolean; isLoading: boolean; error: Error | null; customError: Error | null; refetch: () => void } {
  const map = useAccounts();
  const list = useQuery({ queryKey: [...GL_KEY, "gl_account_list"], staleTime: 5 * 60_000, retry: false, queryFn: () => callRpc<AccountList>("gl_account_list") });
  const chart = useMemo(() => (map.data && !list.isLoading ? buildChart(map.data, list.data?.rows ?? []) : undefined), [map.data, list.data, list.isLoading]);
  return {
    chart, custom: list.data?.rows ?? [], canWrite: !!list.data?.can_write, isLoading: map.isLoading || list.isLoading,
    error: (map.error as Error | null) ?? null, customError: (list.error as Error | null) ?? null, refetch: () => { void map.refetch(); void list.refetch(); },
  };
}
