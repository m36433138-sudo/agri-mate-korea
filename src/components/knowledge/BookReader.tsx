import { useCallback, useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, Bot, BookOpen, ChevronLeft, ChevronRight, LayoutGrid, Loader2, Search, Square, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { MoreMenu } from "@/components/page/MoreMenu";
import { spreadAt, spreadLabel, tocIndexAt, turnTo, type BookDoc } from "@/lib/knowledge";
import { useReaderSource, type ReaderSource } from "./knowledgeData";
import { OriginalToggle } from "./OriginalToggle";
import { PageStage, type StageHandle } from "./PageStage";
import { ReaderPanel, type PanelTab } from "./ReaderPanel";

const DOUBLE_KEY = "knowledge.double";
const readDouble = () => { try { return localStorage.getItem(DOUBLE_KEY) !== "off"; } catch { return true; } };

function SliderPeek({ source, n }: { source: ReaderSource; n: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => source.thumb(n).then((u) => !gone && setUrl(u), () => {}), source.indexed ? 0 : 200);
    return () => { gone = true; clearTimeout(t); };
  }, [source, n]);
  const chapter = source.toc[tocIndexAt(source.toc, n)]?.title;
  return (
    <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-3 w-40 -translate-x-1/2 rounded-xl border bg-popover p-2 text-center text-popover-foreground shadow-lg">
      <div className="flex h-44 items-center justify-center overflow-hidden rounded bg-white">{url && <img src={url} alt="" className="max-h-full max-w-full" />}</div>
      <p className="mt-1.5 text-sm font-bold tabular-nums">{n}쪽</p>
      {chapter && <p className="truncate text-xs text-muted-foreground">{chapter}</p>}
    </div>
  );
}

/** 책 보기 (전체 화면) */
export function BookReader({ doc, page, onPage, onClose, startQuery = "" }: { doc: BookDoc; page: number; onPage: (n: number) => void; onClose: () => void; startQuery?: string }) {
  const { source, error } = useReaderSource(doc);
  const stage = useRef<StageHandle>(null);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [query, setQuery] = useState(startQuery);
  const [wantDouble, setWantDouble] = useState(readDouble);
  const [wide, setWide] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [peek, setPeek] = useState<number | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [original, setOriginal] = useState(false);
  const area = useRef<HTMLDivElement | null>(null);
  const setArea = useCallback((el: HTMLDivElement | null) => { area.current = el; if (el) setWide(el.clientWidth >= 760 && el.clientWidth > el.clientHeight); }, []);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWide(el.clientWidth >= 760 && el.clientWidth > el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [source]);

  const count = source?.count ?? 0;
  const now = Math.min(Math.max(1, page), Math.max(1, count));
  const canDouble = wide && count > 1 && (source?.ratio ?? 1) < 1;
  const double = canDouble && wantDouble;
  const spread = spreadAt(now, count, double);
  const shown = spread.filter((n): n is number => !!n);
  const go = useCallback((n: number) => { if (count) onPage(Math.min(Math.max(1, n), count)); }, [count, onPage]);
  const goFromPanel = (n: number) => { go(n); if (!window.matchMedia("(min-width: 768px)").matches) setPanel(null); };
  const chapter = source?.toc[tocIndexAt(source.toc, shown.at(-1) ?? 1)]?.title;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, [role=slider], [role=menu]")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); stage.current?.turn(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); stage.current?.turn(-1); }
      else if (e.key === "Home") go(1);
      else if (e.key === "End") go(count);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, count]);

  const toggleDouble = () => { const v = !wantDouble; setWantDouble(v); try { localStorage.setItem(DOUBLE_KEY, v ? "on" : "off"); } catch { /* 이번에만 */ } };
  const jump = () => { const n = Number(typing); if (typing?.trim() && Number.isFinite(n)) go(Math.round(n)); setTyping(null); };

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => { if (!o) { if (panel) setPanel(null); else onClose(); } }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 flex flex-col bg-neutral-200 pt-[var(--sat)] outline-none dark:bg-neutral-950"
        >
          <header className="z-10 flex h-14 shrink-0 items-center gap-1 border-b bg-background px-1.5 sm:px-3">
            <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full" onClick={onClose} aria-label="책장으로"><ArrowLeft className="h-5 w-5" /></Button>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate text-[15px] font-bold leading-tight">{doc.title}</DialogPrimitive.Title>
              {chapter && <p className="truncate text-xs text-muted-foreground">{chapter}</p>}
            </div>
            {source && (
              <>
                {source.indexed && <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" onClick={() => setPanel(panel === "find" ? null : "find")} aria-label="이 책에서 찾기"><Search className="h-5 w-5" /></Button>}
                <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" onClick={() => setPanel(panel && panel !== "find" ? null : source.toc.length ? "toc" : "pages")} aria-label="목차와 쪽 모아 보기"><LayoutGrid className="h-5 w-5" /></Button>
                {shown.some((n) => source.clean(n)) && <OriginalToggle on={original} onChange={setOriginal} />}
                {canDouble && (
                  <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" onClick={toggleDouble} aria-label={double ? "한 쪽씩 보기" : "두 쪽 펼쳐 보기"} title={double ? "한 쪽씩 보기" : "두 쪽 펼쳐 보기"}>
                    {double ? <Square className="h-5 w-5" /> : <BookOpen className="h-5 w-5" />}
                  </Button>
                )}
                <div className="hidden items-center sm:flex">
                  <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" disabled={zoom <= 1} onClick={() => stage.current?.zoomBy(1 / 1.5)} aria-label="작게"><ZoomOut className="h-5 w-5" /></Button>
                  <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" disabled={zoom >= 5} onClick={() => stage.current?.zoomBy(1.5)} aria-label="크게"><ZoomIn className="h-5 w-5" /></Button>
                </div>
                {source.indexed && <MoreMenu className="border-0 bg-transparent" actions={[
                  { label: "AI에게 물어보기", icon: Bot, to: `/chat?q=${encodeURIComponent(`「${doc.title}」에서 `)}` },
                  { label: "이 쪽 글 보기", onSelect: () => setPanel("text") },
                ]} />}
              </>
            )}
          </header>

          <div className="relative flex min-h-0 flex-1">
            {source && panel && <ReaderPanel source={source} docId={doc.id} tab={panel} setTab={setPanel} shown={shown} onGo={goFromPanel} onClose={() => setPanel(null)} query={query} setQuery={setQuery} />}
            <div ref={setArea} className="relative min-w-0 flex-1">
              {source && count > 0 && <PageStage ref={stage} source={source} page={now} double={double} original={original} onPage={go} onZoom={setZoom} />}
              {!source && !error && <Loader2 className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />}
              {(error || (source && count === 0)) && <p className="absolute inset-x-6 top-1/3 text-center text-sm text-muted-foreground">{error ?? "아직 올라온 쪽이 없어요."}</p>}
            </div>
          </div>

          {source && count > 0 && (
            <footer className="relative z-10 flex shrink-0 items-center gap-2 border-t bg-background px-2 pb-[max(0.375rem,var(--sab))] pt-1.5 sm:px-4">
              {peek != null && <SliderPeek source={source} n={peek} />}
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full" disabled={turnTo(now, count, double, -1) == null} onClick={() => stage.current?.turn(-1)} aria-label="이전 쪽"><ChevronLeft className="h-6 w-6" /></Button>
              <Slider className="min-w-0 flex-1 py-3" min={1} max={Math.max(2, count)} value={[peek ?? now]} disabled={count < 2} onValueChange={([v]) => setPeek(Math.min(v, count))} onValueCommit={([v]) => { setPeek(null); go(v); }} aria-label="쪽 옮기기" />
              {typing == null ? (
                <button type="button" onClick={() => setTyping(String(shown[0] ?? 1))} title="쪽 번호로 가기" className="h-11 shrink-0 rounded-lg px-1.5 text-sm tabular-nums hover:bg-foreground/[0.06]">
                  <b>{spreadLabel(spread)}</b><span className="text-muted-foreground"> / {count}</span>
                </button>
              ) : (
                <form className="shrink-0" onSubmit={(e) => { e.preventDefault(); jump(); }}>
                  <Input autoFocus inputMode="numeric" value={typing} onFocus={(e) => e.target.select()} onChange={(e) => setTyping(e.target.value.replace(/\D/g, ""))} onBlur={jump} aria-label="갈 쪽 번호" className="h-11 w-20 text-center text-base tabular-nums" />
                </form>
              )}
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full" disabled={turnTo(now, count, double, 1) == null} onClick={() => stage.current?.turn(1)} aria-label="다음 쪽"><ChevronRight className="h-6 w-6" /></Button>
            </footer>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
