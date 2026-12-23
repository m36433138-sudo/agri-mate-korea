import { useEffect, useMemo, useRef } from "react";
import { Camera, LayoutGrid, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AreaCrop, AreaFrame } from "@/components/diagrams/AreaFrame";
import { DiagramBookNav, useDiagramBook } from "@/components/diagrams/DiagramBookNav";
import { ZoomPane, type Focus } from "@/components/diagrams/ZoomPane";
import { useMatchedCodes } from "@/components/diagrams/photoMarkData";
import type { Diagram, DiagramHotspot } from "@/hooks/useDiagrams";
import { areaOfPart, drawnBox, type PartArea } from "@/lib/partArea";
import { boxAround, hitPart, middleOf, partOfSpot, sheetParts, spotsOfPart, zoomFor, type Box, type SheetPart } from "@/lib/photoMatch";
import { cn } from "@/lib/utils";

/** 두 그림을 견줄 때 칸 왼쪽 위에 붙는 이름표 */
export const PaneLabel = ({ children, small }: { children: React.ReactNode; small?: boolean }) => (
  <span className={cn("pointer-events-none absolute z-30 rounded-full bg-black/75 font-bold text-white shadow", small ? "bottom-1 left-1 px-1.5 py-0.5 text-[10px]" : "left-2 top-2 px-2.5 py-1 text-xs")}>{children}</span>
);

/** 도면 한 장: 번호나 부품 그림, 아래 목록을 눌러 부품 하나를 고른다. 견줄 때는 그 부품 그림만 크게 */
export function SheetPane({ all, sheet, url, failed, spots, loading, areas, finding, chosen, area, about, found, compare, onChoose, onBox, onGo, onOther }: {
  all: Diagram[];
  sheet: Diagram;
  url: string | null | undefined;
  failed: boolean;
  spots: DiagramHotspot[];
  loading: boolean;
  /** 번호마다 부품 그림의 자리 / 아직 찾는 중 */
  areas: Map<string, PartArea>;
  finding: boolean;
  chosen: { code: string; no: string | null; spot?: string | null } | null;
  /** 고른 부품의 네모 (손으로 고쳤으면 고친 것) */
  area: Box | null;
  /** 네모에 대해 알려 줄 말 */
  about: string | null;
  /** 찾기로 들어왔을 때 찾던 부품번호 (고른 것은 아니다) */
  found: string | null;
  /** 사진과 나란히 견주는 중: 그림만 크게, 누르면 네모가 옮겨진다 */
  compare: boolean;
  onChoose: (p: SheetPart, spot: string | null) => void;
  onBox: (b: Box) => void;
  onGo: (d: Diagram) => void;
  onOther: () => void;
}) {
  const book = useDiagramBook(all, sheet);
  const parts = useMemo(() => sheetParts(spots), [spots]);
  const done = useMatchedCodes(useMemo(() => parts.map((p) => p.code), [parts]));
  const own = useMemo(() => spots.filter((h) => !h.target_diagram_id && h.part_code.trim()), [spots]);
  const drawn = useMemo(() => new Map(parts.map((r) => [r.key, areaOfPart(spots, areas, r)])), [parts, spots, areas]);
  const lit = chosen ?? (found ? { code: found, no: null } : null);
  const litKey = lit ? `${sheet.id}|${lit.no ?? ""}|${lit.code}|${chosen?.spot ?? ""}` : "";
  const litSpots = useMemo(() => {
    if (!lit) return [];
    const list = spotsOfPart(own, lit);
    // 같은 번호가 여러 곳이면 누른 것만 (부품표 줄은 늘 같이)
    return chosen?.spot && list.some((h) => h.id === chosen.spot) ? list.filter((h) => h.id === chosen.spot || h.fitment) : list;
  }, [own, litKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const litArea = chosen ? area : found ? areaOfPart(spots, areas, { code: found, no: null })?.area ?? null : null;
  const whole = useMemo(() => drawnBox(spots, areas), [spots, areas]);
  const focus = useMemo((): Focus | null => {
    if (!litKey) return whole && { key: "whole", area: whole, fill: 0.94 };
    if (compare && litArea) return { key: `area|${litKey}`, area: litArea };
    const numbers = litSpots.filter((h) => !h.fitment);
    const points = (numbers.length ? numbers : litSpots).map((h) => middleOf({ x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h) }));
    if (litArea) points.push({ x: litArea.x, y: litArea.y }, { x: litArea.x + litArea.w, y: litArea.y + litArea.h });
    const z = zoomFor(points, compare ? 4 : 2.4);
    return z ? { key: `${compare}|${litKey}|${!!litArea}`, ...z } : null;
  }, [litSpots, litKey, litArea, compare, whole]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { list.current?.querySelector("[data-lit]")?.scrollIntoView({ block: "center" }); }, [litKey, parts.length, compare]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cn("flex items-stretch gap-1.5 px-2 py-2", compare && "hidden")}>
        <div className="min-w-0 flex-1">
          {book.rows.length > 1
            ? <DiagramBookNav rows={book.rows} index={book.index} onGo={onGo} />
            : <p className="flex h-11 items-center truncate px-1 text-sm font-semibold">{sheet.title}</p>}
        </div>
        <Button type="button" variant="outline" className="h-11 shrink-0 gap-1 px-2.5" onClick={onOther}><LayoutGrid className="h-4 w-4" /> 다른 도면</Button>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ZoomPane key={sheet.id} src={url} failed={failed} alt={sheet.title} focus={focus} aim={compare} className={cn("min-h-0 flex-1 bg-[hsl(var(--diagram-paper))]", !compare && "border-y")}
          onTap={(p, shown) => {
            if (compare) { onBox(area ? boxAround(p, area.w, area.h) : boxAround(p, 11000 / shown.w, 11000 / shown.h)); return; }
            const h = hitPart(own, areas, p, shown), r = h && partOfSpot(parts, h);
            if (r) onChoose(r, h.fitment || !h.callout_no ? null : h.id);
          }}>
          {!compare && own.filter((h) => !h.fitment).map((h) => (
            <span key={h.id} className="pointer-events-none absolute rounded-full border border-primary/50" style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%` }} />
          ))}
          {litSpots.map((h) => (
            <span key={`on-${h.id}`} className={cn("pointer-events-none absolute z-30 ring-4", h.fitment ? "rounded-sm" : "rounded-full", chosen ? "bg-primary/25 ring-primary/80" : "bg-amber-400/30 ring-amber-400/70")}
              style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%` }} />
          ))}
          {litArea && <AreaFrame box={litArea} onChange={compare ? onBox : undefined} dim={!!chosen} tone={chosen ? undefined : "border-amber-400"} what="도면" />}
        </ZoomPane>
        {compare && <PaneLabel>도면{chosen?.no && ` · ${chosen.no}번`}</PaneLabel>}
        {(about || (finding && !!url)) && (
          <p className="pointer-events-none absolute bottom-2 left-2 z-30 flex max-w-[calc(100%-4rem)] items-center gap-1.5 rounded-lg bg-black/75 px-2.5 py-1.5 text-xs font-medium text-white">
            {finding ? <><Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> 번호마다 부품 그림을 찾는 중…</> : about}
          </p>
        )}
      </div>
      <ul ref={list} className={cn("h-[38%] shrink-0 divide-y divide-border/60 overflow-y-auto overscroll-contain", compare && "hidden")} aria-label="이 도면의 부품">
        {parts.map((r) => {
          const on = chosen?.code === r.code && chosen.no === r.no;
          const hint = !chosen && found === r.code;
          const has = done?.has(r.code.trim().toUpperCase());
          const a = drawn.get(r.key);
          return (
            <li key={r.key}>
              <button type="button" aria-pressed={on} data-lit={on || hint || undefined} onClick={() => onChoose(r, null)}
                className={cn("flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-muted/60", on ? "bg-primary/15" : hint && "bg-amber-400/20")}>
                <span className="w-8 shrink-0 text-center text-sm font-bold tabular-nums">{r.no ?? "·"}</span>
                {areas.size > 0 && (a
                  ? <AreaCrop url={url} area={a.area} tile={{ w: 56, h: 42 }} most={40} className="w-14 shrink-0 rounded border bg-[hsl(var(--diagram-paper))]" />
                  : <span className="aspect-[4/3] w-14 shrink-0 rounded border border-dashed" />)}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{r.name ?? r.code}</span>
                  {r.name && <span className="block truncate font-mono text-xs text-muted-foreground">{r.code}</span>}
                </span>
                {has && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><Camera className="h-3 w-3" /> 사진 있음</span>}
              </button>
            </li>
          );
        })}
        {!parts.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{loading ? "부품을 불러오는 중…" : "이 도면에는 부품번호가 없어요. 「다른 도면」에서 골라 주세요."}</li>}
      </ul>
    </div>
  );
}
