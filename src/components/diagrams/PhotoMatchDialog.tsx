import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, HelpCircle, Loader2, Check, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import PartDetailSheet from "@/components/diagrams/PartDetailSheet";
import { useDiagramBook } from "@/components/diagrams/DiagramBookNav";
import { ZoomPane } from "@/components/diagrams/ZoomPane";
import { SheetChooser } from "@/components/diagrams/SheetChooser";
import { SheetPane } from "@/components/diagrams/SheetPane";
import { MarkDots, MarkList, StatusChip } from "@/components/diagrams/PhotoMarks";
import { useMatchProgress, usePhotoMarkEdits, usePhotoMarks, type MarkInput } from "@/components/diagrams/photoMarkData";
import { useDiagramImageUrl, useHotspots, type Diagram } from "@/hooks/useDiagrams";
import { brandOf, modelsOf } from "@/lib/diagramModelGroup";
import { bigBookFirst, hitMark, linkedSheet, markWho, photoBooks, progressText, type MarkStatus, type PhotoMark, type Point } from "@/lib/photoMatch";
import { cn } from "@/lib/utils";

type Picked = { code: string; name: string | null; no: string | null; diagramId: string | null };
const lastKey = (model: string | null) => `photo.match.sheet.${model ?? ""}`;
const remembered = (model: string | null) => { try { return sessionStorage.getItem(lastKey(model)); } catch { return null; } };
const wide = () => window.matchMedia("(min-width: 1024px)").matches;

/**
 * 실물 사진의 한 자리와 도면의 부품을 짝지어 쌓는 화면.
 * 휴대폰은 사진을 누르면 아래에 도면이 열리고, PC는 사진과 도면이 나란히 있어 어느 쪽을 먼저 눌러도 된다.
 */
export default function PhotoMatchDialog({ photo, all, onClose, onPhoto, onOpenDiagram }: {
  photo: Diagram; all: Diagram[]; onClose: () => void; onPhoto: (d: Diagram) => void; onOpenDiagram: (id: string) => void;
}) {
  const { data: url, isError } = useDiagramImageUrl(photo.image_path);
  const { marks, isLoading, isError: marksFailed } = usePhotoMarks(photo.id);
  const { hotspots: boxes } = useHotspots(photo.id);
  const { add, update, remove } = usePhotoMarkEdits();
  const photos = useDiagramBook(all, photo);
  const byId = useMemo(() => new Map(all.map((d) => [d.id, d])), [all]);
  const books = useMemo(() => photoBooks(all, photo.model_name), [all, photo.model_name]);

  const [at, setAt] = useState<Point | null>(null);
  const [part, setPart] = useState<Picked | null>(null);
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  /** 이미 있는 점을 다른 부품으로 바꾸는 중 / 자리를 옮기는 중 */
  const [redo, setRedo] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  /** 휴대폰: 아래에 도면 칸이 열려 있는지 (PC는 늘 옆에 있어 false로 둔다) */
  const [sheetOpen, setSheetOpen] = useState(false);
  const showSheet = () => setSheetOpen(!wide());
  const [found, setFound] = useState<string | null>(null);
  /** 방금 한 일 (안내 줄에 한 번 보여 준다) */
  const [said, setSaid] = useState<string | null>(null);
  /** 방금 지운 표시: 안내 줄에서 되살린다 (알림은 이 창 위에서 눌리지 않는다) */
  const [gone, setGone] = useState<MarkInput | null>(null);
  const [detail, setDetail] = useState<PhotoMark | null>(null);
  const [chip, setChip] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Diagram | null>(null);
  const mark = marks.find((m) => m.id === picked) ?? null;
  const busy = add.isPending || update.isPending || remove.isPending;

  const clear = () => { setSaid(null); setGone(null); setAt(null); setPart(null); setNote(""); setRedo(null); setMoving(null); setFound(null); };
  const home = () => { clear(); setPicked(null); setSheetOpen(false); };
  // 사진을 넘기면 하던 표시는 비우고, 보던 도면은 그대로 둔다
  useEffect(() => { home(); }, [photo.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const last = byId.get(remembered(photo.model_name) ?? "") ?? null;
    setSheet(last);
    setChip(last ? (modelsOf(last.model_name).find((m) => books.chips.includes(m)) ?? modelsOf(last.model_name)[0] ?? books.first) : books.first);
  }, [photo.model_name, all.length > 0, books.first]); // eslint-disable-line react-hooks/exhaustive-deps

  const goSheet = (d: Diagram, code?: string) => {
    setSheet(d);
    setFound(code ?? null);
    setPart((p) => (p && p.diagramId !== d.id ? null : p));
    const own = modelsOf(d.model_name);
    setChip((c) => (c && own.includes(c) ? c : own[0] ?? c));
    try { sessionStorage.setItem(lastKey(photo.model_name), d.id); } catch { /* 저장소 못 씀 */ }
  };
  const linked = useMemo(() => (at ? byId.get(linkedSheet(boxes, at) ?? "") ?? null : null), [at, boxes, byId]);
  const recent = useMemo(() => {
    const ids = [linked?.id, ...[...marks].reverse().map((m) => m.diagram_id), remembered(photo.model_name)];
    return [...new Set(ids)].map((id) => byId.get(id ?? "")).filter((d): d is Diagram => d?.kind === "diagram").slice(0, 6);
  }, [linked, marks, byId, photo.model_name, sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  const bookSheet = useMemo(() => sheet ?? (chip ? bigBookFirst(all.filter((d) => d.kind === "diagram" && modelsOf(d.model_name).includes(chip)))[0] ?? null : null), [sheet, chip, all]);
  const progress = useMatchProgress(bookSheet?.id ?? null, bookSheet ? `${bookSheet.manufacturer}|${bookSheet.model_name}|${bookSheet.catalog_edition ?? ""}` : "");

  const fail = (e: unknown) => toast.error("저장하지 못했어요", { description: (e as Error).message });
  const tapPhoto = (p: Point, shown: { w: number; h: number }) => {
    if (moving) {
      update.mutate({ id: moving, ...p }, { onSuccess: () => { setPicked(moving); setMoving(null); setSaid("자리를 옮겼어요."); }, onError: fail });
      return;
    }
    const hit = !at && !part && !redo ? hitMark(marks, p, shown) : null;
    if (hit) { home(); setPicked(hit.id); return; }
    if (redo) return; // 부품만 바꾸는 중에는 자리를 건드리지 않는다
    setPicked(null);
    setSaid(null);
    setGone(null);
    setFound(null);
    setAt(p);
    if (!sheet) { const d = byId.get(linkedSheet(boxes, p) ?? ""); if (d) goSheet(d); }
    if (!part) showSheet();
  };
  const choose = (r: Picked) => { setPicked(null); setPart(r); if (!at) setSheetOpen(false); };
  const save = (status: MarkStatus) => {
    if (!at || !part || busy) return;
    const what = { part_code: part.code, part_name: part.name, diagram_id: part.diagramId, callout_no: part.no, status, note: note.trim() || null };
    const done = (id: string) => {
      const n = redo ? marks.findIndex((m) => m.id === redo) + 1 : marks.length + 1;
      home();
      setSaid(`${n}번 ${part.name ?? part.code} 저장했어요.${redo ? "" : " 다음 부품을 눌러 주세요."}`);
      if (redo) setPicked(id);
    };
    if (redo) update.mutate({ id: redo, ...what }, { onSuccess: () => done(redo), onError: fail });
    else add.mutate({ photo_id: photo.id, ...at, ...what }, { onSuccess: done, onError: fail });
  };
  const setStatus = (m: PhotoMark, status: MarkStatus) => update.mutate({ id: m.id, status }, { onSuccess: () => setSaid(status === "확인함" ? "확인함으로 바꿨어요." : "추정으로 바꿨어요."), onError: fail });
  const erase = (m: PhotoMark) => remove.mutate(m.id, {
    onSuccess: () => {
      const { photo_id, x, y, part_code, part_name, diagram_id, callout_no, status, note: memo } = m;
      home();
      setSaid(`「${part_name ?? part_code}」 표시를 지웠어요.`);
      setGone({ photo_id, x, y, part_code, part_name, diagram_id, callout_no, status, note: memo });
    },
    onError: (e) => toast.error("지우지 못했어요", { description: (e as Error).message }),
  });
  const undo = () => { if (gone) add.mutate(gone, { onSuccess: () => { setGone(null); setSaid("되살렸어요."); }, onError: fail }); };
  const see = (m: PhotoMark) => {
    const d = byId.get(m.diagram_id ?? "");
    if (!d) { toast.info("도면 없이 번호로 적은 부품이에요."); return; }
    goSheet(d, m.part_code);
    showSheet();
  };
  const twin = part ? marks.findIndex((m) => m.id !== redo && m.part_code === part.code.trim().toUpperCase()) : -1;

  const working = !!(at || part || redo || moving);
  const hint = moving ? "옮길 자리를 사진에서 눌러 주세요."
    : at && part ? "사진과 도면이 같은 부품이면 저장해 주세요."
    : at ? (redo ? "도면에서 맞는 부품을 다시 눌러 주세요." : "도면에서 같은 부품을 눌러 주세요.")
    : part ? `사진에서 「${part.name ?? part.code}」 자리를 눌러 주세요.`
    : said ? said
    : marks.length ? "다음 부품을 누르거나, 번호를 눌러 고치세요."
    : "사진에서 부품을 하나 눌러 보세요.";
  const no = photos.index + 1;

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent hideClose className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden p-0 pb-[var(--sab)] pt-[var(--sat)] sm:rounded-none"
        onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => { if (working || picked || sheetOpen) { e.preventDefault(); home(); } }}>
        <header className="flex items-center gap-1 border-b px-2 py-1.5">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="맞추기 닫기" onClick={onClose}><X className="h-5 w-5" /></Button>
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-base">{photo.title}</DialogTitle>
            <DialogDescription className="truncate text-xs">{progress ? progressText(progress) || "사진과 도면 맞추기" : "사진과 도면 맞추기"}</DialogDescription>
          </div>
          {photos.rows.length > 1 && (
            <div className="flex shrink-0 items-center">
              <Button type="button" variant="ghost" size="icon" className="h-11 w-10" aria-label="이전 사진" disabled={!photos.prev || busy} onClick={() => photos.prev && onPhoto(photos.prev)}><ChevronLeft className="h-5 w-5" /></Button>
              <span className="min-w-10 text-center text-xs tabular-nums text-muted-foreground">{no}/{photos.rows.length}</span>
              <Button type="button" variant="ghost" size="icon" className="h-11 w-10" aria-label="다음 사진" disabled={!photos.next || busy} onClick={() => photos.next && onPhoto(photos.next)}><ChevronRight className="h-5 w-5" /></Button>
            </div>
          )}
        </header>
        <div className={cn("flex min-h-10 items-center gap-2 px-3 py-1 text-sm", working ? "bg-primary/10 font-medium text-primary" : said ? "bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>
          <p role="status" className="min-w-0 flex-1">{hint}</p>
          {!working && gone && <Button type="button" size="sm" variant="outline" className="h-9 shrink-0 text-foreground" disabled={busy} onClick={undo}>되살리기</Button>}
          {(working || sheetOpen) && <Button type="button" size="sm" variant="ghost" className={cn("h-9 shrink-0", !working && "lg:hidden")} onClick={home}>{working ? "취소" : "사진으로"}</Button>}
        </div>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <section aria-label="실물 사진" className={cn("flex min-h-0 flex-col lg:h-auto lg:flex-1", sheetOpen ? "h-[30dvh] shrink-0" : "flex-1")}>
            <ZoomPane key={photo.id} src={url} failed={isError} alt={photo.title} aim keepSize className="min-h-0 flex-1" onTap={tapPhoto}
              focus={at && !wide() ? { key: `${at.x}|${at.y}`, at } : null}>
              <MarkDots marks={marks} selected={redo ?? moving ?? picked} faded={working} />
              {at && !redo && <span className="pointer-events-none absolute z-20 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-primary text-xs font-bold text-primary-foreground shadow-lg ring-4 ring-primary/40" style={{ left: `${at.x}%`, top: `${at.y}%` }}>{marks.length + 1}</span>}
            </ZoomPane>
            {!sheetOpen && !(at && part) && !mark && (
              <div className="max-h-[30dvh] shrink-0 overflow-y-auto overscroll-contain border-t px-3 lg:max-h-[32%]">
                {marks.length ? <MarkList marks={marks} selected={picked} onPick={(m) => { clear(); setPicked(m.id); }} />
                  : <p className="py-4 text-center text-sm text-muted-foreground">{isLoading ? "불러오는 중…" : marksFailed ? "표시를 받지 못했어요. 잠시 뒤 다시 열어 주세요." : "아직 맞춘 부품이 없어요."}</p>}
              </div>
            )}
          </section>
          <section aria-label="부품 도면" className={cn("min-h-0 flex-1 flex-col border-t lg:flex lg:border-l lg:border-t-0", sheetOpen ? "flex" : "hidden")}>
            {sheet
              ? <SheetPane key={sheet.id} all={all} sheet={sheet} chosen={part?.diagramId === sheet.id ? { code: part.code, no: part.no } : null} found={found} listHidden={!!(at && part)}
                  onChoose={(r) => choose({ code: r.code, name: r.name, no: r.no, diagramId: sheet.id })} onGo={(d) => goSheet(d)} onOther={() => { setSheet(null); setPart(null); setFound(null); }} />
              : <SheetChooser all={all} books={books} chip={chip} onChip={setChip} recent={recent} onPick={goSheet}
                  onDirect={(code, name) => choose({ code: code.toUpperCase(), name, no: null, diagramId: null })} />}
          </section>
        </div>

        {at && part && (
          <footer className="space-y-2 border-t bg-card px-3 py-2.5 shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.35)]">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{part.no && <span className="mr-1.5 tabular-nums">{part.no}번</span>}{part.name ?? "이름 없음"}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">{part.code}</p>
              </div>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="메모 (선택)" aria-label="메모" className="h-10 w-32 shrink-0 sm:w-64" />
            </div>
            {twin >= 0 && <p className="text-xs text-amber-700 dark:text-amber-300">이 사진 {twin + 1}번과 같은 부품이에요. 하나 더 표시하는 거면 그대로 저장하세요.</p>}
            <div className="grid grid-cols-2 gap-2 lg:ml-auto lg:w-96">
              <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={() => save("추정")}><HelpCircle className="h-4 w-4" /> 아마 맞아요</Button>
              <Button type="button" className="h-12" disabled={busy} onClick={() => save("확인함")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} 확실해요</Button>
            </div>
          </footer>
        )}
        {mark && !working && !sheetOpen && (
          <footer className="space-y-2 border-t bg-card px-3 py-2.5 shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.35)]">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{marks.indexOf(mark) + 1}번 · {mark.part_name ?? mark.part_code}</p>
                <p className="truncate text-xs text-muted-foreground"><span className="font-mono">{mark.part_code}</span> · {markWho(mark)}</p>
                {mark.note && <p className="text-xs text-muted-foreground">메모 · {mark.note}</p>}
              </div>
              <StatusChip status={mark.status} />
              <Button type="button" variant="ghost" size="icon" className="-mr-1 -mt-1 h-9 w-9 shrink-0" aria-label="고른 부품 닫기" onClick={() => setPicked(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {mark.status === "추정"
                ? <Button type="button" size="sm" className="h-10" disabled={busy} onClick={() => setStatus(mark, "확인함")}><Check className="h-4 w-4" /> 확실해요</Button>
                : <Button type="button" size="sm" variant="outline" className="h-10" disabled={busy} onClick={() => setStatus(mark, "추정")}>추정으로 바꾸기</Button>}
              <Button type="button" size="sm" variant="outline" className="h-10" onClick={() => setDetail(mark)}>재고·위치</Button>
              {mark.diagram_id && <Button type="button" size="sm" variant="outline" className="h-10" onClick={() => see(mark)}>도면 보기</Button>}
              <Button type="button" size="sm" variant="outline" className="h-10" disabled={busy} onClick={() => { const m = mark; clear(); setPicked(null); setRedo(m.id); setAt({ x: m.x, y: m.y }); setNote(m.note ?? ""); setFound(null); const d = byId.get(m.diagram_id ?? ""); if (d) goSheet(d, m.part_code); showSheet(); }}>다른 부품이에요</Button>
              <Button type="button" size="sm" variant="outline" className="h-10" disabled={busy} onClick={() => { const id = mark.id; clear(); setPicked(null); setMoving(id); }}>자리 옮기기</Button>
              <Button type="button" size="sm" variant="ghost" className="h-10 text-destructive hover:text-destructive" disabled={busy} onClick={() => erase(mark)}>지우기</Button>
            </div>
          </footer>
        )}
        <PartDetailSheet open={!!detail} onOpenChange={(v) => !v && setDetail(null)} partCode={detail?.part_code ?? null} partName={detail?.part_name ?? null}
          deere={brandOf(photo.manufacturer) === "존디어"} modelName={photo.model_name} currentDiagramId={photo.id} onOpenDiagram={(id) => { setDetail(null); onOpenDiagram(id); }} />
      </DialogContent>
    </Dialog>
  );
}
