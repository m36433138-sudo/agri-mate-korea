import { useMemo } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetTapView } from "@/components/diagrams/SheetTapView";
import { useDiagramImageUrl, useHotspots, type Diagram, type DiagramHotspot } from "@/hooks/useDiagrams";
import { figLabel } from "@/lib/diagramBook";
import { AXLE_MODEL, codeOf, partOnSheet, type AxleGroup, type AxlePart, type Side } from "@/lib/axle3d";
import { spotNo } from "@/lib/sheetTap";

/** 3D 옆(아래)의 부품책 도면: 고른 부품의 번호를 가운데에 보이고, 도면에서 번호를 눌러도 3D에서 고른다 */
export function AxleSheet({ fig, sheet, loading, group, side, part, onPart, onOpen }: {
  fig: string;
  sheet: Diagram | null;
  loading: boolean;
  group: AxleGroup;
  side: Side;
  part: AxlePart | null;
  onPart: (key: string) => void;
  onOpen: (diagramId: string, code?: string) => void;
}) {
  const { data: url, isError } = useDiagramImageUrl(sheet?.image_path ?? null);
  const { hotspots } = useHotspots(sheet?.id ?? null);
  const code = part && part.group === group ? codeOf(part, side) : null;
  const names = useMemo(() => new Map(hotspots.filter((h) => !h.callout_no && !h.target_diagram_id).map((h) => [h.part_code, h.part_name])), [hotspots]);
  const mine = (h: DiagramHotspot) => !!code && h.part_code === code && !h.target_diagram_id && (!h.callout_no || h.callout_no === part!.no);
  const at = hotspots.find((h) => h.callout_no && mine(h)) ?? null;
  const name = sheet ? figLabel(sheet.title, sheet.model_name).name : "";

  return (
    <section aria-label={`도면 Fig.${fig}`} className="space-y-2">
      <header className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">도면 Fig.{fig} <span className="font-normal text-muted-foreground">{name}</span></h2>
        {sheet && <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={() => onOpen(sheet.id, code ?? undefined)}><ExternalLink className="h-3.5 w-3.5" /> 도면 화면으로</Button>}
      </header>
      {sheet ? (
        <SheetTapView src={url} failed={isError} title={sheet.title} photo={false} hotspots={hotspots} at={at}
          tone={(h) => (mine(h) ? { on: "selected" } : {})}
          linkTitle={(h) => h.part_name || "연결된"} nameOf={(h) => h.part_name || names.get(h.part_code) || null} noOf={spotNo}
          onPick={(h) => {
            if (h.target_diagram_id) { onOpen(h.target_diagram_id); return; }
            const p = partOnSheet(group, side, { part_code: h.part_code, callout_no: h.callout_no, no: spotNo(h) });
            if (p) onPart(p.key); else onOpen(sheet.id, h.part_code);
          }} />
      ) : (
        <p className="flex h-32 items-center justify-center gap-2 rounded-xl border bg-card text-sm text-muted-foreground">
          {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> 도면을 찾고 있어요</> : `등록된 도면에서 ${AXLE_MODEL} Fig.${fig}을 찾지 못했어요`}
        </p>
      )}
    </section>
  );
}
