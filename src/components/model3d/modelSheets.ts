import { useQuery } from "@tanstack/react-query";
import type { Diagram } from "@/hooks/useDiagrams";
import { supabase } from "@/integrations/supabase/client";
import { figLabel } from "@/lib/diagramBook";

/** 도면 이름 (책에서 영어를 빼고 옮긴 제목이라 빈 괄호나 짝 없는 괄호가 남아 있다: 「식부암조합 좌 (」 → 「식부암조합 좌」) */
export const sheetName = (d: { title: string; model_name?: string | null }) => figLabel(d.title, d.model_name).name.replace(/\s*\(\s*\)?(?=\s|$)/g, "").trim();

/** 그 기종 부품책의 도면들 (그림 번호 → 도면 쪽들). 부품이 많은 그림은 같은 그림이 두 쪽에 나뉘어 있다 */
export function useModelSheets(model: string) {
  return useQuery({
    queryKey: ["diagrams", "model3d", model],
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("diagrams").select("id,title,model_name,image_path,kind,manufacturer,catalog_edition" as never)
        .eq("kind", "diagram").eq("model_name", model).like("title", "Fig%").order("sort_order").order("id").limit(1000);
      if (error) throw error;
      const by = new Map<string, Diagram[]>();
      for (const d of (data ?? []) as unknown as Diagram[]) {
        const no = figLabel(d.title, d.model_name).no;
        if (no) by.set(no, [...(by.get(no) ?? []), d]);
      }
      return by;
    },
  });
}
