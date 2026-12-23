import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, HelpCircle, Loader2, Scaling, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AreaCrop, AreaFrame } from "@/components/diagrams/AreaFrame";
import PartDetailSheet from "@/components/diagrams/PartDetailSheet";
import { useDiagramBook } from "@/components/diagrams/DiagramBookNav";
import { ZoomPane, type Focus } from "@/components/diagrams/ZoomPane";
import { SheetChooser } from "@/components/diagrams/SheetChooser";
import { PaneLabel, SheetPane } from "@/components/diagrams/SheetPane";
import { MarkDots, MarkList, StatusChip } from "@/components/diagrams/PhotoMarks";
import { photoArea, sheetArea, useMatchProgress, usePhotoMarkEdits, usePhotoMarks, type MarkInput } from "@/components/diagrams/photoMarkData";
import { useSheetAreas } from "@/components/diagrams/sheetAreas";
import { useDiagramImageUrl, useHotspots, type Diagram } from "@/hooks/useDiagrams";
import { brandOf, modelsOf } from "@/lib/diagramModelGroup";
import { areaOfPart } from "@/lib/partArea";
import { badgeOf, bigBookFirst, boxAround, boxOfMark, hitMark, linkedSheet, markWho, middleOf, photoBooks, progressText, sheetBoxOfMark, type Box, type MarkStatus, type PhotoMark, type Point, type Size } from "@/lib/photoMatch";
import { cn } from "@/lib/utils";

/** spot = 도면에서 누른 번호 (같은 번호가 여러 곳일 때 그 자리를 쓴다) */
type Picked = { code: string; name: string | null; no: string | null; diagramId: string | null; spot?: string | null };
/** 사진을 처음 눌렀을 때 네모의 크기(px). 사진을 키워 누르면 그만큼 작은 자리가 된다 */
const FIRST = 96;
const lastKey = (model: string | null) => `photo.match.sheet.${model ?? ""}`;
const remembered = (model: string | null) => { try { return sessionStorage.getItem(lastKey(model)); } catch { return null; } };
const wide = () => window.matchMedia("(min-width: 1024px)").matches;

/**
 * 실물 사진의 한 자리(네모)와 도면의 부품을 짝지어 쌓는 화면.
 * 휴대폰은 사진을 누르면 아래에 도면이 열리고, PC는 사진과 도면이 나란히 있어 어느 쪽을 먼저 눌러도 된다.
 * 둘 다 고르면 실물과 도면 그림을 같은 크기로 나란히 놓고, 네모를 맞춰 본 뒤에 저장한다.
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

  const [area, setArea] = useState<Box | null>(null);
  const [part, setPart] = useState<Picked | null>(null);
  /** 도면 네모를 손으로 고친 것 (없으면 자동으로 찾은 자리) */
  const [fixed, setFixed] = useState<Box | null>(null);
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  /** 이미 있는 표시를 다시 견주어 고치는 중 */
  const [edit, setEdit] = useState<string | null>(null);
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

  const { data: sheetUrl, isError: sheetFailed } = useDiagramImageUrl(sheet?.image_path ?? null);
  const { hotspots: spots, isLoading: spotsLoading } = useHotspots(sheet?.id ?? null);
  const { areas, pending: finding } = useSheetAreas(sheet?.id ?? null, sheetUrl, spots);
  const auto = useMemo(() => (part && part.diagramId === sheet?.id ? areaOfPart(spots, areas, part) : null), [part, sheet?.id, spots, areas]);
  const drawn = part?.diagramId ? fixed ?? auto?.area ?? null : null;
  /** 실물과 도면을 나란히 놓고 견주는 중 */
  const compare = !!(area && part);

  const clear = () => { setSaid(null); setGone(null); setArea(null); setPart(null); setFixed(null); setNote(""); setEdit(null); setFound(null); };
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
    setFixed(null);
    const own = modelsOf(d.model_name);
    setChip((c) => (c && own.includes(c) ? c : own[0] ?? c));
    try { sessionStorage.setItem(lastKey(photo.model_name), d.id); } catch { /* 저장소 못 씀 */ }
  };
  const linked = useMemo(() => (area ? byId.get(linkedSheet(boxes, middleOf(area)) ?? "") ?? null : null), [area, boxes, byId]);
  const recent = useMemo(() => {
    const ids = [linked?.id, ...[...marks].reverse().map((m) => m.diagram_id), remembered(photo.model_name)];
    return [...new Set(ids)].map((id) => byId.get(id ?? "")).filter((d): d is Diagram => d?.kind === "diagram").slice(0, 6);
  }, [linked, marks, byId, photo.model_name, sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  const bookSheet = useMemo(() => sheet ?? (chip ? bigBookFirst(all.filter((d) => d.kind === "diagram" && modelsOf(d.model_name).includes(chip)))[0] ?? null : null), [sheet, chip, all]);
  const progress = useMatchProgress(bookSheet?.id ?? null, bookSheet ? `${bookSheet.manufacturer}|${bookSheet.model_name}|${bookSheet.catalog_edition ?? ""}` : "");

  const fail = (e: unknown) => toast.error("저장하지 못했어요", { description: (e as Error).message });
  const tapPhoto = (p: Point, shown: Size) => {
    if (area) { setArea(boxAround(p, area.w, area.h)); return; }
    // 번호표나 부품 한가운데를 누르면 이미 있는 표시, 그 밖에는 (큰 부품 안의 작은 부품처럼) 새 자리
    const hit = !part ? hitMark(marks.flatMap((m) => [{ ...badgeOf(m), m }, { x: m.x, y: m.y, m }]), p, shown)?.m : null;
    if (hit) { home(); setPicked(hit.id); return; }
    setPicked(null);
    setSaid(null);
    setGone(null);
    setFound(null);
    setArea(boxAround(p, (FIRST / shown.w) * 100, (FIRST / shown.h) * 100));
    if (!sheet) { const d = byId.get(linkedSheet(boxes, p) ?? ""); if (d) goSheet(d); }
    if (!part) showSheet();
  };
  const choose = (r: Picked) => { setPicked(null); setFixed(null); setPart(r); setSheetOpen(false); };
  /** 견주다가 부품을 다시 고르러 간다 (사진의 네모는 그대로) */
  const again = () => { setFound(part?.diagramId ? part.code : null); setPart(null); setFixed(null); showSheet(); };
  /** 이미 있는 표시를 나란히 놓고 다시 본다 */
  const recheck = (m: PhotoMark) => {
    clear();
    setPicked(null);
    const d = byId.get(m.diagram_id ?? "");
    if (d) goSheet(d);
    setEdit(m.id);
    setArea(boxOfMark(m) ?? boxAround(m, 14, 14)); // 예전에 점만 찍은 것
    setPart({ code: m.part_code, name: m.part_name, no: m.callout_no, diagramId: d?.id ?? null });
    setFixed(d ? sheetBoxOfMark(m) : null);
    setNote(m.note ?? "");
  };
  const save = (status: MarkStatus) => {
    if (!area || !part || busy) return;
    const what = { part_code: part.code, part_name: part.name, diagram_id: part.diagramId, callout_no: part.no, status, note: note.trim() || null, ...photoArea(area), ...sheetArea(drawn) };
    const done = (id: string) => {
      const n = edit ? marks.findIndex((m) => m.id === edit) + 1 : marks.length + 1;
      home();
      setSaid(`${n}번 ${part.name ?? part.code} 저장했어요.${edit ? "" : " 다음 부품을 눌러 주세요."}`);
      if (edit) setPicked(id);
    };
    if (edit) update.mutate({ id: edit, ...what }, { onSuccess: () => done(edit), onError: fail });
    else add.mutate({ photo_id: photo.id, ...what }, { onSuccess: done, onError: fail });
  };
  const setStatus = (m: PhotoMark, status: MarkStatus) => update.mutate({ id: m.id, status }, { onSuccess: () => setSaid(status === "확인함" ? "확인함으로 바꿨어요." : "추정으로 바꿨어요."), onError: fail });
  const erase = (m: PhotoMark) => remove.mutate(m.id, {
    onSuccess: () => {
      const { photo_id, x, y, w = null, h = null, part_code, part_name, diagram_id, callout_no, status, note: memo } = m;
      home();
      setSaid(`「${part_name ?? part_code}」 표시를 지웠어요.`);
      setGone({ photo_id, x, y, w, h, part_code, part_name, diagram_id, callout_no, status, note: memo, ...sheetArea(sheetBoxOfMark(m)) });
    },
    onError: (e) => toast.error("지우지 못했어요", { description: (e as Error).message }),
  });
  const undo = () => { if (gone) add.mutate(gone, { onSuccess: () => { setGone(null); setSaid("되살렸어요."); }, onError: fail }); };
  const twin = part ? marks.findIndex((m) => m.id !== edit && m.part_code === part.code.trim().toUpperCase()) : -1;

  const working = !!(area || part || edit);
  const hint = compare ? (part!.diagramId ? "두 그림이 같은 부품인가요?" : "네모를 부품에 맞추고 저장해 주세요.")
    : area ? (edit ? "도면에서 맞는 부품을 눌러 주세요." : "도면에서 같은 부품을 눌러 주세요.")
    : part ? `사진에서 「${part.name ?? part.code}」 자리를 눌러 주세요.`
    : said ? said
    : marks.length ? "다음 부품을 누르거나, 번호를 눌러 확인하세요."
    : "사진에서 부품을 하나 눌러 보세요.";
  const about = !part?.diagramId || finding ? null
    : !drawn ? (compare ? "이 부품 그림을 눌러 네모를 잡아 주세요" : null)
    : fixed ? null
    : auto?.base ? `${part.no}번 그림을 못 찾아 ${auto.base}번 그림을 보여 드려요`
    : compare && !auto?.sure ? "대강 잡은 자리예요. 네모를 부품에 맞춰 주세요" : null;
  // 견줄 때는 두 칸 모두 네모가 꽉 차게. 휴대폰은 도면에서 고르는 동안에도 누른 자리를 보여 준다
  const photoFocus: Focus | null = area && (compare || !wide()) ? { key: `${compare}|${edit ?? "new"}`, area } : null;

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
            <div className="relative flex min-h-0 flex-1 flex-col">
              <ZoomPane key={photo.id} src={url} failed={isError} alt={photo.title} aim keepSize className="min-h-0 flex-1" onTap={tapPhoto} focus={photoFocus}>
                {!compare && <MarkDots marks={edit ? marks.filter((m) => m.id !== edit) : marks} numbers={marks} selected={picked} faded={working} />}
                {area && <AreaFrame box={area} onChange={setArea} what="사진" dim={compare} />}
              </ZoomPane>
              {compare && <PaneLabel>실물 사진</PaneLabel>}
            </div>
            {!sheetOpen && !compare && !mark && (
              <div className="max-h-[30dvh] shrink-0 overflow-y-auto overscroll-contain border-t px-3 lg:max-h-[32%]">
                {marks.length ? <MarkList marks={marks} selected={picked} onPick={(m) => { clear(); setPicked(m.id); }} />
                  : <p className="py-4 text-center text-sm text-muted-foreground">{isLoading ? "불러오는 중…" : marksFailed ? "표시를 받지 못했어요. 잠시 뒤 다시 열어 주세요." : "아직 맞춘 부품이 없어요."}</p>}
              </div>
            )}
          </section>
          <section aria-label="부품 도면" className={cn("min-h-0 flex-1 flex-col border-t lg:border-l lg:border-t-0",
            compare ? (part!.diagramId ? "flex border-t-2 border-t-primary/60" : "hidden") : cn("lg:flex", sheetOpen ? "flex" : "hidden"))}>
            {sheet
              ? <SheetPane key={sheet.id} all={all} sheet={sheet} url={sheetUrl} failed={sheetFailed} spots={spots} loading={spotsLoading} areas={areas} finding={finding}
                  chosen={part?.diagramId === sheet.id ? part : null} area={drawn} about={about} found={found} compare={compare} onBox={setFixed}
                  onChoose={(r, spot) => choose({ code: r.code, name: r.name, no: r.no, diagramId: sheet.id, spot })} onGo={(d) => goSheet(d)} onOther={() => { setSheet(null); setPart(null); setFixed(null); setFound(null); }} />
              : <SheetChooser all={all} books={books} chip={chip} onChip={setChip} recent={recent} onPick={goSheet}
                  onDirect={(code, name) => choose({ code: code.toUpperCase(), name, no: null, diagramId: null })} />}
          </section>
        </div>

        {compare && part && (
          <footer className="space-y-2 border-t bg-card px-3 py-2.5 shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.35)]">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{part.no && <span className="mr-1.5 tabular-nums">{part.no}번</span>}{part.name ?? "이름 없음"}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">{part.code}</p>
              </div>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="메모 (선택)" aria-label="메모" className="h-10 w-32 shrink-0 sm:w-64" />
            </div>
            {twin >= 0 && <p className="text-xs text-amber-700 dark:text-amber-300">이 사진 {twin + 1}번과 같은 부품이에요. 하나 더 표시하는 거면 그대로 저장하세요.</p>}
            <div className="grid grid-cols-3 gap-2 lg:ml-auto lg:w-[32rem]">
              <Button type="button" variant="ghost" className="h-12 border px-2" disabled={busy} onClick={again}>다시 고르기</Button>
              <Button type="button" variant="outline" className="h-12 px-2" disabled={busy || finding} onClick={() => save("추정")}><HelpCircle className="h-4 w-4" /> 아마 맞아요</Button>
              <Button type="button" className="h-12 px-2" disabled={busy || finding} onClick={() => save("확인함")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} 확실해요</Button>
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
            <MarkPair key={mark.id} mark={mark} photoUrl={url} sheet={byId.get(mark.diagram_id ?? "") ?? null} onOpen={() => recheck(mark)} />
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant={mark.status === "추정" ? "outline" : "default"} className="h-10" disabled={busy} onClick={() => recheck(mark)}><Scaling className="h-4 w-4" /> 크게 비교 · 고치기</Button>
              {mark.status === "추정"
                ? <Button type="button" size="sm" className="h-10" disabled={busy} onClick={() => setStatus(mark, "확인함")}><Check className="h-4 w-4" /> 확실해요</Button>
                : <Button type="button" size="sm" variant="outline" className="h-10" disabled={busy} onClick={() => setStatus(mark, "추정")}>추정으로 바꾸기</Button>}
              <Button type="button" size="sm" variant="outline" className="h-10" onClick={() => setDetail(mark)}>재고·위치</Button>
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

/** 저장한 표시 하나를 실물·도면 작은 그림 두 장으로. 네모 없이 점만 찍어 둔 것도 도면 그림은 찾아 보여 준다 */
function MarkPair({ mark, photoUrl, sheet, onOpen }: { mark: PhotoMark; photoUrl: string | null | undefined; sheet: Diagram | null; onOpen: () => void }) {
  const { data: url } = useDiagramImageUrl(sheet?.image_path ?? null);
  const { hotspots } = useHotspots(sheet?.id ?? null);
  const saved = sheetBoxOfMark(mark);
  const { areas, pending } = useSheetAreas(sheet && !saved ? sheet.id : null, url, hotspots);
  const drawn = saved ?? areaOfPart(hotspots, areas, { code: mark.part_code, no: mark.callout_no })?.area ?? null;
  const tile = { w: 16, h: 9 }, cls = "w-full rounded-lg border";
  return (
    <button type="button" onClick={onOpen} aria-label="실물 사진과 도면 크게 비교" className="grid w-full grid-cols-2 gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-md">
      <span className="relative">
        <AreaCrop url={photoUrl} area={boxOfMark(mark) ?? boxAround(mark, 14, 14)} frame={boxOfMark(mark) ? "border-primary" : undefined} most={12} tile={tile} className={cn(cls, "bg-muted")} />
        <PaneLabel small>실물</PaneLabel>
      </span>
      <span className="relative">
        {drawn ? <AreaCrop url={url} area={drawn} frame="border-primary" most={24} tile={tile} className={cn(cls, "bg-[hsl(var(--diagram-paper))]")} />
          : <span className={cn(cls, "flex aspect-video items-center justify-center border-dashed px-2 pt-5 text-center text-xs text-muted-foreground")}>{!sheet ? "도면 없이 번호로 적었어요" : pending ? "그림 찾는 중…" : "그림 자리를 아직 못 잡았어요"}</span>}
        <PaneLabel small>도면{mark.callout_no && ` · ${mark.callout_no}번`}</PaneLabel>
      </span>
    </button>
  );
}
