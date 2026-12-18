import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, List, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bookOf, figLabel, filterFigs } from "@/lib/diagramBook";
import type { Diagram } from "@/hooks/useDiagrams";

export type FigRow = { d: Diagram; no: string | null; name: string };

/** 지금 도면이 들어 있는 책(같은 기종)과 그 안의 위치 */
export function useDiagramBook(all: Diagram[], diagram: Diagram) {
  const book = useMemo(() => bookOf(all, diagram), [all, diagram.model_name, diagram.kind, diagram.manufacturer, diagram.catalog_edition, diagram.serial_start, diagram.serial_end]); // eslint-disable-line react-hooks/exhaustive-deps
  const index = book.findIndex((d) => d.id === diagram.id);
  const rows = useMemo<FigRow[]>(() => book.map((d) => ({ d, ...figLabel(d.title, d.model_name) })), [book]);
  return {
    rows,
    index,
    prev: index > 0 ? book[index - 1] : null,
    next: index >= 0 && index < book.length - 1 ? book[index + 1] : null,
  };
}

const figText = (r: FigRow | undefined) => (r?.no ? `Fig.${r.no}` : r ? (r.name || r.d.title) : "");

/** 이전 · (Fig 번호와 위치 — 누르면 목록) · 다음 */
export function DiagramBookNav({ rows, index, onGo, className = "" }: {
  rows: FigRow[]; index: number; onGo: (d: Diagram) => void; className?: string;
}) {
  const [listOpen, setListOpen] = useState(false);
  if (rows.length < 2 || index < 0) return null;
  const cur = rows[index];
  const prev = rows[index - 1];
  const next = rows[index + 1];
  return (
    <div className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-stretch gap-1.5 ${className}`}>
      <Button variant="outline" className="h-11 gap-0.5 px-2.5 sm:px-3" disabled={!prev} onClick={() => prev && onGo(prev.d)}
        aria-label={prev ? `이전 도면 ${figText(prev)}` : "이전 도면 없음"} title="이전 도면 (← 키)">
        <ChevronLeft className="h-5 w-5" />
        <span className="hidden sm:inline">이전</span>
        {prev?.no && <span className="hidden md:inline text-xs text-muted-foreground ml-1 tabular-nums">Fig.{prev.no}</span>}
      </Button>
      <Button variant="secondary" className="h-11 min-w-0 justify-center gap-2 px-2" onClick={() => setListOpen(true)}
        aria-label={`도면 목록 열기 (지금 ${figText(cur)}, ${index + 1}/${rows.length})`}>
        <List className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 truncate">
          {cur.no && <span className="font-bold tabular-nums">Fig.{cur.no}</span>}
          {cur.name && <span className={cur.no ? "ml-1.5 font-normal text-muted-foreground" : "font-semibold"}>{cur.name}</span>}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}/{rows.length}</span>
      </Button>
      <Button variant="outline" className="h-11 gap-0.5 px-2.5 sm:px-3" disabled={!next} onClick={() => next && onGo(next.d)}
        aria-label={next ? `다음 도면 ${figText(next)}` : "다음 도면 없음"} title="다음 도면 (→ 키)">
        {next?.no && <span className="hidden md:inline text-xs text-muted-foreground mr-1 tabular-nums">Fig.{next.no}</span>}
        <span className="hidden sm:inline">다음</span>
        <ChevronRight className="h-5 w-5" />
      </Button>
      <FigListDialog open={listOpen} onOpenChange={setListOpen} rows={rows} currentId={cur.d.id}
        onPick={(d) => { setListOpen(false); if (d.id !== cur.d.id) onGo(d); }} />
    </div>
  );
}

/** 이 책의 도면 목록: Fig 번호 · 이름, 숫자나 이름으로 찾고 누르면 바로 그 도면으로 */
function FigListDialog({ open, onOpenChange, rows, currentId, onPick }: {
  open: boolean; onOpenChange: (v: boolean) => void; rows: FigRow[]; currentId: string; onPick: (d: Diagram) => void;
}) {
  const [q, setQ] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setQ(""); }, [open]);
  const shown = useMemo(() => filterFigs(rows, q), [rows, q]);
  // 열면 지금 보고 있는 도면이 목록 가운데 오게
  useEffect(() => {
    if (!open || q) return;
    const t = window.setTimeout(() => {
      listRef.current?.querySelector<HTMLElement>("[data-current='true']")?.scrollIntoView({ block: "center" });
    }, 30);
    return () => window.clearTimeout(t);
  }, [open, q]);
  const model = rows[0]?.d.model_name ?? "";
  const isPhoto = rows[0]?.d.kind === "photo";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg w-[calc(100vw-1rem)] max-h-[85dvh] flex flex-col gap-3 p-4 sm:p-6" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="pr-6">
          <DialogTitle className="text-left">{model} {isPhoto ? "사진" : "도면"} 목록 <span className="text-sm font-normal text-muted-foreground">{rows.length}장</span></DialogTitle>
          <DialogDescription className="text-left">누르면 그 {isPhoto ? "사진" : "도면"}으로 바로 가요. 번호(예: 120)나 이름으로 찾을 수 있어요.</DialogDescription>
        </DialogHeader>
        <form className="relative" onSubmit={(e) => { e.preventDefault(); if (shown[0]) onPick(shown[0].d); }}>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Fig 번호 또는 이름 (예: 120, 라디에이터)"
            inputMode="search" enterKeyHint="go" className="pl-9" aria-label="도면 찾기" />
        </form>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto -mx-1 px-1 overscroll-contain" role="list">
          {shown.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">「{q.trim()}」에 맞는 {isPhoto ? "사진" : "도면"}이 없어요.</p>
          ) : shown.map((r) => {
            const on = r.d.id === currentId;
            return (
              <button key={r.d.id} type="button" role="listitem" data-current={on} onClick={() => onPick(r.d)}
                className={`flex w-full items-baseline gap-3 rounded-lg px-2.5 py-2.5 text-left text-sm transition-colors ${on ? "bg-primary/15 text-primary font-semibold" : "hover:bg-muted active:bg-muted"}`}>
                <span className={`w-14 shrink-0 text-right tabular-nums ${on ? "" : "text-muted-foreground"}`}>{r.no ? `Fig.${r.no}` : "—"}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.name || r.d.title}</span>
                {on && <span className="shrink-0 text-[11px] font-medium">보는 중</span>}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
