import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setSheetCols, useSheetCols } from "@/components/diagrams/sheetCols";

/**
 * 도면 그림 크기 −/+. 목록을 내려도 따라오고, 크기를 바꿔도 보고 있던 도면이 그 자리에 남는다.
 * sticky = 창 안에서 스크롤하는 목록(위에 붙는다). 아니면 화면 아래에 뜬다: 페이지의 main 이 overflow 라 sticky 가 안 듣고,
 * 페이지 틀에 transform 이 있어 fixed 도 안 들으므로 document.body 에 그린다.
 */
export function SheetSize({ grid, sticky, lift }: { grid: RefObject<HTMLElement>; sticky?: boolean; /** 아래에 「고른 부품」 띠가 있으면 그 위로 */ lift?: boolean }) {
  const { cols, min, max } = useSheetCols(), bar = useRef<HTMLDivElement>(null);
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    if (sticky) return;
    let wait = 0;
    const look = () => { wait = 0; const b = bar.current?.getBoundingClientRect(), g = grid.current?.getBoundingClientRect(); setFloating(!!b && !!g && b.top < 60 && g.bottom > 160); };
    const on = () => { if (!wait) wait = requestAnimationFrame(look); };
    look();
    window.addEventListener("scroll", on, { passive: true }); window.addEventListener("resize", on);
    return () => { cancelAnimationFrame(wait); window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, [sticky, grid]);
  const keep = useRef<{ el: Element; top: number } | null>(null);
  const change = (n: number) => {
    const line = sticky ? bar.current?.getBoundingClientRect().bottom ?? 0 : 64;
    const first = [...(grid.current?.children ?? [])].find((c) => c.getBoundingClientRect().bottom > line + 24);
    // 목록의 맨 위를 보고 있으면 그대로 두면 된다
    keep.current = first && first !== grid.current?.firstElementChild ? { el: first, top: first.getBoundingClientRect().top } : null;
    setSheetCols(n);
  };
  useLayoutEffect(() => {
    const k = keep.current; keep.current = null;
    if (!k || !k.el.isConnected) return;
    let box = k.el.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    (box ?? document.scrollingElement)?.scrollBy(0, k.el.getBoundingClientRect().top - k.top);
  }, [cols]);
  const pill = (
    <div role="group" aria-label="도면 그림 크기" className="pointer-events-auto flex items-center rounded-full border bg-card/95 shadow-md backdrop-blur">
      <Button type="button" variant="ghost" size="icon" className="h-11 w-12 rounded-full" disabled={cols >= max} onClick={() => change(cols + 1)} aria-label="그림 작게"><Minus className="h-5 w-5" /></Button>
      <span className="min-w-[3.25rem] text-center text-sm font-semibold tabular-nums" aria-live="polite">{cols}개씩</span>
      <Button type="button" variant="ghost" size="icon" className="h-11 w-12 rounded-full" disabled={cols <= min} onClick={() => change(cols - 1)} aria-label="그림 크게"><Plus className="h-5 w-5" /></Button>
    </div>
  );
  return (
    <div ref={bar} className={cn("pointer-events-none mb-2 flex min-h-[46px] justify-end", sticky && "sticky top-1 z-20")}>
      {floating ? createPortal(<div className={cn("fixed right-3 z-30 print:hidden md:right-6", lift ? "bottom-[calc(8.75rem+var(--sab,0px))] md:bottom-24" : "bottom-[calc(4.5rem+var(--sab,0px))] md:bottom-5")}>{pill}</div>, document.body) : pill}
    </div>
  );
}
