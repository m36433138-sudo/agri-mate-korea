import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetTapView } from "@/components/diagrams/SheetTapView";
import type { Diagram, DiagramHotspot } from "@/hooks/useDiagrams";
import { sheetName } from "@/lib/diagramBook";
import { spotNo } from "@/lib/sheetTap";
import { useSheetSpots } from "./modelSheets";

/** 3D 옆(아래)의 부품책 도면 한 장: 고른 부품의 번호를 가운데에 보이고, 번호를 누르면 알려 준다 */
export function BookSheet({ label, name, sheets, loading, missing, code, no, onSpot, onOpen }: {
  /** 「Fig.47」 */
  label: string;
  /** 도면 이름 (없으면 제목에서) */
  name?: string;
  sheets: Diagram[];
  loading: boolean;
  /** 등록된 도면이 없을 때의 말 */
  missing: string;
  /** 고른 부품 */
  code: string | null;
  /** 같은 부품번호가 두 번 나올 때 가릴 그림 번호 */
  no?: string | null;
  onSpot: (h: DiagramHotspot, name: string | null) => void;
  onOpen: (diagramId: string, code?: string) => void;
}) {
  const { sheet, url, isError, hotspots, names } = useSheetSpots(sheets);
  const mine = (h: DiagramHotspot) => !!code && h.part_code === code && !h.target_diagram_id && (!no || !h.callout_no || h.callout_no === no);
  const at = hotspots.find((h) => h.callout_no && mine(h)) ?? null;
  const nameOf = (h: DiagramHotspot) => h.part_name || names.get(h.part_code) || null;

  return (
    <section aria-label={`도면 ${label}`} className="space-y-2">
      <header className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">도면 {label} <span className="font-normal text-muted-foreground">{name || (sheet ? sheetName(sheet) : "")}</span></h2>
        {sheet && <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={() => onOpen(at?.diagram_id ?? sheet.id, code ?? undefined)}><ExternalLink className="h-3.5 w-3.5" /> 도면 화면으로</Button>}
      </header>
      {sheet ? (
        <SheetTapView src={url} failed={isError} title={sheet.title} photo={false} hotspots={hotspots} at={at}
          tone={(h) => (mine(h) ? { on: "selected" } : {})}
          linkTitle={(h) => h.part_name || "연결된"} nameOf={nameOf} noOf={spotNo}
          onPick={(h) => { if (h.target_diagram_id) onOpen(h.target_diagram_id); else onSpot(h, nameOf(h)); }} />
      ) : (
        <p className="flex h-32 items-center justify-center gap-2 rounded-xl border bg-card text-sm text-muted-foreground">
          {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> 도면을 찾고 있어요</> : missing}
        </p>
      )}
    </section>
  );
}
