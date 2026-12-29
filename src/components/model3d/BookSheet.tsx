import { useState } from "react";
import { Check, ExternalLink, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetTapView } from "@/components/diagrams/SheetTapView";
import type { Diagram, DiagramHotspot } from "@/hooks/useDiagrams";
import { sheetName } from "@/lib/diagramBook";
import { cart, useCart } from "@/lib/partOrderCart";
import { spotNo } from "@/lib/sheetTap";
import { cn } from "@/lib/utils";
import { useSheetSpots } from "./modelSheets";

/** 3D 옆(아래)의 부품책 도면 한 장: 고른 부품의 번호를 가운데에 보이고, 번호를 누르면 알려 준다 */
export function BookSheet({ label, name, sheets, loading, missing, code, no, own, onSpot, onOpen }: {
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
  /** 여러 자리가 나눠 쓰는 도면에서 이 자리의 것: 번호에 테를 두르고, 도면 아래에 이름으로 늘어놓는다 */
  own?: { name: string; codes: string[] } | null;
  onSpot: (h: DiagramHotspot, name: string | null) => void;
  onOpen: (diagramId: string, code?: string) => void;
}) {
  const { sheet, url, isError, hotspots, names } = useSheetSpots(sheets);
  const mine = (h: DiagramHotspot) => !!code && h.part_code === code && !h.target_diagram_id && (!no || !h.callout_no || h.callout_no === no);
  const at = hotspots.find((h) => h.callout_no && mine(h)) ?? null;
  const nameOf = (h: DiagramHotspot) => h.part_name || names.get(h.part_code) || null;
  // 부품번호는 기종마다 달라도 그림 번호와 이름이 같으면 한 번만
  const list = own ? [...new Map(own.codes.flatMap((c) => { const all = hotspots.filter((h) => h.part_code === c && !h.target_diagram_id), at = all.filter((h) => h.callout_no); return (at.length ? at : all.slice(0, 1)).map((h) => [`${spotNo(h) ?? h.part_code} ${nameOf(h)}`, h] as const); }).reverse()).values()].reverse() : [];

  // 「눌러서 담기」: 번호를 누를 때마다 고른 부품에 넣고 빼며, 여러 개를 한 번에 고른다
  const items = useCart(), [picking, setPicking] = useState(false), chosen = (h: DiagramHotspot) => !h.target_diagram_id && items.some((x) => x.partCode === h.part_code);
  const press = (h: DiagramHotspot) => {
    if (h.target_diagram_id) return onOpen(h.target_diagram_id);
    if (!picking || !h.part_code) return onSpot(h, nameOf(h));
    if (chosen(h)) cart.remove(h.part_code); else cart.add({ partCode: h.part_code, partName: nameOf(h) ?? "", qty: 1, model: sheet?.model_name?.split(" / ")[0] });
  };

  return (
    <section aria-label={`도면 ${label}`} className="space-y-2">
      <header className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">도면 {label} <span className="font-normal text-muted-foreground">{name || (sheet ? sheetName(sheet) : "")}</span></h2>
        {sheet && <Button type="button" variant={picking ? "default" : "outline"} size="sm" className="h-9 shrink-0 gap-1.5" aria-pressed={picking} onClick={() => setPicking((v) => !v)}>{picking ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />} 눌러서 담기</Button>}
        {sheet && <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={() => onOpen(at?.diagram_id ?? sheet.id, code ?? undefined)}><ExternalLink className="h-3.5 w-3.5" /> <span className="hidden sm:inline">도면 화면으로</span><span className="sm:hidden">크게</span></Button>}
      </header>
      {picking && <p className="rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary">필요한 번호를 차례로 누르세요. 다시 누르면 빠져요. 다 고르면 아래 「한번에 보기 · 인쇄」를 누르세요.</p>}
      {sheet ? (
        <SheetTapView src={url} failed={isError} title={sheet.title} photo={false} hotspots={hotspots} at={at}
          tone={(h) => (chosen(h) ? { on: "checked" } : mine(h) ? { on: "selected" } : own?.codes.includes(h.part_code) ? { ring: "z-10 bg-amber-400/30 ring-2 ring-amber-500" } : {})}
          linkTitle={(h) => h.part_name || "연결된"} nameOf={nameOf} noOf={spotNo}
          onPick={press} />
      ) : (
        <p className="flex h-32 items-center justify-center gap-2 rounded-xl border bg-card text-sm text-muted-foreground">
          {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> 도면을 찾고 있어요</> : missing}
        </p>
      )}
      {own && list.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">이 도면에서 {own.name}의 부품 {list.length}가지</h3>
          <ul className="flex flex-wrap gap-1.5">
            {list.map((h) => (
              <li key={h.id} className="max-w-full">
                <button type="button" onClick={() => press(h)} className={cn("flex h-9 max-w-full items-center gap-1.5 rounded-lg border px-2.5 text-xs hover:bg-muted", mine(h) && "border-primary bg-primary/10 font-semibold", chosen(h) && "border-emerald-500 bg-emerald-500/15 font-semibold")}>
                  <b className="shrink-0 tabular-nums">{spotNo(h) ?? "·"}</b> <span className="truncate">{nameOf(h) ?? h.part_code}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
