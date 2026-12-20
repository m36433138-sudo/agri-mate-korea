import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CloseSettings } from "@/lib/monthClose";

export type CloseState = CloseSettings & { closed_at: string | null; closed_by: string | null };

export const CLOSE_STATE_KEY = ["accounting-close"] as const;

/** 장부 시작일·마감일 (직원 누구나 읽음). 수리 수정 창 같은 곳에서 「마감한 기간」 안내에 씀 */
export function useCloseState(enabled = true) {
  return useQuery({
    queryKey: CLOSE_STATE_KEY,
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<CloseState | null> => {
      const { data, error } = await supabase
        .from("ledger_settings")
        .select("switch_date, closed_through, closed_at, closed_by")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ?? null;
    },
  });
}
