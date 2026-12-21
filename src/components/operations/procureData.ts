import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchDiagramInventory } from "@/lib/diagramInventory";
import { jdVariants } from "@/lib/partSearch";

/** 조달 메모에 나온 부품번호들의 두 창고 재고 (번호 그대로·JD-·대체 번호·꼬리 붙은 번호) */
export function useProcureStock(codes: string[], enabled = true) {
  const list = [...new Set(codes)].sort();
  return useQuery({
    queryKey: ["procure-stock", list.join("|")],
    enabled: enabled && list.length > 0,
    queryFn: ({ signal }) => fetchDiagramInventory(list, signal),
    staleTime: 60_000,
  });
}

/** 부품번호가 나오는 도면 (부품 상자 기준, 연결 상자 제외) */
export function useProcureDiagramHits(codes: string[], enabled = true) {
  const list = [...new Set(codes)].sort();
  return useQuery({
    queryKey: ["procure-diagram-hits", list.join("|")],
    enabled: enabled && list.length > 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("diagram_hotspots")
        .select("diagram_id, part_code, part_name")
        .in("part_code", list.flatMap(jdVariants))
        .is("target_diagram_id", null)
        .limit(3000)
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as { diagram_id: string; part_code: string; part_name: string | null }[];
    },
    staleTime: 120_000,
  });
}

/**
 * 이름(「체인」)으로 이 기종 도면의 부품 찾기: 서버 검색으로 그 이름이 나오는 도면을 받고,
 * 기종이 맞는 도면(allowed)만 남겨 그 도면들의 부품 상자를 읽는다.
 */
export function useProcureNameHits(word: string, allowed: Set<string>, enabled = true) {
  const w = word.trim().replace(/[%_,()*\\]/g, "");
  return useQuery({
    queryKey: ["procure-name-hits", w, allowed.size, [...allowed].slice(0, 3).join(",")],
    enabled: enabled && w.length >= 2 && allowed.size > 0,
    queryFn: async ({ signal }) => {
      const { data: found, error } = await supabase.rpc("search_diagram_parts", { query: w, result_limit: 1000 }).abortSignal(signal);
      if (error) throw error;
      const ids = ((found ?? []) as { diagram_id: string }[]).map((r) => r.diagram_id).filter((id) => allowed.has(id)).slice(0, 80);
      if (!ids.length) return [];
      const { data, error: e2 } = await supabase
        .from("diagram_hotspots")
        .select("diagram_id, part_code, part_name")
        .in("diagram_id", ids)
        .ilike("part_name", `%${w}%`)
        .is("target_diagram_id", null)
        .limit(1000)
        .abortSignal(signal);
      if (e2) throw e2;
      return (data ?? []) as { diagram_id: string; part_code: string; part_name: string | null }[];
    },
    staleTime: 120_000,
  });
}
