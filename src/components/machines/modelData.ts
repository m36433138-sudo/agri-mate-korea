import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useQuoteProducts } from "@/components/quotes/ProductDetail";
import { groupOf } from "@/lib/productCatalog";
import { planterAttachment } from "@/lib/attachments";
import { MACHINE_PRODUCT_GROUPS, modelOptionsFromDiagrams, type DiagramModelRow, type ModelOption } from "@/lib/machineModels";

/** 부품 도면 기종 (카드에 「도면 N장」, 템플릿 모델 목록). 못 읽어도 고르기는 된다 */
export function useDiagramModelOptions(enabled = true) {
  const { data = [] } = useQuery<ModelOption[]>({
    queryKey: ["diagram-models"],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const db = supabase as unknown as { rpc: (fn: string) => PromiseLike<{ data: DiagramModelRow[] | null; error: unknown }> };
      const { data, error } = await db.rpc("diagram_models");
      if (error) return [];
      return modelOptionsFromDiagrams(data ?? []);
    },
  });
  return data;
}

/** 카탈로그 중 기계로 등록하는 것 (작업기·옵션, PS·TS 살포기는 빼고) */
export function useMachineProducts(enabled = true) {
  const { data = [] } = useQuoteProducts();
  return useMemo(
    () => (enabled ? data.filter((p) => (MACHINE_PRODUCT_GROUPS as readonly string[]).includes(groupOf(p)) && !planterAttachment(p.name)) : []),
    [data, enabled],
  );
}
