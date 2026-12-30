import { SheetSize } from "@/components/diagrams/SheetSize";
import { useSheetCols } from "@/components/diagrams/sheetCols";
import { jdStockCode } from "@/lib/partSearch";
import { ModelUsagePanel } from "@/components/diagrams/ModelUsagePanel";
import { serialInRange } from "@/lib/diagramCatalog";
import { buildSeries, findModel, inBookOrder, inSeries, severalBooks } from "@/lib/diagramSeries";
import { CatalogInfo, CatalogTools, SeriesModels } from "@/components/diagrams/CatalogTools";
import { JdBoard } from "@/components/diagrams/JdBoard";
import { jdPlace, jdSheetName } from "@/lib/jdParts";
import { jdBoard } from "@/lib/jdSections";
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Check, Trash2, FilePlus2, ListChecks, Loader2, Map as MapIcon, Search } from "lucide-react";
import { Segmented } from "@/components/page/PageParts";
import CommonParts from "@/components/diagrams/CommonParts";
import PartsAtOnceDialog from "@/components/diagrams/PartsAtOnceDialog";
import { cn } from "@/lib/utils";
import { useDiagrams, useDiagramPartSearch, useDiagramThumbUrls, type Diagram } from "@/hooks/useDiagrams";
import DiagramThumb from "@/components/diagrams/DiagramThumb";
import { brandOf, modelsOf, DIAGRAM_CATEGORIES, type DiagramCategory } from "@/lib/diagramModelGroup";
import DiagramViewer, { type PickedPart } from "@/components/diagrams/DiagramViewer";
import { searchDiagrams } from "@/lib/diagramSearch";
import { seriesBooks } from "@/lib/repairDiagrams";
import { fetchPartPrices } from "@/lib/diagramInventory";
import QtyNoteChips from "./QtyNoteChips";
import { estimateTotals, lineAmount, newKey, resolveDiagramQty, type EstimateItem } from "@/lib/insuranceEstimate";
import { partPriceOf, usePartsStock, useSupplyPrices } from "@/components/diagrams/PartsStockList";
import type { PartPrice } from "@/lib/partPricing";
import { inventoryBranchName, matchesInventory } from "@/lib/diagramInventory";

export type QtyMode = "ask" | "one" | "diagram";
const MODE_KEY = "insuranceEstimate.qtyMode";
const WAY_KEY = "diagramPicker.way";
const PAGE = 60;
const readMode = (): QtyMode => {
  const v = typeof localStorage !== "undefined" ? localStorage.getItem(MODE_KEY) : null;
  return v === "one" || v === "diagram" ? v : "ask";
};

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  machineModel: string | null;
  onAdd: (items: EstimateItem[]) => void;
  items?: EstimateItem[];
  onUpdate?: (key: string, patch: Partial<EstimateItem>) => void;
  onRemove?: (key: string) => void;
  /** 담는 곳 이름. 기본은 보험 견적 */
  target?: string;
  /** 오른쪽(휴대폰은 아래) 「현재 … N줄」 목록. 금액이 없는 조달 메모 등은 끈다 */
  sidePanel?: boolean;
};

export default function EstimateDiagramPicker({ open, onOpenChange, machineModel, onAdd, items = [], onUpdate, onRemove, target = "견적", sidePanel = true }: Props) {
  const { diagrams, isLoading } = useDiagrams();
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [term, setTerm] = useState("");
  const [mode, setModeState] = useState<QtyMode>(readMode);
  const [pending, setPending] = useState<PickedPart[] | null>(null);
  const [added, setAdded] = useState(0);
  // 이번에 담은 것 (목록을 넘겨받지 않는 조달 메모에서도 한번에 볼 수 있게)
  const [taken, setTaken] = useState<{ code: string; name: string; need: number }[]>([]);
  const [atOnce, setAtOnce] = useState(false);
  const [way, setWayState] = useState<"sheet" | "common">(() => (localStorage.getItem(WAY_KEY) === "common" ? "common" : "sheet"));
  const setWay = (v: "sheet" | "common") => { setWayState(v); localStorage.setItem(WAY_KEY, v); };
  const setMode = (m: QtyMode) => { setModeState(m); localStorage.setItem(MODE_KEY, m); };

  // 먼저 기종을 고르고, 그 기종 도면만 사진 카드로 보여 준다
  const [category, setCategory] = useState<DiagramCategory | "전체">("전체");
  const [pickKey, setPickKey] = useState<string | null>(null); // 계열. null = 아직 안 고름, "전체" = 모든 기종
  const [choiceKey, setChoiceKey] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [brand, setBrand] = useState("전체");
  const [serial, setSerial] = useState("");
  // 이름이 거의 같은 기종끼리 묶고(YR8D·YR8DA·YR8DAG) 도면은 책이 나온 순서로 세운다. 부품 도면 화면과 같은 규칙
  const { allSeries, sheets, bookNo } = useMemo(() => {
    const own = open ? diagrams.filter(d => d.kind === "diagram") : [];
    const allSeries = buildSeries(own);
    return { allSeries, sheets: inBookOrder(own, allSeries), bookNo: severalBooks(allSeries) };
  }, [diagrams, open]);
  const brands = useMemo(() => [...new Set(allSeries.map(s => s.brand))], [allSeries]);
  const seriesList = useMemo(() => allSeries.filter(s => (brand === "전체" || s.brand === brand) && (category === "전체" || s.categories.includes(category))), [allSeries, brand, category]);
  const picked = pickKey && pickKey !== "전체" ? allSeries.find(s => s.key === pickKey) ?? null : null;
  const choice = (picked && picked.choices.length > 1 && picked.choices.find(c => c.key === choiceKey)) || null;
  const books = useMemo(() => picked ? sheets.filter(d => inSeries(d, picked, choice)) : sheets, [sheets, picked, choice]);
  const allChips = useMemo(() => allSeries.filter(s => brand === "전체" || s.brand === brand).flatMap(s => s.models), [allSeries, brand]);
  const chipCount = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of sheets) for (const m of modelsOf(d.model_name)) c.set(m, (c.get(m) ?? 0) + 1);
    return c;
  }, [sheets]);
  const near = useMemo(() => seriesBooks(allChips, machineModel), [allChips, machineModel]);
  const machineChip = near.chip;
  const machineSeries = useMemo(() => findModel(allSeries, machineChip), [allSeries, machineChip]);
  // 엔진 책만 있는 기종(YR6D)은 이름이 맞아도 본체 도면이 없으니 같은 계열 책을 권한다
  const chipSheets = machineChip ? chipCount.get(machineChip) ?? 0 : 0;
  const partial = near.exact && chipSheets < 60 && near.near.some(c => (chipCount.get(c) ?? 0) >= 150);
  // 존디어 책은 부위 그림(엔진, 미션 …)에서 골라 들어간다. 부품 도면 화면과 같은 방식이고, 여기서는 창 안이라 자리를 주소에 남기지 않는다
  const [sec, setSec] = useState<string | null>(null);
  const board = useMemo(() => (picked?.brand === "존디어" ? jdBoard(books) : null), [picked, books]);
  const place = useMemo(() => (board && !term.trim() && !serial.trim() ? jdPlace(board, sec) : null), [board, term, serial, sec]);
  const choose = (key: string | null, choiceOf = "") => { if (key !== pickKey) setSec(null); setPickKey(key); setChoiceKey(choiceOf); setSerial(""); setShown(PAGE); setTerm(""); };
  const autoPicked = useRef(false);
  useEffect(() => {
    if (!open) { autoPicked.current = false; return; }
    if (autoPicked.current || !machineSeries) return;
    autoPicked.current = true;
    setPickKey(machineSeries.series.key);
    setChoiceKey(machineSeries.choice?.key ?? "");
    setCategory(machineSeries.series.categories[0]);
  }, [open, machineSeries]);

  const common = !!picked && way === "common";
  const { hits, pending: searching } = useDiagramPartSearch(term);
  const list = useMemo(() => {
    if (pickKey === null && !term.trim()) return [];
    return searchDiagrams(place ? place.sheets ?? [] : books, term, hits, { kind: "diagram", model: "전체", brand, category: picked ? "전체" : category })
      .filter(({diagram: d}) => !serial.trim() || serialInRange(serial, d));
  }, [books, place, term, hits, pickKey, picked, brand, category, serial]);
  useEffect(() => { setShown(PAGE); }, [term, sec]);
  const thumbPaths = useMemo(() => open ? list.slice(0, shown).map((h) => h.diagram.image_path) : [], [open, list, shown]);
  const thumbOf = useDiagramThumbUrls(thumbPaths);

  // 도면을 열었다 「목록」으로 돌아오면 보던 자리로
  const scrollRef = useRef<HTMLDivElement>(null), gridRef = useRef<HTMLDivElement>(null), size = useSheetCols();
  const savedScroll = useRef(0);
  const openSheet = (d: Diagram) => { savedScroll.current = scrollRef.current?.scrollTop ?? 0; setDiagram(d); };
  useEffect(() => {
    if (diagram) { scrollRef.current?.scrollTo({ top: 0 }); return; }
    const top = savedScroll.current;
    if (!top) return;
    // 카드가 다 자리 잡을 때까지 몇 프레임 다시 맞춘다
    let tries = 0, raf = 0;
    const fix = () => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTop = top;
      if (Math.abs(el.scrollTop - top) > 4 && tries++ < 60) raf = requestAnimationFrame(fix);
    };
    raf = requestAnimationFrame(fix);
    return () => cancelAnimationFrame(raf);
  }, [diagram]);

  const commit = async (parts: PickedPart[], qtyFor: (p: PickedPart) => number, prices?: Map<string, PartPrice | null>, stockCodes?: Map<string, string>, from = diagram, quiet = false) => {
    let priceMap = prices;
    if (!priceMap) {
      try { priceMap = await fetchPartPrices(parts.map((p) => p.code)); } catch { priceMap = new Map(); }
    }
    const items: EstimateItem[] = parts.map((p) => ({
      key: newKey(),
      item_type: "부품",
      part_code: stockCodes?.get(p.code) ?? p.code,
      part_name: p.name || "",
      quantity: Math.max(1, qtyFor(p)),
      unit_price: priceMap!.get(p.code)?.price ?? 0,
      diagram_id: from?.id ?? null,
      diagram_title: from?.title ?? null,
      notes: p.qtyNote ?? null,
    }));
    onAdd(items);
    setAdded((n) => n + items.length);
    setTaken((was) => items.reduce((list, it) => (list.some((x) => x.code === it.part_code) ? list.map((x) => (x.code === it.part_code ? { ...x, need: x.need + it.quantity } : x)) : [...list, { code: it.part_code ?? "", name: it.part_name, need: it.quantity }]), was));
    const noPrice = items.filter((i) => !i.unit_price).length;
    const fromSupply = parts.filter((p) => priceMap!.get(p.code)?.source === "공급가표").length;
    const notes = [fromSupply ? `${fromSupply}개는 공급가표 기준 매출가로 채웠어요.` : "", noPrice ? `가격 미등록 ${noPrice}개는 단가를 직접 넣어 주세요.` : ""].filter(Boolean).join(" ");
    // 목록에서 담으면 단추에 바로 개수가 보이므로 알림을 띄우지 않는다 (제목을 가린다)
    if (!quiet) toast.success(`${items.length}개 ${target}에 담았어요`, { description: notes || undefined });
  };

  const pick = (parts: PickedPart[]) => {
    if (parts.length === 0) return;
    if (target === "수리 부품" && brandOf(diagram?.manufacturer) === "존디어") {
      setPending(parts);
      return;
    }
    // 변경 전후나 모델별 공란이 있는 경우 기억한 설정으로 바로 넣지 않는다.
    if (parts.some(p => p.catalogRows?.length && (p.catalogRows.length > 1 ||
        p.catalogRows.some(r => r.data.change || r.data.models.some(m => m.from || m.qty == null)) ||
        !resolveDiagramQty(p.qtyNote, machineModel).matchedModel))) {
      setPending(parts);
      return;
    }
    if (mode === "one") { void commit(parts, () => 1); return; }
    if (mode === "diagram") {
      const resolved = parts.map((p) => resolveDiagramQty(p.qtyNote, machineModel));
      if (resolved.every((r) => r.qty != null)) { void commit(parts, (p) => resolved[parts.indexOf(p)].qty!); return; }
    }
    setPending(parts);
  };

  // 자주 나가는 부품: 이미 담은 것이면 하나 더, 아니면 새 줄로
  const models = useMemo(() => (picked ? [...new Set(books.map((d) => d.model_name).filter((m): m is string => !!m))] : []), [picked, books]);
  const byId = useMemo(() => new Map(sheets.map((d) => [d.id, d])), [sheets]);
  const basket = useMemo(() => (sidePanel ? items.filter((it) => it.item_type === "부품" && it.part_code).map((it) => ({ code: it.part_code!, name: it.part_name, need: Number(it.quantity) })) : taken), [sidePanel, items, taken]);
  const addCommon = (code: string, name: string, sheetId: string) => {
    const line = onUpdate && items.find((it) => it.part_code === code);
    if (line) { onUpdate(line.key, { quantity: Number(line.quantity) + 1 }); return; }
    void commit([{ code, name, qtyNote: null }], () => 1, undefined, undefined, byId.get(sheetId) ?? null, true);
  };

  const close = (v: boolean) => {
    if (!v) { setDiagram(null); setAdded(0); setTaken([]); choose(null); setBrand("전체"); setCategory("전체"); }
    onOpenChange(v);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}
        className="max-w-none w-screen h-[100dvh] sm:rounded-none p-0 pt-[var(--sat)] pb-[var(--sab)] gap-0 flex flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-5">
        <DialogHeader className="space-y-2 pr-8">
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            <MapIcon className="h-5 w-5 text-primary" /> 도면에서 {target} 담기
            {machineModel && <Badge variant="outline">{machineModel}</Badge>}
          </DialogTitle>
          <DialogDescription className="sr-only">부품 도면에서 부품을 눌러 {target}에 담습니다.</DialogDescription>
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="text-muted-foreground">누를 때 수량</span>
            {([["ask", "매번 묻기"], ["one", "항상 1개"], ["diagram", "도면 소요 수량"]] as const).map(([m, label]) => (
              <Button key={m} size="sm" variant={mode === m ? "default" : "outline"} className="h-7 px-2.5 text-xs" onClick={() => setMode(m)} aria-pressed={mode === m}>{label}</Button>
            ))}
          </div>
        </DialogHeader>

        {diagram ? (
          <DiagramViewer
            key={diagram.id}
            diagram={diagram}
            onBack={() => setDiagram(null)}
            allDiagrams={diagrams}
            onOpenDiagram={openSheet}
            onNavigate={setDiagram}
            onPickParts={pick}
            pickTarget={target}
          />
        ) : (
          <div className="space-y-3 pt-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={term} onChange={(e) => setTerm(e.target.value)}
                placeholder={picked ? `${choice?.label ?? picked.label} 안에서 도면 번호 · 이름 · 부품번호 검색 (예: 341, 탱크커버, 77200)` : "도면 번호 · 이름 · 부품번호 검색 (예: 341, 탱크커버, 77200)"} className="pl-9" />
              {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />}
            </div>

            {brands.length > 1 && <div className="flex flex-wrap gap-1">
              {["전체", ...brands].map(b => <Button key={b} size="sm" variant={brand === b ? "default" : "outline"}
                onClick={() => { setBrand(b); setCategory("전체"); choose(null); }}>{b}</Button>)}
            </div>}
            {machineModel && machineChip && picked && picked === machineSeries?.series && (!near.exact || partial || near.near.length > 0) && (
              <p className={`rounded-xl border p-3 text-xs ${near.exact && !partial ? "" : "border-amber-500/40 bg-amber-500/10"}`}>
                {partial ? `${machineChip} 도면은 엔진 등 ${chipSheets}장뿐이에요. 본체 부품은 같은 계열 모델에서 찾아보고 품번을 꼭 확인해 주세요.`
                  : near.exact ? `이 기계(${machineModel})에는 ${machineChip} 책이 맞아요. 다른 모델은 부품이 다를 수 있어요.`
                  : `${machineModel}에 딱 맞는 책이 아직 없어 가장 가까운 ${machineChip} 책을 골랐어요. 부품이 다를 수 있으니 품번을 확인해 주세요.`}
              </p>
            )}
            {picked && <SeriesModels series={picked} value={choice?.key ?? ""} onChange={(k) => choose(picked.key, k)} />}
            {picked && <CatalogTools serial={serial} onSerial={setSerial} hasRanges={books.some(d => !!d.serial_start)} deere={picked.brand === "존디어"} />}
            {!picked ? (
              <div className="space-y-2">
                <div className="grid grid-cols-5 gap-1 rounded-xl border bg-card p-1" role="tablist" aria-label="분류">
                  {(["전체", ...DIAGRAM_CATEGORIES] as const).map((c) => (
                    <button key={c} type="button" role="tab" aria-selected={category === c} onClick={() => setCategory(c)}
                      className={`rounded-lg py-2 text-sm font-medium transition-colors ${category === c ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{c}</button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{pickKey === null ? "기종을 먼저 골라 주세요. 고른 기종의 도면만 사진으로 보여 드려요." : "모든 기종 도면을 보고 있어요."}</p>
                {isLoading && diagrams.length === 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14" />)}</div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2" aria-label="기종">
                    {seriesList.map((s) => {
                      const own = s === machineSeries?.series;
                      return (
                        <button key={s.key} type="button" onClick={() => choose(s.key, own ? machineSeries?.choice?.key : "")}
                          className={`rounded-xl border px-3 py-3 text-left transition-colors hover:border-primary hover:bg-primary/10 ${own ? "border-primary/60 bg-primary/5" : "bg-card"}`}>
                          <p className="font-semibold text-sm leading-tight">{s.label}</p>
                          {(own || s.models.length > 1) && <p className="text-[11px] text-muted-foreground">{[own && "이 기계", s.models.length > 1 && s.models.join(" · ")].filter(Boolean).join(" · ")}</p>}
                        </button>
                      );
                    })}
                    {pickKey === null && (
                      <button type="button" onClick={() => choose("전체")} className="rounded-xl border border-dashed px-3 py-3 text-left text-sm text-muted-foreground hover:bg-muted">모든 기종 보기</button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <Badge className="text-sm px-3 py-1 bg-primary/15 text-primary border-primary/40">{choice?.label ?? picked.label}</Badge>
                <Button size="sm" variant="outline" className="h-7 ml-auto" onClick={() => choose(null)}>다른 기종 고르기</Button>
              </div>
            )}

            {picked && <Segmented<"sheet" | "common"> label="찾는 방법" className="w-full [&>button]:flex-1" value={way} onChange={setWay} options={[{ value: "sheet", label: "도면에서 찾기" }, { value: "common", label: "자주 나가는 부품" }]} />}
            {picked && way === "common" && (
              <CommonParts models={models} term={term} sheetOf={(id) => byId.get(id)} have={(code) => basket.filter((x) => x.code === code).reduce((n, x) => n + x.need, 0)}
                onAdd={(p, code) => addCommon(code, p.name || p.book_name || "", p.diagram_id)} onOpen={(p) => { const d = byId.get(p.diagram_id); if (d) openSheet(d); }} />
            )}
            {!common && board && place && <JdBoard board={board} place={place} wide onGo={(k) => { setSec(k); scrollRef.current?.scrollTo({ top: 0 }); }} />}

            {!common && (pickKey !== null || term.trim()) && !(place && !place.sheets) && (
              list.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{searching ? "찾는 중…" : "찾는 도면이 없어요."}</p>
              ) : (
                <>
                  {term.trim() && <p className="text-xs text-muted-foreground">「{term.trim()}」 도면 {list.length}장</p>}
                  <SheetSize grid={gridRef} sticky />
                  <div ref={gridRef} className="grid gap-2" style={size.style}>
                    {list.slice(0, shown).map((h) => (
                      <button key={h.diagram.id} type="button" onClick={() => openSheet(h.diagram)} aria-label={`${h.diagram.title} 열기`}
                        className="rounded-xl overflow-hidden border bg-card text-left hover:border-primary transition-colors">
                        <DiagramThumb diagram={h.diagram} thumb={thumbOf(h.diagram.image_path)} />
                        <div className="p-2">
                          <p className={cn("font-medium line-clamp-2", size.big ? "text-sm leading-tight" : "min-h-8 text-xs")} title={h.diagram.title}>{jdSheetName(h.diagram) ?? h.diagram.title}</p>
                          <CatalogInfo book={h.diagram} plain={!bookNo(h.diagram)} />
                          {(!choice || term.trim()) && h.diagram.model_name && <p className="text-[10px] text-muted-foreground truncate">{h.diagram.model_name}</p>}
                          {h.partCodes.length > 0 && <p className="text-[10px] text-primary truncate">{h.partCodes.slice(0, 2).join(", ")}{h.partCodes.length > 2 ? ` 외 ${h.partCodes.length - 2}` : ""}</p>}
                        </div>
                      </button>
                    ))}
                  </div>
                  {list.length > shown && (
                    <Button variant="outline" className="w-full" onClick={() => setShown((n) => n + PAGE)}>도면 더 보기 ({(list.length - shown).toLocaleString()}장 남음)</Button>
                  )}
                </>
              )
            )}
          </div>
        )}

        </div>
        {sidePanel && <EstimateSidePanel items={items} onUpdate={onUpdate} onRemove={onRemove} target={target} machineModel={machineModel} />}
        </div>
        <footer className="flex shrink-0 items-center gap-2 border-t bg-card px-3 py-2.5 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] sm:px-5">
          <p className="min-w-0 flex-1 text-sm leading-tight" aria-live="polite">{added > 0 ? <><b className="text-primary">이번에 {added}가지</b> 담았어요</> : basket.length ? `지금 ${basket.length}가지` : <span className="text-muted-foreground">아직 안 담았어요</span>}</p>
          <Button type="button" variant="outline" className="h-12 shrink-0 gap-1.5 px-3" disabled={!basket.length} onClick={() => setAtOnce(true)}><ListChecks className="h-4 w-4" /> 한번에 보기</Button>
          <Button type="button" className={cn("h-12 shrink-0 gap-1.5 px-4 text-base font-bold sm:px-8", !added && "font-semibold")} onClick={() => close(false)}><Check className="h-5 w-5" /> 담기 끝내기</Button>
        </footer>
        <PartsAtOnceDialog open={atOnce} onOpenChange={setAtOnce} parts={basket} title="고른 부품" />
        <QtyPrompt
          target={target}
          parts={pending}
          machineModel={machineModel}
          onCancel={() => setPending(null)}
          useDeereStock={target === "수리 부품" && brandOf(diagram?.manufacturer) === "존디어"}
          onConfirm={(qtyFor, prices, remember, stockCodes) => {
            const parts = pending!;
            setPending(null);
            if (remember) setMode(remember);
            void commit(parts, qtyFor, prices, stockCodes);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** 부품을 누르면: 1개로 담을지, 도면 기종별 소요 수량 중 무엇으로 담을지 고르고 재고·가격도 함께 보여준다 */
function QtyPrompt({ target, parts, machineModel, onCancel, onConfirm, useDeereStock }: {
  useDeereStock: boolean;
  target: string;
  parts: PickedPart[] | null;
  machineModel: string | null;
  onCancel: () => void;
  onConfirm: (qtyFor: (p: PickedPart) => number, prices: Map<string, PartPrice | null>, remember: QtyMode | null, stockCodes?: Map<string, string>) => void;
}) {
  const open = !!parts && parts.length > 0;
  const list = parts ?? [];
  const codes = list.map((p) => p.code);
  const { data: rows = [], isFetching } = usePartsStock(codes, open);
  const { data: supply, isFetching: supplyLoading } = useSupplyPrices(codes, open);
  const [remember, setRemember] = useState(false);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const resolved = list.map((p) => resolveDiagramQty(p.qtyNote, machineModel));
  const qtyOf = (p: PickedPart, i: number) => chosen[p.code] ?? resolved[i].qty ?? 1;
  const total = list.reduce((s, p, i) => s + qtyOf(p, i), 0);
  const stockCodes = useDeereStock ? new Map(list.map(p => [p.code, jdStockCode(p.code, rows)])) : undefined;
  const prices = new Map(list.map((p) => [p.code, partPriceOf(p.code, rows, supply)]));
  const loading = (isFetching && rows.length === 0) || (supplyLoading && !supply);

  const reset = () => { setChosen({}); setRemember(false); };
  const done = (m: "one" | "diagram") => {
    const idx = new Map(list.map((p, i) => [p.code, i]));
    onConfirm(m === "one" ? () => 1 : (p) => qtyOf(p, idx.get(p.code)!), prices, remember ? m : null, stockCodes);
    reset();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { onCancel(); reset(); } }}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FilePlus2 className="h-4 w-4 text-primary" /> {target}에 몇 개 담을까요?</DialogTitle>
          <DialogDescription>
            도면에 적힌 기종별 수량을 누르거나 숫자를 직접 고쳐서 담으세요.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {list.map((p, i) => {
            const r = resolved[i];
            const inv = rows.filter((x) => matchesInventory(p.code, x));
            const stock = inv.reduce((s, x) => s + (x.quantity ?? 0), 0);
            const price = prices.get(p.code);
            const q = qtyOf(p, i);
            return (
              <div key={p.code} className="rounded-lg border p-2.5 space-y-1.5 text-xs">
                <p><span className="font-mono font-semibold">{p.code}</span>{p.name && <span className="text-muted-foreground"> · {p.name}</span>}</p>
                {stockCodes && <p className="text-primary">수리에 담을 번호 · {stockCodes.get(p.code)}</p>}
                {p.catalogRows?.length ? <ModelUsagePanel rows={p.catalogRows} code={p.code} /> : null}
                {r.options.length === 0 && <p className="text-muted-foreground">도면 소요 수량 표시 없음</p>}
                <div className="flex items-center gap-2">
                  <QtyNoteChips note={p.qtyNote} machineModel={machineModel} value={q} onPick={(n) => setChosen((c) => ({ ...c, [p.code]: n }))} className="flex-1" />
                  <label className="ml-auto flex items-center gap-1 shrink-0 text-muted-foreground">
                    수량
                    <Input aria-label={`${p.code} 수량`} inputMode="decimal" value={String(q)}
                      onChange={(e) => setChosen((c) => ({ ...c, [p.code]: Number(e.target.value.replace(/[^0-9.]/g, "")) || 1 }))}
                      className="h-7 w-14 px-1 text-right text-xs" />
                  </label>
                </div>
                {r.notUsed && <p className="text-amber-600 dark:text-amber-400">이 기종에는 「-」로 표시된 부품이에요. 확인 후 담아 주세요.</p>}
                {r.ambiguous && chosen[p.code] == null && <p className="text-amber-600 dark:text-amber-400">기종마다 수량이 달라요. 맞는 기종을 눌러 주세요.</p>}
                <p>
                  {loading ? <span className="text-muted-foreground">재고·가격 확인 중…</span> : (
                    <>
                      {inv.length === 0
                        ? <span className="text-muted-foreground">재고 없음</span>
                        : <>
                            <span className={stock > 0 ? "text-primary font-semibold" : "text-destructive font-semibold"}>재고 {stock}개</span>
                            <span className="text-muted-foreground"> · {inv.map((x) => `${inventoryBranchName(x.branch)} ${x.quantity ?? 0}개${x.location_main ? ` (${[x.location_main, x.location_sub].filter(Boolean).join("/")})` : ""}`).join(", ")}</span>
                          </>}
                      <span> · 판매가 {price == null ? <span className="text-amber-600 dark:text-amber-400">미등록</span> : `${price.price.toLocaleString("ko-KR")}원`}</span>
                      {price?.source === "공급가표" && <span className="text-primary"> (공급가표 기준)</span>}
                    </>
                  )}
                </p>
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button disabled={useDeereStock && isFetching} variant="outline" onClick={() => done("one")}>1개씩 담기{list.length > 1 ? ` (${list.length}개)` : ""}</Button>
          <Button disabled={useDeereStock && isFetching} onClick={() => done("diagram")}>고른 수량으로 담기 ({total}개)</Button>
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
          <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} /> 다음부터 묻지 않고 바로 담기 (기종이 정해진 부품만)
        </label>
      </DialogContent>
    </Dialog>
  );
}

/** 도면 옆에 항상 보이는 현재 견적 목록 */
function EstimateSidePanel({ items, onUpdate, onRemove, target, machineModel }: { items: EstimateItem[]; onUpdate?: (k: string, p: Partial<EstimateItem>) => void; onRemove?: (k: string) => void; target: string; machineModel: string | null }) {
  const isEstimate = target === "견적";
  const t = estimateTotals(items);
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  return (
    <aside className={cn("lg:w-[380px] shrink-0 border-t lg:border-t-0 lg:border-l bg-muted/20 flex flex-col max-h-[28dvh] lg:max-h-none", !items.length && "max-lg:hidden")}>
      <div className="px-3 py-2 pr-12 border-b text-sm font-semibold flex items-center justify-between">
        <span>현재 {target} {items.length}줄</span><span className="text-primary">{won(t.total)}</span>
      </div>
      <div className="flex-1 overflow-y-auto divide-y">
        {items.length === 0 && <p className="p-4 text-xs text-center text-muted-foreground">왼쪽 도면에서 부품 번호를 누르면 여기에 쌓여요.</p>}
        {items.map((it) => (
          <div key={it.key} className="px-3 py-2 text-xs flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate"><span className="text-muted-foreground">{it.item_type}</span> {it.part_code && <span className="font-mono">{it.part_code}</span>} {it.part_name}</p>
              <p className="text-muted-foreground">{it.unit_price ? won(it.unit_price) : <span className="text-amber-600 dark:text-amber-400">단가 미입력</span>}</p>
              {onUpdate && <QtyNoteChips note={it.notes} machineModel={machineModel} value={Number(it.quantity)} onPick={(n) => onUpdate(it.key, { quantity: n })} className="mt-0.5" />}
            </div>
            <Input aria-label="수량" inputMode="decimal" value={String(it.quantity)} onChange={(e) => onUpdate?.(it.key, { quantity: Number(e.target.value.replace(/[^0-9.]/g, "")) || 1 })} className="h-7 w-12 px-1 text-right text-xs" />
            <span className="w-20 text-right tabular-nums font-medium">{won(lineAmount(it))}</span>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="삭제" onClick={() => onRemove?.(it.key)}><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
      </div>
      <div className="px-3 py-2 border-t text-xs text-muted-foreground flex justify-between"><span>부품 {won(t.parts)}</span>{isEstimate && <span>공임 {won(t.labor)}</span>}</div>
    </aside>
  );
}
