import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AiLeft = { used: number; limit: number | null; left: number | null };

/** 내가 오늘 이 AI 기능을 몇 번 더 쓸 수 있는지 (따로 건 한도가 없거나 못 읽으면 null) */
export function useAiLeft(feature: string, enabled = true) {
  return useQuery({
    queryKey: ["ai-left", feature],
    enabled,
    staleTime: 0,
    queryFn: async (): Promise<AiLeft | null> => {
      const { data, error } = await (supabase as unknown as { rpc: (f: string, a: object) => Promise<{ data: AiLeft | null; error: unknown }> }).rpc("ai_feature_today", { p_feature: feature });
      return error || data?.limit == null ? null : data;
    },
  });
}
