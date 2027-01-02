import { useState, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { SheetRow, parseRows } from "@/types/operations";
import { Branch, fetchBranchRows } from "@/lib/operationRows";

/** 작업현황판의 작업. 전산(operation_rows)만 읽는다 — 구글 시트는 쓰지 않는다. */
export function useOperationRows() {
  const queryClient = useQueryClient();
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // 다른 직원이 바꾸면 바로 반영
  useEffect(() => {
    const ch = supabase
      .channel("operation_rows_live")
      .on("postgres_changes", { event: "*", schema: "public", table: "operation_rows" }, () => {
        queryClient.invalidateQueries({ queryKey: ["sheets", "장흥"] });
        queryClient.invalidateQueries({ queryKey: ["sheets", "강진"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [queryClient]);

  const read = (branch: Branch) => async () => {
    const rows = await fetchBranchRows(branch);
    setLastUpdated(new Date());
    return rows;
  };
  const jh = useQuery({ queryKey: ["sheets", "장흥"], queryFn: read("장흥"), staleTime: 2 * 60 * 1000 });
  const gj = useQuery({ queryKey: ["sheets", "강진"], queryFn: read("강진"), staleTime: 2 * 60 * 1000 });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["sheets"] });
  }, [queryClient]);

  return {
    allData: [...(jh.data ?? []), ...(gj.data ?? [])] as SheetRow[],
    isLoading: jh.isLoading || gj.isLoading,
    error: jh.error || gj.error,
    lastUpdated,
    refresh,
  };
}

/** 전산을 쓰기 전에 시트 「완료된 항목」으로 옮겨 둔 옛 작업. 실적 현황에서만 읽는다 (더 늘지 않는다). */
export function useOldCompletedRows() {
  return useQuery({
    queryKey: ["old-completed-rows"],
    queryFn: async (): Promise<SheetRow[]> => {
      const { data, error } = await supabase.functions.invoke("google-sheets", { body: { tab: "완료된 항목" } });
      if (error || data?.error) throw new Error(data?.error || error?.message || "옛 완료 기록을 읽지 못했어요");
      return parseRows(data?.values || [], "장흥").map((r) => ({ ...r, _branch: r.위치?.includes("강진") ? "강진" : "장흥" }));
    },
    staleTime: 30 * 60 * 1000,
    retry: false,
  });
}
