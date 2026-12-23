import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ZoomPane, type Focus } from "@/components/diagrams/ZoomPane";
import type { DiagramHotspot } from "@/hooks/useDiagrams";
import { middleOf } from "@/lib/photoMatch";
import { closeUp, inTable, sheetFrame, tapSpots } from "@/lib/sheetTap";

type Asked = { spots: DiagramHotspot[]; focus: Focus | null };

/**
 * 도면을 보는 칸: 두 손가락·두 번 누르기로 키우고, 번호를 누르면 가장 가까운 부품을 연다.
 * 번호가 붙어 있어 어느 것인지 모르면 그 자리를 당겨 보여 주고 아래에서 고르게 한다 (엉뚱한 부품이 열리지 않게).
 */
export function SheetTapView({ src, failed, title, photo, hotspots, at, tone, linkTitle, nameOf, noOf, action, onPick, children }: {
  src: string | null | undefined;
  failed?: boolean;
  title: string;
  photo: boolean;
  hotspots: DiagramHotspot[];
  /** 부품을 찾아 들어왔을 때 가운데에 보여 줄 번호 */
  at?: DiagramHotspot | null;
  /** 눈에 띄게 할 번호: 체크한 것, 지금 고른 것, 실물 사진이 있는 것 */
  tone: (h: DiagramHotspot) => { on?: "checked" | "selected"; ring?: string };
  linkTitle: (h: DiagramHotspot) => string;
  nameOf: (h: DiagramHotspot) => string | null;
  noOf: (h: DiagramHotspot) => string | null;
  /** 고르는 칸의 버튼이 하는 일 (예: 견적에 담기) */
  action?: string;
  onPick: (h: DiagramHotspot) => void;
  children?: ReactNode;
}) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [moved, setMoved] = useState(false);
  // 다른 부품을 찾아 왔으면 다시 그 번호를 가운데로
  const atId = at?.id;
  useEffect(() => { setMoved(false); }, [atId]);
  useEffect(() => {
    if (!asked) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setAsked(null); } };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [asked]);
  // 넓은 상자를 먼저 그려 작은 번호가 위에 오게
  const drawn = useMemo(() => [...hotspots].sort((a, b) => Number(b.w) * Number(b.h) - Number(a.w) * Number(a.h)), [hotspots]);
  const wide = useMemo(() => hotspots.some((h) => h.callout_no && !h.target_diagram_id && Number(h.x) > 56), [hotspots]);
  const pick = (h: DiagramHotspot) => { setAsked(null); onPick(h); };
  const choices = asked?.spots;

  return (
    <div className="relative overflow-hidden rounded-xl border bg-card">
      <ZoomPane src={src} failed={failed} alt={title} className="w-full bg-card" frame={(ratio, w) => sheetFrame(ratio, w, window.innerHeight, { photo, wide })}
        focus={asked ? asked.focus : at && !moved ? { key: at.id, at: middleOf({ x: Number(at.x), y: Number(at.y), w: Number(at.w), h: Number(at.h) }) } : null}
        onTap={(p, shown, tap) => {
          setMoved(true);
          const hit = tapSpots(hotspots, p, shown, tap.finger);
          if (hit.length === 1) { pick(hit[0]); return true; }
          if (!hit.length) { setAsked(null); return !!asked; }
          // 부품표 줄은 이름까지 아래 칸에 나오니 당기지 않는다
          setAsked({ spots: hit, focus: !hit.some(inTable) ? { key: hit.map((h) => h.id).join(), area: closeUp(hit, tap.pane, shown) } : null });
          return true;
        }}>
        {drawn.map((h) => {
          const { on, ring } = tone(h), link = !!h.target_diagram_id;
          return (
            <span key={h.id} style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%` }}
              className={cn("group absolute cursor-pointer",
                on === "checked" && !inTable(h) ? "z-20 rounded-full bg-success/35 ring-4 ring-success/60"
                  : on === "checked" ? "rounded-sm bg-success/25 ring-1 ring-success"
                  : inTable(h) && (on === "selected" || choices?.includes(h)) ? "rounded-sm bg-amber-400/30 ring-1 ring-amber-500"
                  : on === "selected" || choices?.includes(h) ? "z-20 rounded-full bg-amber-400/35 ring-4 ring-amber-400/60"
                  : h.callout_no ? cn("rounded-full bg-primary/10 ring-1 ring-primary/70 [@media(hover:hover)]:hover:bg-primary/30", ring)
                  : link ? "rounded-md bg-primary/10 ring-2 ring-primary/80 [@media(hover:hover)]:hover:bg-primary/25"
                  : "rounded-md [@media(hover:hover)]:hover:bg-primary/20 [@media(hover:hover)]:hover:ring-2 [@media(hover:hover)]:hover:ring-primary")}>
              <span className={cn("pointer-events-none absolute -top-4 left-0 whitespace-nowrap rounded px-1 py-0.5 text-[11px] leading-none",
                on === "selected" ? "bg-amber-400 font-mono font-bold text-black"
                  : link ? "bg-primary text-primary-foreground"
                  : "bg-primary font-mono text-[9px] text-primary-foreground opacity-0 [@media(hover:hover)]:group-hover:opacity-100")}>
                {link ? linkTitle(h) : h.part_code}
              </span>
            </span>
          );
        })}
        {children}
      </ZoomPane>

      {choices && (
        <section aria-label="누른 곳의 번호 고르기" className="absolute inset-x-0 bottom-0 z-30 border-t bg-card/95 shadow-[0_-6px_16px_rgba(0,0,0,0.12)] backdrop-blur">
          <header className="flex items-center gap-2 pl-3 pr-1">
            <p className="flex-1 text-xs text-muted-foreground"><strong className="text-sm text-foreground">{choices.some(inTable) ? "어느 줄이에요?" : "어느 번호예요?"}</strong> {action ? `고르면 ${action}` : "가까이 붙어 있어요"}</p>
            <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="고르지 않고 닫기" onClick={() => setAsked(null)}><X className="h-4 w-4" /></Button>
          </header>
          <ul className="max-h-[13.5rem] divide-y overflow-y-auto overscroll-contain border-t">
            {choices.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => pick(h)} className="flex min-h-[3rem] w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-muted/60 active:bg-muted">
                  {h.target_diagram_id
                    ? <><ArrowRight className="h-4 w-4 shrink-0 text-primary" /><span className="min-w-0 flex-1 truncate text-sm font-medium">{linkTitle(h)} 도면으로</span></>
                    : <>
                        <span className="min-w-[2.75rem] shrink-0 rounded-md bg-primary/10 px-1.5 py-1 text-center text-base font-bold tabular-nums text-primary">{noOf(h) ?? "·"}</span>
                        <span className="min-w-0 flex-1">
                          {nameOf(h) && <span className="block truncate text-sm font-medium">{nameOf(h)}</span>}
                          <span className={cn("block truncate font-mono", nameOf(h) ? "text-xs text-muted-foreground" : "text-sm font-semibold")}>{h.part_code}</span>
                        </span>
                      </>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
