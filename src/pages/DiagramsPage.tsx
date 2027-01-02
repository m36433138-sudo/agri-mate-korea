import { confirmAction } from "@/components/ui/confirmAction";
import { SheetSize } from "@/components/diagrams/SheetSize";
import { useSheetCols } from "@/components/diagrams/sheetCols";
import { serialInRange } from "@/lib/diagramCatalog";
import { buildSeries, inBookOrder, inSeries, severalBooks } from "@/lib/diagramSeries";
import { CatalogInfo, CatalogTools, SeriesModels } from "@/components/diagrams/CatalogTools";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useDiagrams, useDiagramImageUrl, useDiagramPartSearch, useDiagramsById, useDiagramThumbUrls, isBundledDiagramImage, DIAGRAM_BUCKET, type Diagram } from "@/hooks/useDiagrams";
import DiagramViewer from "@/components/diagrams/DiagramViewer";
import { FastThumb, SlowThumb } from "@/components/diagrams/DiagramThumb";
import { Box, Cable, Camera, ChevronRight, FileUp, ImagePlus, Library, Loader2, Plus, Sparkles, Tag, Trash2 } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { brandOf, modelsOf, DIAGRAM_BRANDS, DIAGRAM_CATEGORIES, type DiagramCategory } from "@/lib/diagramModelGroup";
import { searchDiagrams } from "@/lib/diagramSearch";
import LabelPhotoDialog from "@/components/diagrams/LabelPhotoDialog";
import PhotoPartFinderDialog from "@/components/diagrams/PhotoPartFinderDialog";
import PdfDiagramImportDialog from "@/components/diagrams/PdfDiagramImportDialog";
import YanmarShelfDialog from "@/components/diagrams/YanmarShelfDialog";
import { CartButton } from "@/components/diagrams/PartOrderCartDialog";
import { ArchiveRestore, HardDrive } from "lucide-react";
import { toast as sonner } from "sonner";
import DiagramTrashDialog from "@/components/diagrams/DiagramTrashDialog";
import DiagramStorageDialog from "@/components/diagrams/DiagramStorageDialog";
import CartBar from "@/components/diagrams/CartBar";
import CommonParts from "@/components/diagrams/CommonParts";
import { cart, useCart } from "@/lib/partOrderCart";
import { FilterChips, PageHeader, SearchField, SectionTabs, Segmented } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { canvasJpeg, isAlreadyExists, thumbBlob, thumbPath } from "@/lib/diagramThumb";
import { usePhotoMarkCounts } from "@/components/diagrams/photoMarkData";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { useOpenParam } from "@/hooks/useOpenParam";
import { warm3d } from "@/components/model3d/lazy3d";
import { MENU_3D, openPath, shown3dOf } from "@/lib/models3d";
import { JdBoard } from "@/components/diagrams/JdBoard";
import { NOTE_BOOKS, bookOfModels, mainBook } from "@/lib/serviceNotes";
import { jdPlace, jdPlaceText, jdSheetName } from "@/lib/jdParts";
import { jd3dPath, jdBoard } from "@/lib/jdSections";
import { cn } from "@/lib/utils";

const NoteBoard = lazyWithRetry(() => import("@/components/serviceNotes/NoteBoard"));
const PhotoMatchDialog = lazyWithRetry(() => import("@/components/diagrams/PhotoMatchDialog"));
const PhotoUploadDialog = lazyWithRetry(() => import("@/components/diagrams/PhotoUploadDialog"));

/** 올릴 원본(최대 2400px)과, 도면이면 목록용 작은 미리보기를 같은 그림에서 만든다 */
async function compressImage(file: File, withThumb: boolean): Promise<{ blob: Blob; thumb: Blob | null }> {
  const img = await createImageBitmap(file);
  const MAX = 2400;
  const scale = Math.min(1, MAX / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const blob = await canvasJpeg(canvas, 0.85);
  const thumb = withThumb ? await thumbBlob(canvas, canvas.width, canvas.height).catch(() => null) : null;
  canvas.width = canvas.height = 0;
  return { blob, thumb };
}

function DiagramCard({ diagram, big, bookNo, place, match, thumb, marks, onClick, onDelete }: {
  diagram: Diagram;
  /** 휴대폰에서 한 줄에 한두 개일 때 글씨도 크게 */
  big?: boolean;
  /** 검색에서 나온 존디어 도면: 어느 부위의 것인지 */
  place?: string;
  /** 같은 모델의 책이 여러 권일 때만 책 번호를 보인다 */
  bookNo: boolean;
  /** 사진에 표시한 부품 수 [전체, 확인함] */
  marks?: [number, number];
  thumb?: string | null;
  match?: { codes: string[]; count: number };
  onClick: () => void;
  /** 지울 권한이 있을 때만 (휴지통으로 옮긴다) */
  onDelete?: () => void;
}) {
  // 사진은 작은 미리보기가 있으면 그것만, 없는 예전 사진은 원본을 받는다
  const [thumbBad, setThumbBad] = useState(false);
  const small = diagram.kind === "photo" && !thumbBad && !isBundledDiagramImage(diagram.image_path) ? thumb : null;
  const { data: full } = useDiagramImageUrl(diagram.kind === "photo" && small === null ? diagram.image_path : null);
  const url = small || full;
  const sub = big ? "text-xs" : "text-[10px] sm:text-xs";
  return (
    <div className="diagram-card rounded-lg sm:rounded-xl overflow-hidden bg-card/60 sm:bg-card sm:border hover:border-primary/60 transition-colors cursor-pointer group relative">
      <Button variant="ghost" onClick={onClick} aria-label={`${diagram.title} 열기`}
        className="block h-auto w-full rounded-none p-0 text-left whitespace-normal hover:bg-transparent">
        {diagram.kind !== "photo" ? (
          thumb ? <FastThumb thumb={thumb} diagram={diagram} /> : thumb === null ? <SlowThumb diagram={diagram} /> : <Skeleton className="w-full aspect-square" />
        ) : url ? (
          <img src={url} alt={diagram.title} loading="lazy" onError={() => { if (small) setThumbBad(true); }} className="w-full object-cover aspect-[4/3]" />
        ) : (
          <Skeleton className={`w-full ${diagram.kind === "photo" ? "aspect-[4/3]" : "aspect-square"}`} />
        )}
        <div className={cn("px-1.5 py-1 sm:p-3", big && "px-2 py-1.5")}>
          {diagram.kind === "diagram" && <CatalogInfo book={diagram} plain={!bookNo} />}
          <p className={cn("font-medium sm:font-semibold line-clamp-2 sm:min-h-10 leading-tight sm:text-sm", big ? "text-sm" : "text-[11px]")} title={diagram.title}>{jdSheetName(diagram) ?? diagram.title}</p>
          {diagram.model_name && (
            <p className={cn(sub, "text-muted-foreground truncate")}>{diagram.model_name}</p>
          )}
          {place && <p className={cn(sub, "text-muted-foreground truncate")}>{place}</p>}
          {marks && (
            <p className={cn(sub, "text-primary truncate")}>부품 {marks[0]}개{marks[1] > 0 ? ` · 확인 ${marks[1]}` : ""}</p>
          )}
          {match && match.codes.length > 0 && (
            <p className={cn(sub, "text-primary truncate")} title={match.codes.join(", ")}>
              부품번호 {match.codes[0]}
              {match.count > 1 ? ` 외 ${match.count - 1}건` : ""}
            </p>
          )}
        </div>
      </Button>
      {/* 큰 화면에서 마우스를 올렸을 때만 보이고 눌린다 (휴대폰에서 안 보이는 버튼이 잘못 눌리지 않게). 휴대폰은 도면을 열어 「휴지통으로」 */}
      {onDelete && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${diagram.title} 휴지통으로`}
          title="휴지통으로"
          className="absolute top-2 right-2 h-7 w-7 bg-background/70 backdrop-blur hidden md:flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      )}
    </div>
  );
}

const PAGE_SIZE = 60;

/** 탭·기종·검색어를 이 창에서 기억해 다른 메뉴에 다녀와도 그대로 */
function useSessionState<T>(key: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try { const raw = sessionStorage.getItem(key); return raw == null ? init : (JSON.parse(raw) as T); } catch { return init; }
  });
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장 공간 없음 */ } }, [key, v]);
  return [v, setV] as const;
}

function scrollers(): (HTMLElement | Window)[] {
  const main = document.querySelector("main");
  return main ? [main, window] : [window];
}
function readScroll() {
  return scrollers().map((el) => (el === window ? window.scrollY : (el as HTMLElement).scrollTop));
}
function writeScroll(pos: number[]) {
  scrollers().forEach((el, i) => el.scrollTo({ top: pos[i] ?? 0 }));
}

export default function DiagramsPage() {
  const { toast } = useToast();
  const { diagrams, isLoading, addDiagram, deleteDiagram } = useDiagrams();
  // 열린 도면은 주소(?d=)에 남겨 핸드폰 뒤로가기로 닫히고, 목록은 그대로 둔 채 보던 자리로 돌아온다
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const diagramById = useMemo(() => new globalThis.Map(diagrams.map((d) => [d.id, d])), [diagrams]);
  const openIds = (params.get("d") ?? "").split(",").filter(Boolean);
  // 다른 화면에서 도면 한 장으로 바로 들어오면 목록을 기다리지 않고 그 도면부터 연다
  const { diagrams: oneOff, isLoading: directLoading } = useDiagramsById(openIds.filter((id) => !diagramById.has(id)));
  const findDiagram = (id: string) => diagramById.get(id) ?? oneOff.find((d) => d.id === id);
  const opening = openIds.length > 0 && !findDiagram(openIds[openIds.length - 1]) && (isLoading || directLoading);
  const selected = opening ? null : openIds.map(findDiagram).filter(Boolean).pop() ?? null;
  const initialPart = params.get("p");
  const checkedParam = params.get("check");
  const listScroll = useRef<number[] | null>(null);
  // 「배선·정비」 탭은 도면 목록 대신 정비 자료를 보여 준다. 도면 쪽 고르기(기종 …)는 그대로 남아 있다
  const [tab, setKindTab] = useSessionState<"photo" | "diagram" | "notes">("diagrams.kind", "photo");
  const kindTab = tab === "photo" ? "photo" : "diagram", onNotes = tab === "notes";
  const [noteBook, setNoteBook] = useSessionState("diagrams.noteBook", "");
  const [seriesKey, setSeriesKey] = useSessionState("diagrams.series", "전체");
  const [choiceKey, setChoiceKey] = useSessionState("diagrams.choice", "");
  const [category, setCategory] = useSessionState<DiagramCategory | "전체">("diagrams.category", "전체");
  const [brand, setBrand] = useSessionState("diagrams.brand", "전체");
  const [kind, setKind] = useState<"photo" | "diagram">("photo");
  // 지금 탭(사진/도면)의 자료를 이름이 거의 같은 기종끼리 묶고(YR8D·YR8DA·YR8DAG), 도면은 책이 나온 순서로 세운다
  const { allSeries, sheets, bookNo } = useMemo(() => {
    const own = diagrams.filter((d) => d.kind === kindTab);
    const allSeries = buildSeries(own);
    return { allSeries, sheets: kindTab === "diagram" ? inBookOrder(own, allSeries) : own, bookNo: severalBooks(allSeries) };
  }, [diagrams, kindTab]);
  // 등록된 제조사·분류만 버튼으로 (얀마 먼저)
  const brands = useMemo(() => [...new Set(allSeries.map((s) => s.brand))], [allSeries]);
  const categoriesOf = (b: string) => DIAGRAM_CATEGORIES.filter((c) => allSeries.some((s) => (b === "전체" || s.brand === b) && s.categories.includes(c)));
  const categories = categoriesOf(brand);
  const seriesList = useMemo(() => allSeries.filter((s) => (brand === "전체" || s.brand === brand) && (category === "전체" || s.categories.includes(category))), [allSeries, brand, category]);
  const series = seriesList.find((s) => s.key === seriesKey) ?? null;
  const models3d = shown3dOf(series?.models ?? []);
  // 「3D로 찾기」가 보이면 첫 모형을 미리 받아 둔다: 누르면 바로 뜨게
  const first3d = models3d[0] && openPath(models3d[0]);
  useEffect(() => { if (first3d) warm3d(first3d); }, [first3d]);
  /** 고른 기종의 정비 책 (없으면 「배선·정비」 카드를 안 보인다) */
  const seriesBook = kindTab === "diagram" && series ? bookOfModels(series.models) : null;
  const openNotes = (book: string | null) => { if (book && NOTE_BOOKS[book]) setNoteBook(mainBook(book)); setKindTab("notes"); };
  const choice = (series && series.choices.length > 1 && series.choices.find((c) => c.key === choiceKey)) || null;
  /** 사진 올리기·사진으로 찾기 창에 미리 골라 줄 기종 */
  const oneModel = choice?.model ?? (series?.models.length === 1 ? series.models[0] : "전체");
  const [serial, setSerial] = useState("");
  const pickSeries = (key: string) => { setSeriesKey(key); setChoiceKey(""); setSerial(""); };
  const pickCategory = (c: DiagramCategory | "전체") => { setCategory(c); pickSeries("전체"); };
  const pickBrand = (b: string) => { setBrand(b); pickCategory(category !== "전체" && categoriesOf(b).includes(category) ? category : "전체"); };
  const [term, setTerm] = useSessionState("diagrams.term", "");
  const { hits: partHits, pending: partPending } = useDiagramPartSearch(term);
  const books = useMemo(() => !series ? sheets : sheets.filter((d) => inSeries(d, series, choice)), [sheets, series, choice]);
  const matches = useMemo(
    () => searchDiagrams(books, term, partHits, { kind: kindTab, model: "전체", category, brand }),
    [books, term, partHits, kindTab, category, brand],
  );
  // 존디어 책은 한 권이 1,400~1,900장이고 이름이 영어라, 부위 그림(엔진, 미션 …)에서 골라 들어간다. 자리는 주소(?sec=)에 남겨 뒤로가기가 한 단계 위로
  const sec = params.get("sec"), looking = !!term.trim() || !!serial.trim();
  const board = useMemo(() => (kindTab === "diagram" && series?.brand === "존디어" ? jdBoard(books) : null), [kindTab, series, books]);
  const place = useMemo(() => (board && !looking ? jdPlace(board, sec) : null), [board, looking, sec]);
  const goSec = (next: string | null, replace = false) => {
    const q = new URLSearchParams(params);
    if (next) q.set("sec", next); else q.delete("sec");
    setParams(q, { replace, state: { direct: false } });
  };
  const results = useMemo(() => {
    if (place) { const own = new Set(place.sheets?.map((d) => d.id)); return matches.filter(({ diagram: d }) => own.has(d.id)); }
    return !serial.trim() ? matches : matches.filter(({ diagram: d }) => serialInRange(serial, d));
  }, [matches, serial, place]);
  const hasRanges = useMemo(() => kindTab === "diagram" && books.some((d) => !!d.serial_start && (brand === "전체" || brandOf(d.manufacturer) === brand)), [books, brand, kindTab]);
  // 도면이 수천 장이라 한 번에 다 그리면 핸드폰이 멈춘다 → 60장씩 보여주고 내려가면 더 그린다
  const [shown, setShown] = useSessionState("diagrams.shown", PAGE_SIZE);
  const filterKey = `${term}|${kindTab}|${seriesKey}|${choiceKey}|${category}|${brand}|${serial}|${place ? sec : ""}`;
  const prevFilter = useRef(filterKey);
  useEffect(() => {
    if (prevFilter.current !== filterKey) { prevFilter.current = filterKey; setShown(PAGE_SIZE); }
  }, [filterKey, setShown]);
  // 보이는 카드와 바로 다음 60장의 미리보기만 받는다
  const thumbPaths = useMemo(() => results.slice(0, shown + PAGE_SIZE).map((r) => r.diagram.image_path).filter((p) => !isBundledDiagramImage(p)), [results, shown]);
  const thumbOf = useDiagramThumbUrls(thumbPaths);
  const size = useSheetCols(), gridRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = moreRef.current;
    if (!el || shown >= results.length) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) setShown((n) => n + PAGE_SIZE); },
      { rootMargin: "600px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, results.length]);

  // 부위를 골라 들어가면 그 판의 처음부터 보이게 (아래쪽 그림을 눌렀으면 화면이 내려가 있다)
  // 자주 나가는 부품: 고른 기종의 책에서 많이 나간 순서로 (거래 원장 + 사용설명서)
  const [way, setWay] = useState<"sheet" | "common">("sheet"), basket = useCart();
  const common = kindTab === "diagram" && !!series && way === "common";
  const commonModels = useMemo(() => (series ? [...new Set(books.map((d) => d.model_name).filter((m): m is string => !!m))] : []), [series, books]);
  const boardRef = useRef<HTMLDivElement | null>(null), lastSec = useRef(sec);
  useEffect(() => {
    if (lastSec.current === sec) return;
    lastSec.current = sec;
    if (boardRef.current && boardRef.current.getBoundingClientRect().top < 60) boardRef.current.scrollIntoView({ block: "start" });
  }, [sec]);

  const openDiagram = (d: Diagram, code?: string) => {
    listScroll.current = readScroll();
    const next = new URLSearchParams(params);
    next.set("d", d.id);
    if (code) next.set("p", code); else next.delete("p");
    next.delete("check");
    next.delete("match");
    setParams(next);
  };
  const pushDiagram = (d: Diagram) => {
    const next = new URLSearchParams(params);
    next.set("d", [...openIds, d.id].join(","));
    next.delete("p");
    next.delete("check");
    next.delete("match");
    setParams(next);
  };
  // 주소로 바로 들어온 도면인지 (이전·다음으로 바꿔 끼워도 그 사실은 이어 간다)
  const direct = location.key === "default" || (location.state as { direct?: boolean } | null)?.direct === true;
  /** 같은 책의 이전·다음·목록: 지금 도면을 바꿔 끼운다 (뒤로가기 한 번이면 목록으로) */
  const replaceDiagram = (d: Diagram) => {
    const next = new URLSearchParams(params);
    next.set("d", [...openIds.slice(0, -1), d.id].join(","));
    next.delete("p");
    next.delete("check");
    next.delete("match");
    setParams(next, { replace: true, state: { direct } });
  };
  const closeDiagram = () => {
    // 앱 안에서 연 경우엔 진짜 뒤로가기(수리이력에서 왔으면 수리이력으로), 주소로 바로 들어온 경우엔 목록으로
    if (!direct) { navigate(-1); return; }
    const next = new URLSearchParams(params);
    const rest = openIds.slice(0, -1);
    if (rest.length) next.set("d", rest.join(",")); else next.delete("d");
    next.delete("p");
    next.delete("check");
    next.delete("match");
    setParams(next, { replace: true });
  };
  // 사진 ↔ 도면 맞추기도 주소(?match=1)에 남겨 휴대폰 뒤로가기로 닫힌다
  const openMatch = () => {
    const next = new URLSearchParams(params);
    next.set("match", "1");
    setParams(next, { state: { direct: false } });
  };
  const closeMatch = () => {
    if (!direct) { navigate(-1); return; }
    const next = new URLSearchParams(params);
    next.delete("match");
    setParams(next, { replace: true, state: { direct } });
  };
  const matchPhoto = (d: Diagram) => {
    const next = new URLSearchParams(params);
    next.set("d", [...openIds.slice(0, -1), d.id].join(","));
    next.delete("p");
    setParams(next, { replace: true, state: { direct } });
  };
  const selectedId = selected?.id ?? null;
  useLayoutEffect(() => {
    if (selectedId) { writeScroll([0, 0]); return; }
    if (listScroll.current) {
      const pos = listScroll.current;
      // 목록이 다시 보이는 즉시, 그리고 한 박자 뒤(썸네일 자리 잡은 뒤) 한 번 더 맞춘다
      // 썸네일·카드가 다 그려질 때까지 키가 모자라 덜 내려갈 수 있어, 맞을 때까지 잠깐(최대 1.5초) 다시 맞춘다
      let tries = 0;
      let raf = 0;
      const fix = () => {
        writeScroll(pos);
        const now = readScroll();
        const ok = pos.every((v, i) => Math.abs((now[i] ?? 0) - v) < 4);
        if (!ok && tries++ < 90) raf = requestAnimationFrame(fix);
      };
      fix();
      const stop = () => { tries = 999; };
      window.addEventListener("wheel", stop, { once: true, passive: true });
      window.addEventListener("touchstart", stop, { once: true, passive: true });
      return () => { cancelAnimationFrame(raf); window.removeEventListener("wheel", stop); window.removeEventListener("touchstart", stop); };
    }
  }, [selectedId]);

  const { isAdmin, hasPermission } = useUserRole();
  const qc = useQueryClient();
  // 도면 올리기·영역 편집은 「부품 도면 등록·편집」, 지우기는 「부품 도면 지우기」 권한 (관리자는 모두)
  const canManage = hasPermission("manage_diagrams");
  const canDelete = hasPermission("delete_diagrams");
  const [trashOpen, setTrashOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const trashDiagram = async (d: Diagram, after?: () => void) => {
    if (!(await confirmAction(`「${d.title}」을(를) 휴지통으로 옮길까요?\n휴지통에서 부품 상자까지 그대로 되살릴 수 있어요.`, "discard"))) return;
    deleteDiagram.mutate(d, {
      onSuccess: (trashId) => {
        after?.();
        sonner.success(`「${d.title}」을(를) 휴지통으로 옮겼어요`, {
          action: { label: "되살리기", onClick: () => {
            void (supabase as any).rpc("restore_diagram", { p_trash: trashId }).then(({ error }: { error: { message: string } | null }) => {
              if (error) sonner.error(error.message);
              else { sonner.success("되살렸어요"); qc.invalidateQueries({ queryKey: ["diagrams"] }); qc.invalidateQueries({ queryKey: ["diagram-trash"] }); }
            });
          } },
        });
      },
      onError: (e: any) => toast({ title: "지우지 못했어요", description: e.message, variant: "destructive" }),
    });
  };
  const [labelOpen, setLabelOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const counts = usePhotoMarkCounts(kindTab === "photo" || photosOpen);
  // 업무 길잡이 「시작」: /diagrams?addphoto=1
  useOpenParam("addphoto", canManage, () => { setKindTab("photo"); setPhotosOpen(true); });
  useOpenParam("photos", true, () => setKindTab("photo"));
  // 업무 길잡이 「배선·회로를 찾아요」: /diagrams?notes=yh6140 (책을 모르면 1)
  useOpenParam("notes", true, openNotes);
  const photosUp = (ids: string[]) => {
    qc.invalidateQueries({ queryKey: ["diagrams"] });
    if (!ids.length) return;
    setPhotosOpen(false);
    const next = new URLSearchParams(params);
    next.set("d", ids[0]);
    next.set("match", "1");
    setParams(next, { state: { direct: false } });
  };
  const [finderOpen, setFinderOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(false);
  const yanmarChips = useMemo(() => [...new Set(diagrams.filter((d) => d.kind === "diagram" && brandOf(d.manufacturer) === "얀마").flatMap((d) => modelsOf(d.model_name)))], [diagrams]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [modelName, setModelName] = useState("");
  const [maker, setMaker] = useState("얀마");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const pickFile = (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    setFile(f);
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(f);
    });
  };

  const handleUpload = async () => {
    if (!file || !title.trim()) return;
    setSaving(true);
    try {
      const { blob, thumb } = await compressImage(file, kind !== "photo");
      const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const { error: upErr } = await supabase.storage
        .from(DIAGRAM_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      if (thumb) {
        const { error: tErr } = await supabase.storage.from(DIAGRAM_BUCKET).upload(thumbPath(path), thumb, { contentType: "image/jpeg" });
        if (tErr && !isAlreadyExists(tErr)) console.warn("미리보기 저장 실패 (도면은 등록됨)", tErr);
      }
      await addDiagram.mutateAsync({
        title: title.trim(),
        model_name: modelName.trim() || undefined,
        notes: notes.trim() || undefined,
        image_path: path,
        kind,
        manufacturer: maker.trim() || "얀마",
      });
      toast({ title: "도면이 등록되었습니다." });
      setUploadOpen(false);
      setTitle(""); setModelName(""); setNotes(""); setFile(null);
      setPreview((prev) => { if (prev) URL.revokeObjectURL(prev); return null; });
    } catch (e: any) {
      toast({ title: "등록 실패", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const viewer = selected ? (
    <DiagramViewer
      key={selected.id}
      diagram={selected}
      allDiagrams={diagrams}
      initialPartCode={initialPart}
      checkedCodes={checkedParam ? checkedParam.split(",").filter(Boolean) : undefined}
      onBack={closeDiagram}
      onOpenDiagram={pushDiagram}
      onNavigate={replaceDiagram}
      onTrash={canDelete ? () => trashDiagram(selected, closeDiagram) : undefined}
      onMatch={canManage ? openMatch : undefined}
      onModel={(path) => navigate(path)}
    />
  ) : opening ? (
    <div className="space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="w-full aspect-[4/3] rounded-xl" /></div>
  ) : null;

  return (
    <>
    {viewer}
    {canManage && selected?.kind === "photo" && params.get("match") === "1" && (
      <Suspense fallback={null}>
        <PhotoMatchDialog photo={selected} all={diagrams} onClose={closeMatch} onPhoto={matchPhoto}
          onOpenDiagram={(id) => { const d = findDiagram(id); if (d) pushDiagram(d); }} />
      </Suspense>
    )}
    <div className={viewer ? "hidden" : undefined}>
      <PageHeader title="부품 도면" className="mb-4" actions={<>
        <Button variant="outline" className="h-11 rounded-xl bg-card" onClick={() => setFinderOpen(true)}>
          <Sparkles className="h-4 w-4" /> 사진으로 찾기
        </Button>
        <CartButton className="h-11 rounded-xl bg-card" />
        {canManage && !onNotes && (kindTab === "photo" ? (
          <Button className="h-11 rounded-xl sm:px-5" onClick={() => setPhotosOpen(true)}>
            <ImagePlus className="h-4 w-4" /> 사진 올리기
          </Button>
        ) : (
          <Button className="h-11 rounded-xl px-5 hidden sm:inline-flex" onClick={() => setUploadOpen(true)}>
            <Plus className="h-4 w-4" /> 도면 등록
          </Button>
        ))}
        <MoreMenu label="도면 관리" actions={[
          canManage && { label: "도면 등록", icon: Plus, onSelect: () => setUploadOpen(true), phoneOnly: kindTab === "diagram" },
          canManage && kindTab === "diagram" && { label: "실물 사진 올리기", icon: ImagePlus, onSelect: () => setPhotosOpen(true) },
          { label: "라벨 사진 등록", icon: Tag, onSelect: () => setLabelOpen(true) },
          isAdmin && { label: "PDF 자동 등록", icon: FileUp, onSelect: () => setPdfOpen(true) },
          ...(series?.brand === "존디어" ? [] : models3d.length ? models3d : MENU_3D).map((m) => ({ label: `${m.title} 3D (${m.label ?? m.model})`, icon: Box, onSelect: () => navigate(openPath(m, choice?.model)) })),
          ...(series && series.brand !== "존디어" ? [] : [{ label: "트랙터 3D (존디어)", icon: Box, onSelect: () => navigate(jd3dPath(series ? books[0] : undefined, sec)) }]),
          { label: "얀마 책 목록", icon: Library, onSelect: () => setShelfOpen(true) },
          isAdmin && { label: "저장 공간", icon: HardDrive, onSelect: () => setStorageOpen(true) },
          canDelete && { label: "도면 휴지통", icon: ArchiveRestore, onSelect: () => setTrashOpen(true) },
        ]} />
      </>} />

      <SectionTabs<"photo" | "diagram" | "notes"> className="mb-4" label="도면 종류" value={tab}
        onChange={(v) => { if (v === "notes") { openNotes(seriesBook); return; } setKindTab(v); if (!onNotes || v !== kindTab) { setBrand("전체"); pickCategory("전체"); } }}
        options={[{ value: "diagram", label: "부품 도면" }, { value: "notes", label: "배선·정비" }, { value: "photo", label: "기계 사진" }]} />

      {onNotes ? (
        <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
          <NoteBoard book={NOTE_BOOKS[noteBook] ? mainBook(noteBook) : "yh6115"} onBook={setNoteBook} diagrams={diagrams} onOpen={openDiagram} />
        </Suspense>
      ) : <>
      <SearchField className="mb-3" value={term} onChange={setTerm} placeholder="부품번호 · 도면 번호 · 기종 · 도면명 (예: 129978-01331, 341, 예취부)" />

      {term.trim() && (
        <p className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
          {partPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          「{term.trim()}」 도면 {results.length}개
          {partPending ? " · 부품번호 검색 중" : ""}
        </p>
      )}

      <div className="mb-3 space-y-2">
        {brands.length > 1 && (
          <FilterChips label="제조사" value={brand} onChange={pickBrand}
            options={[{ value: "전체", label: "모든 제조사" }, ...brands.map((b) => ({ value: b, label: b }))]} />
        )}
        {(categories.length > 1 || category !== "전체") && (
          <FilterChips<DiagramCategory | "전체"> label="분류" value={category} onChange={pickCategory}
            options={[{ value: "전체", label: "모든 분류" }, ...categories.map((c) => ({ value: c, label: c }))]} />
        )}
        {seriesList.length > 1 && (
          <FilterChips wrap label="기종" value={series?.key ?? "전체"} onChange={pickSeries}
            options={[{ value: "전체", label: "모든 기종" }, ...seriesList.map((s) => ({ value: s.key, label: s.label }))]} />
        )}
        {series && <SeriesModels series={series} value={choice?.key ?? ""} onChange={(k) => { setChoiceKey(k); setSerial(""); }} />}
        {kindTab === "diagram" && series && <Segmented<"sheet" | "common"> label="찾는 방법" className="w-full sm:w-fit [&>button]:flex-1 sm:[&>button]:px-6" value={way} onChange={setWay} options={[{ value: "sheet", label: "도면" }, { value: "common", label: "자주 나가는 부품" }]} />}
      </div>

      {kindTab === "diagram" && models3d.length > 0 && !term.trim() && (
        <div className="mb-3 overflow-hidden rounded-xl border bg-card">
          <p className="flex items-center gap-2 px-4 pt-3 text-sm font-semibold"><Box className="h-5 w-5 shrink-0 text-primary" /> 3D로 찾기 <span className="font-normal text-muted-foreground">(시험 · {choice && openPath(models3d[0], choice.model) !== openPath(models3d[0]) ? choice.model : models3d[0].label ?? models3d[0].model} 기준)</span></p>
          <div className="flex flex-wrap gap-2 p-3 pt-2">
            {models3d.map((m, i) => <Button key={m.id} type="button" variant={i ? "outline" : "default"} className={cn("h-11 flex-1", !i && "min-w-full sm:min-w-0")} onClick={() => navigate(openPath(m, choice?.model))}>{m.short}</Button>)}
          </div>
        </div>
      )}

      {seriesBook && !term.trim() && (
        <button type="button" onClick={() => openNotes(seriesBook)} className="mb-3 flex min-h-[3.25rem] w-full items-center gap-2.5 rounded-xl border bg-card px-4 py-2.5 text-left hover:border-primary/60">
          <Cable className="h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 text-sm font-semibold">배선·정비 자료 <span className="font-normal text-muted-foreground">선 색·퓨즈·유압·점검값</span></span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      )}

      {kindTab === "photo" && counts && counts.parts > 0 && (
        <p className="mb-3 text-xs text-muted-foreground">사진으로 찾을 수 있는 부품 <b className="text-foreground">{counts.parts.toLocaleString("ko-KR")}가지</b> · 그중 확인한 것 {counts.sure.toLocaleString("ko-KR")}가지</p>
      )}

      {kindTab === "diagram" && <CatalogTools serial={serial} onSerial={setSerial} hasRanges={hasRanges}
        deere={brand === "존디어" || series?.brand === "존디어"} />}

      {kindTab === "diagram" && brand === "존디어" && !series && !term.trim() && (
        <p className="mb-3 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2.5 text-sm">기종을 고르면 엔진 · 미션 · 뒤차축처럼 <b>부위 그림</b>으로 찾을 수 있어요.</p>
      )}
      {!common && board && place && (
        <div ref={boardRef} className="mb-3 scroll-mt-20">
          <JdBoard board={board} place={place} onGo={goSec} wide on3d={() => navigate(jd3dPath(books[0], sec))} />
        </div>
      )}

      {common ? (
        <CommonParts models={commonModels} term={term} sheetOf={findDiagram} have={(c) => basket.find((x) => x.partCode === c)?.qty ?? 0}
          onAdd={(p, c) => cart.add({ partCode: c, partName: p.name || p.book_name || "", qty: 1, model: choice?.label ?? series?.label })}
          onOpen={(p) => { const d = findDiagram(p.diagram_id); if (d) openDiagram(d, p.code); }} />
      ) : isLoading ? (
        <div className="grid gap-1.5 sm:gap-3" style={size.style}>
          {[1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[3/4] rounded-xl" />)}
        </div>
      ) : results.length === 0 && partPending ? (
        <p className="text-sm text-muted-foreground border rounded-xl p-8 text-center flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> 부품번호를 찾는 중…
        </p>
      ) : place && !place.sheets ? null : results.length === 0 ? (
        <p className="text-sm text-muted-foreground border rounded-xl p-8 text-center">
          {serial.trim() ? "일치하는 도면집이 없어요. 제조번호와 검색 조건을 확인해 주세요." : term.trim()
            ? `「${term.trim()}」에 해당하는 도면이 없습니다. 부품번호는 하이픈을 빼고 적어도 찾습니다.`
            : category !== "전체"
              ? `${category} ${kindTab === "photo" ? "사진" : "도면"}은 아직 등록되지 않았습니다.`
            : kindTab === "photo"
              ? "등록된 기계 사진이 없습니다. 「사진 올리기」로 여러 장을 한꺼번에 올릴 수 있어요."
              : "등록된 도면이 없습니다. 「도면 등록」을 눌러 부품 배치도를 올려 주세요."}
        </p>
      ) : (
        <>
        <SheetSize grid={gridRef} />
        <div ref={gridRef} className="grid gap-1.5 sm:gap-3" style={size.style}>
          {results.slice(0, shown).map((r) => (
            <DiagramCard
              key={r.diagram.id}
              diagram={r.diagram}
              big={size.big}
              bookNo={bookNo(r.diagram)}
              place={looking ? jdPlaceText(r.diagram) : undefined}
              thumb={thumbOf(r.diagram.image_path)}
              marks={r.diagram.kind === "photo" ? counts?.photos[r.diagram.id] : undefined}
              match={r.partCount > 0 ? { codes: r.partCodes, count: r.partCount } : undefined}
              onClick={() => openDiagram(r.diagram, r.partCodes[0])}
              onDelete={canDelete ? () => trashDiagram(r.diagram) : undefined}
            />
          ))}
          {shown < results.length && <div ref={moreRef} className="col-span-full h-10" aria-hidden />}
        </div>
        </>
      )}

      </>}

      {/* 도면 등록 다이얼로그 */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>도면 등록</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Tabs value={kind} onValueChange={(v) => setKind(v as "photo" | "diagram")}>
              <TabsList className="grid grid-cols-2 w-full">
                <TabsTrigger value="photo">기계 사진</TabsTrigger>
                <TabsTrigger value="diagram">부품 도면</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input placeholder={kind === "photo" ? "사진 이름 (예: YH1150 좌측면)" : "도면 이름 (예: HV2200 헤머 벨트 배치도)"} value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input placeholder="기종 (선택, 예: HV2200)" value={modelName} onChange={(e) => setModelName(e.target.value)} />
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="제조사">
              {DIAGRAM_BRANDS.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={maker === b} onClick={() => setMaker(b)}
                  className={`text-xs px-2.5 py-1 rounded-full border ${maker === b ? "border-primary text-primary bg-primary/10" : "text-muted-foreground"}`}>{b}</button>
              ))}
            </div>
            <Textarea placeholder="메모 (선택)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />

            {preview ? (
              <div className="relative">
                <img src={preview} alt="" className="w-full max-h-56 object-contain rounded-lg border bg-muted/30" />
                <button
                  className="absolute -top-1.5 -right-1.5 bg-destructive text-destructive-foreground rounded-full p-1"
                  onClick={() => {
                    URL.revokeObjectURL(preview);
                    setPreview(null);
                    setFile(null);
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => cameraRef.current?.click()}>
                  <Camera className="h-4 w-4" /> 촬영
                </Button>
                <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => galleryRef.current?.click()}>
                  <ImagePlus className="h-4 w-4" /> 갤러리
                </Button>
              </div>
            )}
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => { pickFile(e.target.files); e.target.value = ""; }}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => { pickFile(e.target.files); e.target.value = ""; }}
            />

            <Button
              className="w-full"
              disabled={!file || !title.trim() || saving}
              onClick={handleUpload}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              등록
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {photosOpen && (
        <Suspense fallback={null}>
          <PhotoUploadDialog open onOpenChange={setPhotosOpen} diagrams={diagrams} defaultModel={oneModel} onUploaded={photosUp} />
        </Suspense>
      )}
      {common && <CartBar />}
      <LabelPhotoDialog open={labelOpen} onOpenChange={setLabelOpen} />
      <PhotoPartFinderDialog open={finderOpen} onOpenChange={setFinderOpen} diagrams={diagrams} defaultModel={oneModel} onOpen={openDiagram} />
      {canDelete && <DiagramTrashDialog open={trashOpen} onOpenChange={setTrashOpen} isAdmin={isAdmin} />}
      {isAdmin && <DiagramStorageDialog open={storageOpen} onOpenChange={setStorageOpen} />}
      <YanmarShelfDialog open={shelfOpen} onOpenChange={setShelfOpen} chips={yanmarChips} canManage={canManage}
        onImport={isAdmin ? () => { setShelfOpen(false); setPdfOpen(true); } : undefined} />
      {isAdmin && <PdfDiagramImportDialog open={pdfOpen} onOpenChange={setPdfOpen} modelNames={diagrams.map((d) => d.model_name)} />}
    </div>
    </>
  );
}
