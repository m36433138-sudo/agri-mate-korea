import { useQuery } from "@tanstack/react-query";
import type { Diagram } from "@/hooks/useDiagrams";
import { supabase } from "@/integrations/supabase/client";
import { AXLE_MODEL } from "@/lib/axle3d";
import { figLabel } from "@/lib/diagramBook";

/** 앞차축이 나오는 부품책 도면들 (그림 번호 → 도면) */
export function useAxleSheets() {
  return useQuery({
    queryKey: ["diagrams", "axle3d"],
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("diagrams").select("id,title,model_name,image_path,kind,manufacturer,catalog_edition" as never)
        .eq("kind", "diagram").eq("model_name", AXLE_MODEL).like("title", "Fig%").limit(1000);
      if (error) throw error;
      const by = new Map<string, Diagram>();
      for (const d of (data ?? []) as unknown as Diagram[]) {
        const no = figLabel(d.title, d.model_name).no;
        if (no && !by.has(no)) by.set(no, d);
      }
      return by;
    },
  });
}
