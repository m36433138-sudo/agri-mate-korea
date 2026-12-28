import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDiagramImageUrl, useHotspots, type Diagram } from "@/hooks/useDiagrams";
import { supabase } from "@/integrations/supabase/client";
import { figLabel } from "@/lib/diagramBook";
import { figIn, isEngineSheet, sheetModelsOf, type Machine } from "@/lib/machine3d";

type Sheets = { /** 그림 번호 → 도면 쪽들. 부품이 많은 그림은 같은 그림이 두 쪽에 나뉘어 있다 */ figs: Map<string, Diagram[]>; /** 책 번호 없이 따로 올라 있는 도면 (YR8D의 옛 엔진 책): 그림 번호가 본체 책과 겹쳐서 따로 둔다 */ loose: Diagram[] };
/** 그 기종 부품책의 도면들. 콤바인은 한 기종명에 본체·엔진·커터 책이 같이 올라 있어 그림 번호가 겹치고, VP60은 제목의 번호가 틀린 것이 있으므로, 기계(machine)가 쓰는 책만 부위표의 번호로 모은다 */
export function useModelSheets(model: string, machine?: Machine) {
  const own = machine && ("part" in machine.book || "parts" in machine.book || ("edition" in machine.book && (machine.book.sheets || machine.book.add))) ? machine : null;
  return useQuery({
    queryKey: ["diagrams", "model3d", model, own?.id ?? null],
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<Sheets> => {
      const { data, error } = await supabase.from("diagrams").select("id,title,model_name,image_path,kind,manufacturer,catalog_edition" as never)
        .eq("kind", "diagram").in("model_name", own ? sheetModelsOf(own) : [model]).order("sort_order").order("id").limit(1000);
      if (error) throw error;
      const rows = ((data ?? []) as unknown as Diagram[]), numbered = rows.some((d) => d.catalog_edition);
      const figs = new Map<string, Diagram[]>(), loose: Diagram[] = [];
      for (const d of rows) {
        if (own ? isEngineSheet(own, d) : numbered && !d.catalog_edition) { loose.push(d); continue; }
        const no = own ? figIn(own, d) : figLabel(d.title, d.model_name).no;
        if (no) figs.set(no, [...(figs.get(no) ?? []), d]);
      }
      return { figs, loose };
    },
  });
}

/**
 * 도면 한 장의 그림과 번호. 부품이 많아 두 쪽으로 나뉜 것은 그림이 똑같고 표만 다르므로,
 * 뒤쪽의 그림 번호만 첫 쪽 그림에 같이 놓는다 (표 줄은 자리가 달라 이름만 쓴다).
 */
export function useSheetSpots(sheets: Diagram[]) {
  const sheet = sheets[0] ?? null;
  const { data: url, isError } = useDiagramImageUrl(sheet?.image_path ?? null);
  const { hotspots: first } = useHotspots(sheet?.id ?? null);
  const { hotspots: more } = useHotspots(sheets[1]?.id ?? null);
  const hotspots = useMemo(() => (more.length ? [...first, ...more.filter((h) => h.callout_no && !h.target_diagram_id)] : first), [first, more]);
  const names = useMemo(() => new Map([...first, ...more].filter((h) => !h.callout_no && !h.target_diagram_id).map((h) => [h.part_code, h.part_name])), [first, more]);
  return { sheet, url, isError, hotspots, names };
}
