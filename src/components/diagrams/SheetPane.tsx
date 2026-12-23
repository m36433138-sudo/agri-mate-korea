import { useEffect, useMemo, useRef } from "react";
import { Camera, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DiagramBookNav, useDiagramBook } from "@/components/diagrams/DiagramBookNav";
import { ZoomPane } from "@/components/diagrams/ZoomPane";
import { useMatchedCodes } from "@/components/diagrams/photoMarkData";
import { useDiagramImageUrl, useHotspots, type Diagram } from "@/hooks/useDiagrams";
import { hitBox, partOfSpot, sheetParts, spotsOfPart, zoomFor, type SheetPart } from "@/lib/photoMatch";
import { cn } from "@/lib/utils";

/** 도면 한 장: 그림의 번호나 아래 목록을 눌러 부품 하나를 고른다 */
export function SheetPane({ all, sheet, chosen, found, listHidden, onChoose, onGo, onOther }: {
  all: Diagram[];
  sheet: Diagram;
  chosen: Pick<SheetPart, "code" | "no"> | null;
  /** 찾기로 들어왔을 때 찾던 부품번호 (고른 것은 아니다) */
  found: string | null;
  /** 휴대폰에서 저장 칸이 떠 있는 동안 목록을 접는다 */
  listHidden: boolean;
  onChoose: (p: SheetPart) => void;
  onGo: (d: Diagram) => void;
  onOther: () => void;
}) {
  const { data: url, isError } = useDiagramImageUrl(sheet.image_path);
  const { hotspots, isLoading } = useHotspots(sheet.id);
  const book = useDiagramBook(all, sheet);
  const parts = useMemo(() => sheetParts(hotspots), [hotspots]);
  const done = useMatchedCodes(useMemo(() => parts.map((p) => p.code), [parts]));
  const own = useMemo(() => hotspots.filter((h) => !h.target_diagram_id && h.part_code.trim()), [hotspots]);
  const lit = chosen ?? (found ? { code: found, no: null } : null);
  const litKey = lit ? `${sheet.id}|${lit.no ?? ""}|${lit.code}` : "";
  const litSpots = useMemo(() => (lit ? spotsOfPart(own, lit) : []), [own, litKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const focus = useMemo(() => {
    const drawn = litSpots.filter((h) => !h.fitment);
    const z = zoomFor((drawn.length ? drawn : litSpots).map((h) => ({ x: Number(h.x) + Number(h.w) / 2, y: Number(h.y) + Number(h.h) / 2 })), 2.4);
    return z ? { key: litKey, ...z } : null;
  }, [litSpots, litKey]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { list.current?.querySelector("[data-lit]")?.scrollIntoView({ block: "center" }); }, [litKey, parts.length, listHidden]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-stretch gap-1.5 px-2 py-2">
        <div className="min-w-0 flex-1">
          {book.rows.length > 1
            ? <DiagramBookNav rows={book.rows} index={book.index} onGo={onGo} />
            : <p className="flex h-11 items-center truncate px-1 text-sm font-semibold">{sheet.title}</p>}
        </div>
        <Button type="button" variant="outline" className="h-11 shrink-0 gap-1 px-2.5" onClick={onOther}><LayoutGrid className="h-4 w-4" /> 다른 도면</Button>
      </div>
      <ZoomPane key={sheet.id} src={url} failed={isError} alt={sheet.title} focus={focus} className="min-h-0 flex-1 border-y bg-[hsl(var(--diagram-paper))]"
        onTap={(p, shown) => { const h = hitBox(own, p, shown); const r = h && partOfSpot(parts, h); if (r) onChoose(r); }}>
        {own.filter((h) => !h.fitment).map((h) => (
          <span key={h.id} className="pointer-events-none absolute rounded-full border border-primary/50" style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%` }} />
        ))}
        {litSpots.map((h) => (
          <span key={`on-${h.id}`} className={cn("pointer-events-none absolute ring-4", h.fitment ? "rounded-sm" : "rounded-full", chosen ? "bg-primary/25 ring-primary/70" : "bg-amber-400/30 ring-amber-400/70")}
            style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%` }} />
        ))}
      </ZoomPane>
      <ul ref={list} className={cn("h-[38%] shrink-0 divide-y divide-border/60 overflow-y-auto overscroll-contain", listHidden && "hidden lg:block")} aria-label="이 도면의 부품">
        {parts.map((r) => {
          const on = chosen?.code === r.code && chosen.no === r.no;
          const hint = !chosen && found === r.code;
          const has = done?.has(r.code.trim().toUpperCase());
          return (
            <li key={r.key}>
              <button type="button" aria-pressed={on} data-lit={on || hint || undefined} onClick={() => onChoose(r)}
                className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted/60", on ? "bg-primary/15" : hint && "bg-amber-400/20")}>
                <span className="w-8 shrink-0 text-center text-sm font-bold tabular-nums">{r.no ?? "·"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{r.name ?? r.code}</span>
                  {r.name && <span className="block truncate font-mono text-xs text-muted-foreground">{r.code}</span>}
                </span>
                {has && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><Camera className="h-3 w-3" /> 사진 있음</span>}
              </button>
            </li>
          );
        })}
        {!parts.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{isLoading ? "부품을 불러오는 중…" : "이 도면에는 부품번호가 없어요. 「다른 도면」에서 골라 주세요."}</li>}
      </ul>
    </div>
  );
}
