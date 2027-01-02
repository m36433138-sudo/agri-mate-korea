import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useDiagramImageUrl, useHotspots, type Diagram, type DiagramHotspot } from "@/hooks/useDiagrams";
import { DiagramBookNav, useDiagramBook } from "@/components/diagrams/DiagramBookNav";
import { LinkedSheets, MarkDots, MarkList } from "@/components/diagrams/PhotoMarks";
import { usePartPhotos, usePhotoMarks } from "@/components/diagrams/photoMarkData";
import { PartPhotoDialog, PartPhotoStrip, PhotoBadge } from "@/components/diagrams/PartPhotos";
import { partPhotos, photoKey, spotsOfPart, type PhotoMark } from "@/lib/photoMatch";
import PartCodeAutocomplete from "@/components/PartCodeAutocomplete";
import PartDetailSheet from "@/components/diagrams/PartDetailSheet";
import { SheetTapView } from "@/components/diagrams/SheetTapView";
import { ArrowLeft, Pencil, Check, Trash2, MousePointerClick, Link2, ZoomIn, ZoomOut, CheckSquare, Printer, Copy, MapPin, FilePlus2, Plus, Crosshair, Box } from "lucide-react";
import PartsStockList from "@/components/diagrams/PartsStockList";
import { CartButton } from "@/components/diagrams/PartOrderCartDialog";
import { cart, useCart } from "@/lib/partOrderCart";
import CalloutAutoFind from "@/components/diagrams/CalloutAutoFind";
import { changes, relatedRows, usageNote, type CatalogRow } from "@/lib/yanmarCatalog";
import { CatalogInfo } from "./CatalogTools";
import { brandOf, canonicalModelName } from "@/lib/diagramModelGroup";
import { printCheckedDiagram } from "@/lib/printDiagram";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isRevisionCallout } from "@/lib/partCodes";
import { placePath } from "@/lib/models3d";
import { placesOfSheet } from "@/lib/servicePlaces";
import ServiceNotes, { NotesJump } from "@/components/serviceNotes/ServiceNotes";
import { useUserRole } from "@/hooks/useUserRole";

type Rect = { x: number; y: number; w: number; h: number };

type Props = {
  diagram: Diagram;
  onBack: () => void;
  allDiagrams?: Diagram[];
  onOpenDiagram?: (d: Diagram) => void;
  /** 검색으로 열었을 때 바로 펼칠 부품번호 */
  initialPartCode?: string | null;
  /** 수리이력에서 열었을 때 미리 체크해 둘 부품번호(수리에 들어간 부품) */
  checkedCodes?: string[];
  /** 견적 작성처럼 부품을 골라 담을 때: 부품을 누르면 상세 대신 이 함수로 넘긴다 */
  onPickParts?: (parts: PickedPart[]) => void;
  /** 담는 곳 이름 (예: 견적, 수리 부품) */
  pickTarget?: string;
  /** 지울 권한이 있을 때만: 이 도면을 휴지통으로 */
  onTrash?: () => void;
  /** 같은 책의 이전·다음·목록으로 옮겨 갈 때 (없으면 onOpenDiagram) — 지금 도면을 바꿔 끼운다 */
  onNavigate?: (d: Diagram) => void;
  /** 기계 사진: 「도면과 맞추기」 화면 열기 (올릴 권한이 있을 때만) */
  onMatch?: () => void;
  /** 이 도면을 3D 모형으로 볼 수 있을 때 그 화면으로 */
  onModel?: (path: string) => void;
};

export type PickedPart = { code: string; name: string | null; qtyNote: string | null; catalogRows?: CatalogRow[] };

export default function DiagramViewer({ diagram, onBack, allDiagrams = [], onOpenDiagram, initialPartCode, checkedCodes, onPickParts, pickTarget = "견적", onTrash, onNavigate, onMatch, onModel }: Props) {
  const [stockOpen, setStockOpen] = useState(false);
  const cartItems = useCart();
  // 체크한 부품: 수리에 들어간 부품을 표시하고 그 도면만 체크된 채로 인쇄한다
  const [checked, setChecked] = useState<Set<string>>(() => new Set(checkedCodes ?? []));
  const [checkMode, setCheckMode] = useState(() => (checkedCodes?.length ?? 0) > 0);
  const toggleCheck = (code: string) => setChecked((s) => { const n = new Set(s); if (n.has(code)) n.delete(code); else n.add(code); return n; });
  const isPhoto = diagram.kind === "photo";
  const { marks } = usePhotoMarks(isPhoto ? diagram.id : null);
  const [assignMode, setAssignMode] = useState<"part" | "link">(isPhoto ? "link" : "part");
  const [linkSearch, setLinkSearch] = useState("");
  const byId = useMemo(() => new Map(allDiagrams.map((d) => [d.id, d])), [allDiagrams]);
  const linkCandidates = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    const name = canonicalModelName(diagram.model_name);
    const out: Diagram[] = [];
    for (const d of allDiagrams) {
      if (d.id === diagram.id) continue;
      const fits = q ? `${d.title} ${d.model_name ?? ""}`.toLowerCase().includes(q)
        : brandOf(d.manufacturer) === brandOf(diagram.manufacturer) && (!diagram.model_name || canonicalModelName(d.model_name) === name);
      if (fits && out.push(d) === 50) break;
    }
    return out;
  }, [allDiagrams, linkSearch, diagram.id, diagram.model_name, diagram.manufacturer]);
  const openHotspot = (h: DiagramHotspot) => {
    if (h.target_diagram_id) {
      const t = byId.get(h.target_diagram_id);
      if (t && onOpenDiagram) onOpenDiagram(t);
      else toast({ title: "연결된 도면을 찾을 수 없습니다." });
    } else if (onPickParts) {
      onPickParts([picked(h, h.fitment?.no ?? h.callout_no)]);
    } else {
      setSelected({ code: h.part_code, name: byCode.get(h.part_code)?.part_name ?? h.part_name, no: h.fitment?.no ?? h.callout_no, qty: qtyOf(h.notes), rect: { x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h) } });
    }
  };
  const handleLink = (target: Diagram) => {
    if (!pendingRect) return;
    if (editId) {
      updateHotspot.mutate({ id: editId, part_code: "", part_name: target.title, target_diagram_id: target.id, fitment: null }, {
        onSuccess: () => { toast({ title: `「${target.title}」로 연결을 바꿨습니다.` }); setPendingRect(null); setEditId(null); },
        onError: (e: any) => toast({ title: "변경 실패", description: e.message, variant: "destructive" }),
      });
      return;
    }
    addHotspot.mutate(
      {
        diagram_id: diagram.id,
        part_code: "",
        part_name: target.title,
        target_diagram_id: target.id,
        x: Math.round(pendingRect.x * 10) / 10,
        y: Math.round(pendingRect.y * 10) / 10,
        w: Math.round(pendingRect.w * 10) / 10,
        h: Math.round(pendingRect.h * 10) / 10,
        notes: null,
      },
      {
        onSuccess: () => { toast({ title: `「${target.title}」로 연결했습니다.` }); setPendingRect(null); },
        onError: (e: any) => toast({ title: "추가 실패", description: e.message, variant: "destructive" }),
      }
    );
  };
  const { toast } = useToast();
  // 영역(부품 상자) 편집은 「부품 도면 등록·편집」 권한이 있는 사람만
  const canEdit = useUserRole().hasPermission("manage_diagrams");
  const { data: imageUrl, isLoading: imgLoading, isError: imgFailed } = useDiagramImageUrl(diagram.image_path);
  const { hotspots: rawHotspots, isLoading, addHotspot, deleteHotspot, updateHotspot } = useHotspots(diagram.id);
  // 드래그 중 위치 (저장 전 미리보기)
  const [overrides, setOverrides] = useState<Record<string, Rect>>({});
  const hotspots = rawHotspots.map((h) => (overrides[h.id] ? { ...h, ...overrides[h.id] } : h));
  const [editId, setEditId] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; mode: "move" | "resize"; start: { x: number; y: number }; orig: Rect; moved: boolean } | null>(null);
  const r1 = (n: number) => Math.round(n * 10) / 10;

  const startDrag = (e: React.PointerEvent, h: DiagramHotspot, mode: "move" | "resize") => {
    if (!editing) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { id: h.id, mode, start: toPercent(e), orig: { x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h) }, moved: false };
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const p = toPercent(e);
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (Math.abs(dx) + Math.abs(dy) > 0.3) d.moved = true;
    const o = d.orig;
    const next = d.mode === "move"
      ? { ...o, x: Math.min(100 - o.w, Math.max(0, o.x + dx)), y: Math.min(100 - o.h, Math.max(0, o.y + dy)) }
      : { ...o, w: Math.min(100 - o.x, Math.max(1, o.w + dx)), h: Math.min(100 - o.y, Math.max(1, o.h + dy)) };
    setOverrides((s) => ({ ...s, [d.id]: next }));
  };
  const endDrag = (e: React.PointerEvent, h: DiagramHotspot) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    dragRef.current = null;
    const r = overrides[d.id];
    if (!d.moved || !r) {
      // 이동 없이 탭 → 연결 대상 변경
      setOverrides((s) => { const { [d.id]: _, ...rest } = s; return rest; });
      setEditId(h.id);
      setAssignMode(h.target_diagram_id ? "link" : "part");
      setPendingRect({ x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h) });
      return;
    }
    updateHotspot.mutate(
      { id: d.id, x: r1(r.x), y: r1(r.y), w: r1(r.w), h: r1(r.h) },
      {
        onSettled: () => setOverrides((s) => { const { [d.id]: _, ...rest } = s; return rest; }),
        onError: (err: any) => toast({ title: "위치 저장 실패", description: err.message, variant: "destructive" }),
      }
    );
  };

  const [editing, setEditing] = useState(false);
  const [drawRect, setDrawRect] = useState<Rect | null>(null);
  const [pendingRect, setPendingRect] = useState<Rect | null>(null);
  const [selected, setSelected] = useState<{ code: string; name: string | null; qty?: string | null; no?: string | null; rect?: Rect; sheetId?: string | null } | null>(null);
  // 사진에서 누른 부품은 맞춰 둔 도면의 그 자리를 상세에 보여 준다
  const openMark = (m: PhotoMark) => setSelected({ code: m.part_code, name: m.part_name, no: m.callout_no, sheetId: m.diagram_id });
  const markSheet = selected?.sheetId ? byId.get(selected.sheetId) ?? null : null;
  const { data: markSheetUrl } = useDiagramImageUrl(markSheet?.image_path ?? null);
  const { hotspots: markSpots } = useHotspots(markSheet?.id ?? null);
  const markRect = useMemo(() => {
    const spots = selected && markSheet ? spotsOfPart(markSpots, { code: selected.code, no: selected.no ?? null }) : [];
    const h = spots.find((x) => !x.fitment) ?? spots[0];
    return h ? { x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h) } : null;
  }, [selected, markSheet, markSpots]);

  // 검색에서 부품번호를 눌러 열면, 영역이 준비되는 대로 그 부품을 바로 펼친다.
  const openedInitial = useRef(false);
  useEffect(() => {
    if (openedInitial.current || !initialPartCode || isLoading) return;
    openedInitial.current = true;
    const h = hotspots.find((x) => !x.target_diagram_id && x.part_code === initialPartCode);
    setSelected(
      h
        ? { code: h.part_code, name: h.part_name, rect: { x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h) } }
        : { code: initialPartCode, name: null }
    );
  }, [initialPartCode, isLoading, hotspots]);

  const containerRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const toPercent = (e: React.PointerEvent) => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!editing) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = toPercent(e);
    startRef.current = p;
    setDrawRect({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!editing || !startRef.current) return;
    const p = toPercent(e);
    const s = startRef.current;
    setDrawRect({
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x),
      h: Math.abs(p.y - s.y),
    });
  };

  const onPointerUp = () => {
    if (!editing || !startRef.current) return;
    startRef.current = null;
    const r = drawRect;
    setDrawRect(null);
    if (r && r.w >= 1 && r.h >= 1) {
      setPendingRect(r);
    }
  };

  const handleAssign = (item: { part_code: string; part_name: string }) => {
    if (!pendingRect) return;
    if (editId) {
      updateHotspot.mutate({ id: editId, part_code: item.part_code, part_name: item.part_name, target_diagram_id: null, fitment: null }, {
        onSuccess: () => { toast({ title: `${item.part_code}로 바꿨습니다.` }); setPendingRect(null); setEditId(null); },
        onError: (e: any) => toast({ title: "변경 실패", description: e.message, variant: "destructive" }),
      });
      return;
    }
    addHotspot.mutate(
      {
        diagram_id: diagram.id,
        part_code: item.part_code,
        part_name: item.part_name,
        target_diagram_id: null,
        x: Math.round(pendingRect.x * 10) / 10,
        y: Math.round(pendingRect.y * 10) / 10,
        w: Math.round(pendingRect.w * 10) / 10,
        h: Math.round(pendingRect.h * 10) / 10,
        notes: null,
      },
      {
        onSuccess: () => {
          toast({ title: `${item.part_code} 영역이 추가되었습니다.` });
          setPendingRect(null);
        },
        onError: (e: any) => toast({ title: "추가 실패", description: e.message, variant: "destructive" }),
      }
    );
  };

  // 영역 편집에서 쓰는 배율 (이 창에서만 기억). 볼 때는 SheetTapView가 두 손가락·휠로 키운다
  const [zoom, setZoomState] = useState(() => {
    if (diagram.kind === "photo") return 1; // 사진은 표시한 부품이 한눈에 보이게 전체부터
    try { const z = Number(sessionStorage.getItem(ZOOM_KEY)); if (ZOOM_STEPS.includes(z)) return z; } catch { /* 저장소 못 씀 */ }
    return typeof window !== "undefined" && window.innerWidth < 640 ? 2 : 1;
  });
  const setZoom = (z: number) => { setZoomState(z); if (!isPhoto) try { sessionStorage.setItem(ZOOM_KEY, String(z)); } catch { /* 저장소 못 씀 */ } };

  // 같은 책(기종) 안에서 이전·다음·목록으로 옮겨 가기
  const go = onNavigate ?? onOpenDiagram;
  const book = useDiagramBook(allDiagrams, diagram);
  const rootRef = useRef<HTMLDivElement>(null);
  // 다음 도면 그림은 미리 받아 두고, 이전 도면은 주소만 받아 둔다 (넘길 때 바로 뜨게)
  const { data: nextUrl } = useDiagramImageUrl(go && book.next ? book.next.image_path : null);
  useDiagramImageUrl(go && book.prev ? book.prev.image_path : null);
  useEffect(() => { if (nextUrl) { const img = new Image(); img.src = nextUrl; } }, [nextUrl]);
  // 큰 화면: ← → 키로 넘기기 (글을 적는 중이거나 이 도면 위에 다른 창이 떠 있으면 안 넘긴다)
  useEffect(() => {
    if (!go) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
      const open = document.querySelectorAll("[role='dialog'][data-state='open']");
      const top = open[open.length - 1];
      if (top && !(rootRef.current && top.contains(rootRef.current))) return;
      const target = e.key === "ArrowLeft" ? book.prev : book.next;
      if (!target || editing) return;
      e.preventDefault();
      go(target);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, book.prev, book.next, editing]);

  const tableRows = hotspots.filter(h => !h.target_diagram_id && h.fitment).sort((a, b) => Number(a.y) - Number(b.y));
  const catalogRows = tableRows.map(h => ({ code: h.part_code, data: h.fitment! }));
  const byCode = new Map<string, DiagramHotspot>();
  const calloutOf = new Map<string, string>();
  for (const h of [...tableRows, ...hotspots]) {
    if (h.target_diagram_id) continue;
    if (!byCode.get(h.part_code)?.part_name) byCode.set(h.part_code, h);
    const no = h.fitment?.no ?? h.callout_no;
    if (no && !calloutOf.has(h.part_code)) calloutOf.set(h.part_code, no);
  }
  const uniqueCodes = Array.from(byCode.values());
  // 이 도면의 부품 중 실물 사진이 있는 것 (번호 순)
  const photoRows = usePartPhotos(isPhoto ? [] : uniqueCodes.map((h) => h.part_code));
  const photosOf = useMemo(() => partPhotos(photoRows, diagram.model_name), [photoRows, diagram.model_name]);
  const [photoOf, setPhotoOf] = useState<string | null>(null);
  // 정비 자료(배선·유압·주의점)를 찾을 자리: 콤바인은 3D 표에서 이 도면이 있는 묶음, 다른 기종은 부품번호로만
  const noteCodeList = uniqueCodes.map((h) => h.part_code);
  const notePlace = useMemo(() => (isPhoto ? null : placesOfSheet(diagram)), [isPhoto, diagram]);
  const numOf = (h: DiagramHotspot) => { const n = parseInt(calloutOf.get(h.part_code) ?? "", 10); return Number.isNaN(n) ? 9999 : n; };
  const pictured = photosOf.size ? uniqueCodes.filter((h) => photosOf.has(photoKey(h.part_code))).sort((a, b) => numOf(a) - numOf(b)) : [];
  // 실물 사진이 있는 번호는 둘레에 테두리 (번호를 가리지 않게)
  const photoRing = (code: string) => { const p = photosOf.get(photoKey(code)); return p ? ` ring-2 ${p[0].sure ? "ring-emerald-500" : "ring-amber-500"}` : ""; };
  const shownPhoto = photoOf ? byCode.get(photoOf) ?? null : null;
  const picked = (h: DiagramHotspot, no?: string | null): PickedPart => {
    const code = h.part_code;
    const entry = byCode.get(code) ?? h;
    const rows = relatedRows(catalogRows, code, no);
    const own = rows.filter(r => r.code === code);
    const usage = own.find(r => r.data.no === no) ?? (own.length === 1 ? own[0] : null);
    return { code, name: entry.part_name, qtyNote: usage ? usageNote(usage.data) : qtyOf(entry.notes), catalogRows: rows };
  };
  const selectedRows = selected ? relatedRows(catalogRows, selected.code, selected.no) : [];
  const links = hotspots.filter((h) => h.target_diagram_id);
  // 기존 도면은 그림 번호를 대조하고 새 표는 변경 행의 번호를 함께 본다.
  const calloutNos = new Set([...calloutOf.values(), ...catalogRows.map(r => r.data.no)]);
  // 부품을 찾아 들어왔으면 그 번호가 가운데에 오게
  const foundSpot = initialPartCode ? hotspots.find((h) => h.callout_no && !h.target_diagram_id && h.part_code === initialPartCode) ?? null : null;
  const pageParts = uniqueCodes.filter((h) => h.part_code.trim());
  const cartShown = !onPickParts && !editing && cartItems.length > 0;
  const trashShown = !!onTrash && !onPickParts && !editing;
  const model3d = onModel && !isPhoto && !editing ? placePath(diagram, selected?.code ?? initialPartCode) : null;

  return (
    <div ref={rootRef} data-diagram className="space-y-3">
      {/* 상단 바 */}
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" /> 목록
        </Button>
        <div className="min-w-0">
          {!isPhoto && <CatalogInfo book={diagram} />}
          <h2 className="text-lg font-bold truncate">{diagram.title}</h2>
          {diagram.model_name && (
            <p className="text-xs text-muted-foreground">{diagram.model_name}</p>
          )}
        </div>
        {!isPhoto && onPickParts && pageParts.length > 0 && (
          <Button
            size="sm"
            className="ml-auto gap-1.5 shrink-0"
            disabled={editing}
            onClick={async () => {
              if (!(await confirmAction(`${catalogRows.some(r => r.data.change) ? "설계 변경 전후와 폐지된 품번도 포함될 수 있어요. " : ""}이 도면 페이지의 부품 ${pageParts.length}개를 모두 ${pickTarget}에 담을까요?`))) return;
              onPickParts(pageParts.map(h => picked(h)));
              setChecked(new Set());
            }}
          >
            <FilePlus2 className="h-4 w-4" /> 페이지 통째로 담기 {pageParts.length}
          </Button>
        )}
        {cartShown && <CartButton size="sm" className="ml-auto shrink-0" />}
        {!isPhoto && (
          <Button
            variant={checkMode ? "default" : "outline"}
            size="sm"
            className={`${(onPickParts && pageParts.length > 0) || cartShown ? "" : "ml-auto "}gap-1.5 shrink-0`}
            onClick={() => { setCheckMode((v) => !v); setEditing(false); }}
            aria-pressed={checkMode}
          >
            <CheckSquare className="h-4 w-4" /> 체크{checked.size > 0 ? ` ${checked.size}` : ""}
          </Button>
        )}
        {!isPhoto && (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 shrink-0"
            disabled={!imageUrl}
            onClick={() => imageUrl && printCheckedDiagram({
              title: diagram.title,
              model: diagram.model_name,
              imageUrl,
              boxes: hotspots.filter((h) => !h.target_diagram_id && checked.has(h.part_code)).map((h) => ({ x: Number(h.x), y: Number(h.y), w: Number(h.w), h: Number(h.h), round: !!h.callout_no })),
              parts: uniqueCodes.filter((h) => checked.has(h.part_code)).map((h) => ({ code: h.part_code, name: h.part_name, no: h.callout_no ?? calloutOf.get(h.part_code) ?? null })),
            })}
          >
            <Printer className="h-4 w-4" /> 인쇄
          </Button>
        )}
        {model3d && (
          <Button variant="outline" size="sm" className="gap-1.5 shrink-0" onClick={() => onModel!(model3d)}><Box className="h-4 w-4" /> 3D로 보기</Button>
        )}
        {notePlace && !editing && !onPickParts && <NotesJump {...notePlace} codes={noteCodeList} />}
        {isPhoto && onMatch && !editing && (
          <Button size="sm" className="ml-auto gap-1.5 shrink-0" onClick={onMatch}><Crosshair className="h-4 w-4" /> 도면과 맞추기</Button>
        )}
        {trashShown && (
          <Button variant="ghost" size="sm" className={`${isPhoto && !onMatch ? "ml-auto " : ""}gap-1.5 shrink-0 text-muted-foreground hover:text-destructive`} onClick={onTrash}>
            <Trash2 className="h-4 w-4" /> 휴지통으로
          </Button>
        )}
        {canEdit && (
          <Button
            variant={editing ? "default" : "outline"}
            size="sm"
            className={`${isPhoto && !trashShown && (editing || !onMatch) ? "ml-auto " : ""}gap-1.5 shrink-0`}
            onClick={() => { setEditing((v) => !v); setCheckMode(false); }}
          >
            {editing ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            {editing ? "편집 완료" : "영역 편집"}
          </Button>
        )}
      </div>

      {go && !editing && <DiagramBookNav rows={book.rows} index={book.index} onGo={go} />}

      {editing && (
        <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg px-3 py-2">
          빈 곳을 드래그하면 새 상자, 상자를 끌면 이동, 오른쪽 아래 점을 끌면 크기 조절, 상자를 탭하면 부품번호나 연결할 사진·도면을 바꿉니다. 왼쪽 위 버튼으로 삭제합니다.
        </p>
      )}
      {isPhoto && !editing && onOpenDiagram && <LinkedSheets marks={marks} sheetOf={(id) => byId.get(id)} onOpen={onOpenDiagram} />}

      {editing && !isPhoto && <CalloutAutoFind diagramId={diagram.id} imageUrl={imageUrl} hotspots={rawHotspots} />}

      {/* 도면 이미지: 볼 때는 확대·누르기, 편집할 때는 상자 그리기 */}
      {!editing ? (
        <SheetTapView src={imageUrl} failed={imgFailed} title={diagram.title} photo={isPhoto} hotspots={hotspots} at={foundSpot}
          tone={(h) => ({ on: h.target_diagram_id ? undefined : checked.has(h.part_code) ? "checked" : selected?.code === h.part_code ? "selected" : undefined, ring: photoRing(h.part_code) })}
          linkTitle={(h) => byId.get(h.target_diagram_id ?? "")?.title ?? h.part_name ?? "연결된 도면"}
          nameOf={(h) => byCode.get(h.part_code)?.part_name ?? h.part_name}
          noOf={(h) => h.fitment?.no ?? h.callout_no ?? calloutOf.get(h.part_code) ?? null}
          action={checkMode ? "체크돼요" : onPickParts ? `${pickTarget}에 담겨요` : undefined}
          onPick={(h) => { if (checkMode && !h.target_diagram_id) toggleCheck(h.part_code); else openHotspot(h); }}>
          {marks.length > 0 && <MarkDots marks={marks} onPick={openMark} />}
        </SheetTapView>
      ) : (<>
      <ZoomBar zoom={zoom} setZoom={setZoom} />
      <div className="w-full overflow-auto rounded-xl border bg-card max-h-[75vh] sm:max-h-none overscroll-contain">
      <div
        ref={containerRef}
        style={{ width: `${zoom * 100}%` }}
        className="relative select-none rounded-xl overflow-hidden border bg-card touch-none cursor-crosshair"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {imgLoading || !imageUrl ? (
          <Skeleton className="w-full aspect-[3/4]" />
        ) : (
          <img src={imageUrl} alt={diagram.title} className="w-full h-auto block" draggable={false} />
        )}

        {/* 핫스팟 */}
        {hotspots.map((h) => (
          <button
            key={h.id}
            type="button"
            className="absolute rounded-md border-2 border-amber-400/80 bg-amber-400/15 before:absolute before:-inset-3 before:content-['']"
            style={{ left: `${h.x}%`, top: `${h.y}%`, width: `${h.w}%`, height: `${h.h}%`, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, h, "move")}
            onPointerMove={moveDrag}
            onPointerUp={(e) => endDrag(e, h)}
            onClick={(e) => e.stopPropagation()}
          >
            <span className={`absolute -top-4 left-0 text-[11px] leading-none px-1 py-0.5 rounded whitespace-nowrap bg-amber-400 text-black font-bold ${h.target_diagram_id ? "" : "font-mono"}`}>
              {h.target_diagram_id ? (byId.get(h.target_diagram_id)?.title ?? h.part_name) : h.part_code}
            </span>
              <span
                role="button"
                tabIndex={0}
                className="absolute -top-2 -left-2 bg-destructive text-destructive-foreground rounded-full p-0.5 z-10"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteHotspot.mutate(h.id);
                }}
              >
                <Trash2 className="h-3 w-3" />
              </span>
              <span
                aria-label="크기 조절"
                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 rounded-sm bg-amber-400 border border-background z-10 cursor-nwse-resize"
                onPointerDown={(e) => startDrag(e, h, "resize")}
                onPointerMove={moveDrag}
                onPointerUp={(e) => endDrag(e, h)}
              />
          </button>
        ))}

        {/* 그리는 중인 상자 */}
        {drawRect && (
          <div
            className="absolute border-2 border-dashed border-primary bg-primary/15 pointer-events-none"
            style={{ left: `${drawRect.x}%`, top: `${drawRect.y}%`, width: `${drawRect.w}%`, height: `${drawRect.h}%` }}
          />
        )}
      </div>
      </div>
      </>)}

      {checkMode && (
        <div className="flex items-center gap-2 flex-wrap text-xs rounded-lg bg-success/10 text-success px-3 py-2">
          <CheckSquare className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1 min-w-[12rem]">번호나 아래 목록을 누르면 체크/해제됩니다. 체크한 {checked.size}개가 초록색으로 인쇄됩니다.</span>
          {checked.size > 0 && (
            <>
              {onPickParts && (
                <Button size="sm" className="h-7 gap-1" onClick={() => {
                  onPickParts(uniqueCodes.filter((h) => checked.has(h.part_code)).map(h => picked(h)));
                  setChecked(new Set());
                }}>
                  <FilePlus2 className="h-3.5 w-3.5" /> 체크한 {checked.size}개 {pickTarget}에 담기
                </Button>
              )}
              <Button variant="outline" size="sm" className="h-7 gap-1" onClick={() => setStockOpen(true)}>
                <MapPin className="h-3.5 w-3.5" /> 위치·재고 한꺼번에 보기
              </Button>
              {!onPickParts && (
                <Button variant="outline" size="sm" className="h-7 gap-1" onClick={() => {
                  const list = uniqueCodes.filter((h) => checked.has(h.part_code));
                  list.forEach((h) => cart.add({ partCode: h.part_code, partName: h.part_name ?? "", qty: 1, model: diagram.title.split(" ")[0] }));
                  setChecked(new Set());
                  toast({ title: `${list.length}개 담았어요`, description: "위쪽 「담은 부품」에서 다른 도면 부품과 함께 위치를 볼 수 있어요." });
                }}>
                  <Plus className="h-3.5 w-3.5" /> 담기
                </Button>
              )}
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-success" onClick={async () => {
                const lines = uniqueCodes.filter((h) => checked.has(h.part_code)).map((h) => `${h.part_code}${h.part_name ? ` ${h.part_name}` : ""}`);
                try { await navigator.clipboard.writeText(`${diagram.title}\n${lines.join("\n")}`); toast({ title: "체크한 부품을 복사했습니다." }); }
                catch { toast({ title: "복사하지 못했습니다.", variant: "destructive" }); }
              }}>
                <Copy className="h-3.5 w-3.5" /> 목록 복사
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-muted-foreground" onClick={() => setChecked(new Set())}>모두 해제</Button>
            </>
          )}
        </div>
      )}
      {!editing && !checkMode && (
        <p className="text-xs text-muted-foreground">
          <MousePointerClick className="mr-1.5 inline h-3.5 w-3.5 align-[-0.2em]" />
          {isPhoto
            ? marks.length > 0 ? "번호를 누르면 그 부품의 재고·위치와 도면을 볼 수 있어요." : "사진의 파란 상자를 누르면 해당 부위의 부품 도면으로 이동합니다."
            : onPickParts
            ? `도면 위 부품이나 아래 목록을 누르면 ${pickTarget}에 담습니다. 여러 개는 「체크」로 고른 뒤 한 번에 담으세요.`
            : "번호를 누르면 재고 위치·가격과 수리 이력을 볼 수 있습니다. 아래 부품 목록을 눌러도 됩니다."}
          <span className="hidden [@media(pointer:coarse)]:inline"> 두 손가락으로 벌리면 커져요.</span>
        </p>
      )}

      {isPhoto && marks.length > 0 && !editing && (
        <section className="rounded-xl border bg-card px-3 py-1" aria-label="사진에서 맞춘 부품">
          <h3 className="pt-2 text-sm font-semibold">이 사진의 부품 {marks.length}개</h3>
          <MarkList marks={marks} selected={null} onPick={openMark} />
        </section>
      )}

      {pictured.length > 0 && !editing && (
        <section className="rounded-xl border bg-card px-3 pb-1.5 pt-2.5" aria-label="이 도면의 실물 사진">
          <h3 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">실물 사진 {pictured.length}개
            <span className="text-xs font-normal text-muted-foreground">누르면 크게 보여요{pictured.some((h) => calloutOf.has(h.part_code) && hotspots.some((x) => x.callout_no && x.part_code === h.part_code)) ? " · 그림에 초록·노랑 테두리가 있는 번호예요" : ""}</span></h3>
          <PartPhotoStrip onPick={setPhotoOf} tiles={pictured.map((h) => {
            const list = photosOf.get(photoKey(h.part_code))!;
            return { key: h.part_code, of: list[0], no: calloutOf.get(h.part_code), label: h.part_name || h.part_code, extra: list.length > 1 ? `사진 ${list.length}장` : null };
          })} />
        </section>
      )}

      {notePlace && !editing && !onPickParts && <ServiceNotes key={diagram.id} {...notePlace} codes={noteCodeList} calloutOf={calloutOf} />}

      {/* 연결된 도면 목록 */}
      {links.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {links.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => openHotspot(h)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-primary/50 bg-card text-primary hover:bg-primary/10 transition-colors flex items-center gap-1"
            >
              <Link2 className="h-3 w-3" />
              {byId.get(h.target_diagram_id!)?.title ?? h.part_name}
            </button>
          ))}
        </div>
      )}

      {catalogRows.length > 0 && <div className="rounded-xl border bg-card px-3 py-2 text-xs space-y-1.5">
        <p className="font-semibold">모델별 소요 수량</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1">{catalogRows[0].data.models.map(m =>
          <span key={m.key}><strong className="text-primary">({m.key})</strong> {m.model}</span>)}</div>
        <p className="text-muted-foreground">부품을 누르면 생산 기준과 변경 내용을 확인할 수 있어요.</p>
        <details><summary className="cursor-pointer py-1">변경 기호 안내</summary>
          {Object.entries(changes).map(([key, label]) => <p key={key} className="py-0.5"><strong>{key}</strong> · {label}</p>)}
        </details>
      </div>}
      {/* 부품 칩 목록 */}
      {uniqueCodes.length > 0 && (
        <div className="divide-y divide-border/50 sm:divide-y-0 sm:flex sm:flex-wrap sm:gap-1.5">
          {uniqueCodes.map((h) => {
            const entries = catalogRows.filter(r => r.code === h.part_code);
            return (
            <button
              key={h.id}
              type="button"
              onClick={() => checkMode ? toggleCheck(h.part_code) : onPickParts ? onPickParts([picked(h)]) : setSelected({ code: h.part_code, name: h.part_name, qty: qtyOf(h.notes) })}
              aria-pressed={checkMode ? checked.has(h.part_code) : undefined}
              className={`flex flex-wrap max-w-full w-full sm:w-auto items-baseline gap-2 text-xs px-1 py-2 sm:px-2.5 sm:py-1.5 sm:rounded-lg sm:border sm:bg-card hover:text-primary sm:hover:border-primary transition-colors text-left ${checked.has(h.part_code) ? "text-success sm:border-success bg-success/10" : ""}`}
            >
              {(checkMode || checked.has(h.part_code)) && (
                <span className={`shrink-0 self-center h-4 w-4 rounded border flex items-center justify-center ${checked.has(h.part_code) ? "bg-success border-success text-success-foreground" : "border-muted-foreground/50"}`}>
                  {checked.has(h.part_code) && <Check className="h-3 w-3" />}
                </span>
              )}
              {calloutOf.get(h.part_code) && <span className="shrink-0 w-7 text-right tabular-nums text-muted-foreground">{calloutOf.get(h.part_code)}</span>}
              {(entries.some(r => r.data.no.includes("-")) || isRevisionCallout(calloutOf.get(h.part_code), calloutNos)) && <span className="shrink-0 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 text-[10px] font-semibold" title={`그림 ${calloutOf.get(h.part_code)!.replace(/-\d+$/, "")}번의 설계 변경품`}>변경품</span>}
              <span className="font-mono font-semibold shrink-0">{h.part_code}</span>
              {h.part_name && <span className="truncate text-muted-foreground">{h.part_name}</span>}
              {photosOf.has(photoKey(h.part_code)) && <PhotoBadge sure={photosOf.get(photoKey(h.part_code))![0].sure} />}
              {qtyOf(h.notes) && <span className="text-primary">{qtyOf(h.notes)}</span>}
              {entries.map(({data}, i) => (
                <span key={i} className="basis-full flex flex-wrap items-center gap-1 text-[11px]">
                  {entries.length > 1 && <strong>{data.no}번</strong>}
                  {data.models.map(m => <span key={m.key} className="rounded bg-muted px-1.5 py-0.5">{m.key} · {m.qty ?? "—"}</span>)}
                  {data.change && <span className="text-amber-700 dark:text-amber-300 font-semibold">{data.change} · {changes[data.change] ?? "변경"}</span>}
                </span>
              ))}
            </button>
          ); })}
        </div>
      )}
      {go && !editing && uniqueCodes.length > 8 && <DiagramBookNav rows={book.rows} index={book.index} onGo={go} className="pt-1" />}
      {!isLoading && hotspots.length === 0 && marks.length === 0 && !editing && (
        <p className="text-sm text-muted-foreground">
          {isPhoto && onMatch ? "아직 부품을 표시하지 않은 사진이에요. 「도면과 맞추기」를 눌러 시작하세요." : canEdit ? "아직 누를 수 있는 영역이 없습니다. 위의 「영역 편집」을 눌러 추가하세요." : "아직 누를 수 있는 영역이 없습니다. 도면 편집 권한이 있는 사람이 추가할 수 있어요."}
        </p>
      )}

      {/* 부품번호 지정 다이얼로그 */}
      <Dialog open={!!pendingRect} onOpenChange={(v) => { if (!v) { setPendingRect(null); setEditId(null); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>이 영역에 연결</DialogTitle>
          </DialogHeader>
          <Tabs value={assignMode} onValueChange={(v) => setAssignMode(v as "part" | "link")}>
            <TabsList className="grid grid-cols-2 w-full">
              <TabsTrigger value="link">도면으로 이동</TabsTrigger>
              <TabsTrigger value="part">부품번호</TabsTrigger>
            </TabsList>
          </Tabs>
          {assignMode === "part" ? (
            <>
              <PartCodeAutocomplete branch={null} onSelect={handleAssign} placeholder="부품번호 또는 이름 검색..." />
              <p className="text-xs text-muted-foreground">목록에 없는 부품번호는 부품관리에 먼저 등록해 주세요.</p>
            </>
          ) : (
            <div className="space-y-2">
              <Input placeholder="도면 이름 검색 (비우면 같은 기종)" value={linkSearch} onChange={(e) => setLinkSearch(e.target.value)} />
              <div className="max-h-72 overflow-y-auto space-y-1">
                {linkCandidates.length === 0 && (
                  <p className="text-xs text-muted-foreground py-4 text-center">연결할 도면이 없습니다.</p>
                )}
                {linkCandidates.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleLink(d)}
                    className="w-full text-left text-sm px-3 py-2 rounded-lg border bg-card hover:border-primary"
                  >
                    <span className="block truncate">{d.title}</span>
                    <span className="text-xs text-muted-foreground">{d.kind === "photo" ? "사진" : "도면"}{d.model_name ? ` · ${d.model_name}` : ""}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 체크한 부품 재고 · 위치 · 가격 */}
      <Dialog open={stockOpen} onOpenChange={setStockOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" /> 체크한 부품 {checked.size}개 위치·재고</DialogTitle>
          </DialogHeader>
          <p className="-mt-2 text-xs text-muted-foreground">설계 변경으로 번호가 한두 자리 바뀐 부품도 같이 보여 줘요. 맞는 부품인지는 도면에서 확인하세요.</p>
          {stockOpen && <PartsStockList parts={uniqueCodes.filter((h) => checked.has(h.part_code)).map((h) => ({ code: h.part_code, name: h.part_name }))} />}
        </DialogContent>
      </Dialog>

      {shownPhoto && (
        <PartPhotoDialog part={{ code: shownPhoto.part_code, name: shownPhoto.part_name, no: calloutOf.get(shownPhoto.part_code) }}
          photos={photosOf.get(photoKey(shownPhoto.part_code)) ?? []} onClose={() => setPhotoOf(null)}
          onOpenPhoto={!onPickParts && onOpenDiagram ? (id) => { const t = byId.get(id); if (t) { setPhotoOf(null); onOpenDiagram(t); } } : undefined}
          action={onPickParts
            ? { label: `${pickTarget}에 담기`, run: () => { setPhotoOf(null); onPickParts([picked(shownPhoto, calloutOf.get(shownPhoto.part_code))]); } }
            : { label: "재고·위치 보기", run: () => { setPhotoOf(null); setSelected({ code: shownPhoto.part_code, name: shownPhoto.part_name, no: calloutOf.get(shownPhoto.part_code), qty: qtyOf(shownPhoto.notes) }); } }} />
      )}

      {/* 부품 상세 */}
      <PartDetailSheet
        partCode={selected?.code ?? null}
        partName={selected?.name ?? null}
        quantityNote={selected?.qty ?? null}
        deere={brandOf(diagram.manufacturer) === "존디어"}
        catalogRows={selectedRows}
        onSelectRow={row => {
          const h = tableRows.find(h => h.fitment === row.data);
          if (h) openHotspot(h);
        }}
        open={!!selected}
        onOpenChange={(v) => !v && setSelected(null)}
        modelName={diagram.model_name}
        notePlace={notePlace}
        diagramUrl={(isPhoto && !selected?.rect ? markSheetUrl : imageUrl) ?? null}
        diagramTitle={isPhoto && !selected?.rect ? markSheet?.title : diagram.title}
        highlight={selected?.rect ?? markRect}
        currentDiagramId={diagram.id}
        onOpenDiagram={(id) => { const t = byId.get(id); if (t && onOpenDiagram) { setSelected(null); onOpenDiagram(t); } }}
      />
    </div>
  );
}

/** 로타리 등 부품표의 기종별 소요 수량("소요 수량 · EL2200 3개 / ...") */
function qtyOf(notes: string | null | undefined) {
  return notes?.startsWith("소요 수량 · ") ? notes.slice(8) : null;
}

const ZOOM_KEY = "diagram.zoom";
const ZOOM_STEPS = [1, 1.5, 2, 3, 4];

function ZoomBar({ zoom, setZoom }: { zoom: number; setZoom: (z: number) => void }) {
  const steps = ZOOM_STEPS;
  const idx = steps.indexOf(zoom);
  return (
    <div className="flex items-center gap-1.5">
      <Button variant="outline" size="icon" className="h-8 w-8" disabled={idx <= 0} onClick={() => setZoom(steps[Math.max(0, idx - 1)])} aria-label="축소">
        <ZoomOut className="h-4 w-4" />
      </Button>
      <span className="text-xs w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
      <Button variant="outline" size="icon" className="h-8 w-8" disabled={idx >= steps.length - 1} onClick={() => setZoom(steps[Math.min(steps.length - 1, idx + 1)])} aria-label="확대">
        <ZoomIn className="h-4 w-4" />
      </Button>
    </div>
  );
}
