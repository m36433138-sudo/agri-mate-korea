import { jdVariants } from "@/lib/partSearch";
import type { CatalogRow } from "@/lib/yanmarCatalog";
import { ModelUsagePanel } from "./ModelUsagePanel";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import PartTipsDialog from "@/components/parts/PartTipsDialog";
import { Camera, Lightbulb, MapPin, Wrench, Package, Image as ImageIcon, FileImage, GitBranch } from "lucide-react";
import { brandOf, modelsOf } from "@/lib/diagramModelGroup";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useMemo, useState } from "react";
import { cart, useCart } from "@/lib/partOrderCart";
import PartOrderCartDialog from "./PartOrderCartDialog";
import { exactRows } from "@/lib/designChange";
import { partPriceOf, SimilarPartList, useSupplyPrices } from "./PartsStockList";
import { usePartStock } from "./partStockData";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { LocationPhotos } from "@/components/partReceipts/LocationPhotos";
import { PartPhotoDialog, PartPhotoStrip } from "./PartPhotos";
import { usePartPhotos } from "./photoMarkData";
import { partPhotos, photoKey } from "@/lib/photoMatch";
import ServiceNotes from "@/components/serviceNotes/ServiceNotes";
import { PartErrorCodes } from "@/components/serviceNotes/PartErrorCodes";
import { modelsIn } from "@/lib/serviceNotes";

const db = supabase as any;

type Props = {
  partCode: string | null;
  partName: string | null;
  catalogRows?: CatalogRow[];
  onSelectRow?: (row: CatalogRow) => void;
  deere?: boolean;
  quantityNote?: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  diagramUrl?: string | null;
  diagramTitle?: string | null;
  highlight?: { x: number; y: number; w: number; h: number } | null;
  currentDiagramId?: string;
  /** 보고 있는 도면·사진의 기종: 같은 기종에서 찍은 실물 사진을 먼저 보여 준다 */
  modelName?: string | null;
  /** 보고 있는 도면이 기계의 어느 자리인가: 그 자리의 정비 자료도 같이 보여 준다 */
  notePlace?: { places: string[]; models: string[] } | null;
  onOpenDiagram?: (diagramId: string) => void;
};

type UsageRow = {
  date: string | null;
  machine: string;
  serial: string;
  customer: string | null;
  technician: string | null;
  qty: number;
  source: "수리이력";
};

const won = (n: number | null | undefined) => (n == null ? "—" : `${n.toLocaleString("ko-KR")}원`);

export default function PartDetailSheet({ partCode, partName, quantityNote, catalogRows, onSelectRow, deere, open, onOpenChange, diagramUrl, diagramTitle, highlight, currentDiagramId, modelName, notePlace, onOpenDiagram }: Props) {
  const [tipsOpen, setTipsOpen] = useState(false);
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const cartItems = useCart();
  const inCart = cartItems.find((x) => x.partCode === partCode);

  const { data: photos = [], isLoading: photoLoading } = useQuery<{ url: string; content: string }[]>({
    queryKey: ["diagram-part-photos", partCode],
    enabled: open && !!partCode,
    queryFn: async () => {
      const { data, error } = await db
        .from("part_tips")
        .select("content, photo_paths")
        .in("part_code", jdVariants(partCode!))
        .order("created_at", { ascending: false });
      if (error) throw error;
      const paths: string[] = (data || []).flatMap((t: any) => t.photo_paths || []);
      if (paths.length === 0) return [];
      const { data: signed } = await supabase.storage.from("part-photos").createSignedUrls(paths, 3600);
      const map: Record<string, string> = {};
      (signed || []).forEach((s) => { if (s.path && s.signedUrl) map[s.path] = s.signedUrl; });
      return (data || []).flatMap((t: any) =>
        (t.photo_paths || []).filter((p: string) => map[p]).map((p: string) => ({ url: map[p], content: t.content }))
      );
    },
  });

  // 기계 사진에서 도면과 맞춰 둔 실물 사진 (지금 보고 있는 사진은 뺀다)
  const photoRows = usePartPhotos(partCode ? [partCode] : [], open);
  const real = useMemo(() => (partCode ? partPhotos(photoRows, modelName ?? null, currentDiagramId).get(photoKey(partCode)) ?? [] : []), [photoRows, partCode, modelName, currentDiagramId]);
  const [realOf, setRealOf] = useState<string | null>(null);

  const asked = useMemo(() => (partCode ? [{ code: partCode, name: partName }] : []), [partCode, partName]);
  const stock = usePartStock(asked, open);
  const invReady = !!partCode && stock.ready(partCode);
  const inventory = invReady ? exactRows(partCode!, stock.rows) : [];
  const similar = invReady ? stock.similarOf(partCode!) : [];

  const { data: supply } = useSupplyPrices(partCode ? [partCode] : [], open && !!partCode);
  const price = partCode ? partPriceOf(partCode, stock.rows, supply) : null;
  const { data: usage = [], isLoading: usageLoading } = useQuery<UsageRow[]>({
    queryKey: ["diagram-part-usage", partCode],
    enabled: open && !!partCode,
    queryFn: async () => {
      const rows: UsageRow[] = [];

      // 수리이력 (repairs + repair_parts → parts.part_number) 기반
      const { data: rps, error } = await db
        .from("repair_parts")
        .select("quantity, repairs(repair_date, technician, machines(model_name, serial_number)), parts!inner(part_number, part_name)")
        .in("parts.part_number", jdVariants(partCode!))
        .limit(30);
      if (error) throw error;
      (rps || []).forEach((r: any) => {
        const rep = r.repairs || {};
        rows.push({
          date: rep.repair_date || null,
          machine: rep.machines?.model_name || "—",
          serial: rep.machines?.serial_number || "",
          customer: null,
          technician: rep.technician || null,
          qty: r.quantity ?? 0,
          source: "수리이력",
        });
      });

      rows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      return rows.slice(0, 30);
    },
  });

  const { data: usedIn = [] } = useQuery<{ model: string; diagrams: { id: string; title: string }[] }[]>({
    queryKey: ["diagram-part-models", partCode],
    enabled: open && !!partCode,
    queryFn: async () => {
      const { data, error } = await db
        .from("diagram_hotspots")
        .select("diagram_id, diagrams!diagram_hotspots_diagram_id_fkey(id, title, model_name, manufacturer, catalog_edition)")
        .in("part_code", jdVariants(partCode!))
        .limit(500);
      if (error) throw error;
      const groups = new Map<string, Map<string, string>>();
      (data || []).forEach((r: any) => {
        const d = r.diagrams;
        if (!d) return;
        modelsOf(d.model_name).forEach((name) => {
          const m = [brandOf(d.manufacturer), name, d.catalog_edition].filter(Boolean).join(" · ");
          if (!groups.has(m)) groups.set(m, new Map());
          groups.get(m)!.set(d.id, d.title);
        });
      });
      return Array.from(groups.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([model, ds]) => ({ model: model || "기종 미지정", diagrams: Array.from(ds, ([id, title]) => ({ id, title })) }));
    },
  });

  const totalUsed = usage.reduce((s, u) => s + (u.qty || 0), 0);

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader className="space-y-1 pr-12 text-left">
            <SheetTitle className="font-mono text-base flex items-center gap-2 flex-wrap">
              <Package className="h-4 w-4 text-primary shrink-0" />
              {partCode}
            </SheetTitle>
            {partName && <p className="text-sm text-muted-foreground">{partName}</p>}
            {quantityNote && <p className="text-sm"><span className="text-muted-foreground">소요 수량 </span><span className="font-semibold text-primary">{quantityNote}</span></p>}
            <Button
              variant="outline"
              size="sm"
              className="w-fit gap-1.5 mt-1"
              onClick={() => setTipsOpen(true)}
            >
              <Lightbulb className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /> 부품 팁 · 사진 보기
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  if (!partCode) return;
                  cart.add({ partCode, partName: partName || inventory[0]?.part_name || "", qty: 1, model: diagramTitle?.split(" ")[0], unitPrice: price?.price ?? null });
                  toast.success(`${partCode} 담았어요`, { description: "담은 부품들의 위치를 한꺼번에 볼 수 있어요.", action: { label: "위치 보기", onClick: () => setCartOpen(true) } });
                }}
              >
                <Plus className="h-3.5 w-3.5" /> {inCart ? `하나 더 담기 · 현재 ${inCart.qty}개` : "담기"}
              </Button>
              {cartItems.length > 0 && (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setCartOpen(true)}>
                  <MapPin className="h-3.5 w-3.5 text-primary" /> 담은 부품 {cartItems.length}개 위치 보기
                </Button>
              )}
            </div>
          </SheetHeader>

          {real.length > 0 && (
            <section className="mt-4 space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <Camera className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> 실물 사진
                <span className="text-xs font-normal text-muted-foreground">{real.length}장 · 누르면 크게 보여요</span>
              </h3>
              <PartPhotoStrip onPick={setRealOf} tiles={real.map((p) => ({ key: p.photo.id, of: p, label: p.photo.title }))} />
            </section>
          )}
          {deere && partCode && <div className="mt-3 flex flex-wrap gap-2 text-xs text-primary">
            <a className="rounded-lg border p-2" href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent("John Deere " + partCode.replace(/^JD-/i, ""))}`} target="_blank" rel="noopener noreferrer">부품 이미지 검색 ↗</a>
            <a className="rounded-lg border p-2" href="https://partscatalog.deere.com/jdrc/" target="_blank" rel="noopener noreferrer">존디어 공식 카탈로그 ↗</a>
          </div>}
          {catalogRows && partCode && <ModelUsagePanel rows={catalogRows} code={partCode} onSelect={onSelectRow} />}
          {/* 재고 정보 */}
          <section className="mt-4 space-y-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> 재고 · 위치 · 가격
            </h3>
            {price?.source === "공급가표" && (
              <p className="text-sm border rounded-lg p-2.5 border-primary/40">
                <span className="text-muted-foreground">공급가표 기준 매출가 </span><span className="font-semibold text-primary">{won(price.price)}</span>
                <span className="block text-[11px] text-muted-foreground">부품관리에 매출가가 없어 얀마 공급가 × 1.1 × 1.35로 계산했어요.</span>
              </p>
            )}
            {stock.isError ? (
              <p role="alert" className="text-sm text-destructive">재고를 불러오지 못했어요. <Button variant="ghost" size="sm" onClick={() => void stock.refetch()}>다시 시도</Button></p>
            ) : !invReady ? (
              <Skeleton className="h-24 w-full rounded-lg" />
            ) : inventory.length === 0 ? (
              <p className="text-sm text-muted-foreground border rounded-lg p-3">
                재고 목록에 이 부품번호가 없습니다.
              </p>
            ) : (
              inventory.map((inv) => {
                const loc = [inv.location_main, inv.location_sub].filter(Boolean).join(" / ");
                const inStock = (inv.quantity ?? 0) > 0;
                return (
                  <div key={inv.id} className="border rounded-2xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="rounded-full text-sm px-2.5">{inv.branch}</Badge>
                      <span className={`text-base font-extrabold tabular-nums ${inStock ? "" : "text-destructive"}`}>
                        재고 {inv.quantity ?? 0}개
                      </span>
                    </div>
                    {/* 창고에서 바로 찾을 수 있게 위치를 가장 크게 */}
                    <div className={`flex items-center gap-3 rounded-xl px-3.5 py-3 ${loc ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                      <MapPin className="h-6 w-6 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium opacity-80">재고 위치</p>
                        <p className="text-xl sm:text-2xl font-extrabold leading-tight break-words">{loc || "위치 미등록"}</p>
                      </div>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span>매출가 <b className="tabular-nums">{won(inv.sales_price)}</b></span>
                      <span className="text-muted-foreground text-xs tabular-nums">매입 {won(inv.purchase_price)}</span>
                    </div>
                    <p className="text-xs font-mono text-muted-foreground break-all">{inv.part_code}{inv.part_name ? ` · ${inv.part_name}` : ""}</p>
                  </div>
                );
              })
            )}
            {/* 설계 변경으로 한두 자리 바뀐 번호의 재고·위치 */}
            <SimilarPartList similar={similar} />
          </section>


          {open && partCode && (
            <div className="mt-4 space-y-3">
              <ServiceNotes key={partCode} places={notePlace?.places} models={notePlace?.models ?? modelsIn(modelName)} codes={[partCode]} name={partName} first={4} />
              <PartErrorCodes code={partCode} />
            </div>
          )}

          {/* 적재 위치 사진 (직원끼리 공유) */}
          {partCode && (
            <section className="mt-4 space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-primary" /> 적재 위치 사진
              </h3>
              <LocationPhotos
                partCode={partCode}
                branch={(inventory.find((i) => (i.quantity ?? 0) > 0)?.branch ?? inventory[0]?.branch ?? "장흥") as string}
                location={inventory.find((i) => (i.quantity ?? 0) > 0)?.location_main ?? inventory[0]?.location_main ?? null}
              />
            </section>
          )}

          <PartOrderCartDialog open={cartOpen} onOpenChange={setCartOpen} />

          {/* 부품 사진 */}
          <section className="mt-4 space-y-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /> 부품 사진
            </h3>
            {photoLoading ? (
              <Skeleton className="h-20 w-full rounded-lg" />
            ) : photos.length === 0 ? (
              <p className="text-sm text-muted-foreground border rounded-lg p-3">
                등록된 사진이 없습니다. 위 「부품 팁 · 사진 보기」에서 추가할 수 있어요.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {photos.map((p, i) => (
                  <button key={i} type="button" onClick={() => setZoomUrl(p.url)} className="aspect-square rounded-lg overflow-hidden border bg-muted">
                    <img src={p.url} alt={p.content || partCode || ""} className="w-full h-full object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 도면 위치 */}
          {diagramUrl && (
            <section className="mt-5 space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <FileImage className="h-3.5 w-3.5 text-primary" /> 도면{diagramTitle ? ` · ${diagramTitle}` : ""}
              </h3>
              <button type="button" onClick={() => setZoomUrl(diagramUrl)} className="relative block w-full rounded-lg overflow-hidden border bg-card">
                <img src={diagramUrl} alt={diagramTitle || "도면"} className="w-full h-auto block" />
                {highlight && (
                  <span
                    className="absolute border-2 border-primary bg-primary/25 rounded-sm"
                    style={{ left: `${highlight.x}%`, top: `${highlight.y}%`, width: `${highlight.w}%`, height: `${highlight.h}%` }}
                  />
                )}
              </button>
            </section>
          )}

          {/* 수리 사용 이력 */}
          <section className="mt-5 space-y-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <Wrench className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" /> 수리 사용 이력
              {totalUsed > 0 && (
                <span className="text-xs font-normal text-muted-foreground">(누적 {totalUsed}개)</span>
              )}
            </h3>
            {usageLoading ? (
              <div className="space-y-2">{[1, 2].map((i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div>
            ) : usage.length === 0 ? (
              <p className="text-sm text-muted-foreground border rounded-lg p-3">
                이 부품이 사용된 수리 기록이 아직 없습니다.
              </p>
            ) : (
              usage.map((u, i) => (
                <div key={i} className="border rounded-lg p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{u.date || "날짜 미상"}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">{u.source}</Badge>
                      <span className="text-xs font-semibold">×{u.qty}</span>
                    </div>
                  </div>
                  <p className="text-sm font-medium truncate">
                    {u.machine}{u.serial ? ` (${u.serial})` : ""}
                  </p>
                  {(u.customer || u.technician) && (
                    <p className="text-xs text-muted-foreground">
                      {u.customer ? `고객: ${u.customer}` : ""}
                      {u.customer && u.technician ? " · " : ""}
                      {u.technician ? `기사: ${u.technician}` : ""}
                    </p>
                  )}
                </div>
              ))
            )}
          </section>
          {/* 사용 기종 분기 */}
          {usedIn.length > 0 && (
            <section className="mt-5 space-y-2 pb-6">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <GitBranch className="h-3.5 w-3.5 text-primary" /> 사용 기종
                {usedIn.length > 1 && <span className="text-xs font-normal text-muted-foreground">({usedIn.length}개 기종 공용)</span>}
              </h3>
              {usedIn.map((g) => (
                <div key={g.model} className="border rounded-lg p-2.5 space-y-1.5">
                  <Badge variant="outline">{g.model}</Badge>
                  <div className="flex flex-col gap-1">
                    {g.diagrams.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        disabled={!onOpenDiagram || d.id === currentDiagramId}
                        onClick={() => { onOpenDiagram?.(d.id); onOpenChange(false); }}
                        className="text-left text-xs text-muted-foreground hover:text-primary disabled:hover:text-muted-foreground truncate"
                      >
                        {d.id === currentDiagramId ? "• (현재) " : "→ "}{d.title}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}

        </SheetContent>
      </Sheet>

      {realOf && partCode && open && (
        <PartPhotoDialog part={{ code: partCode, name: partName }} photos={real} start={realOf} onClose={() => setRealOf(null)}
          onOpenPhoto={onOpenDiagram && ((id) => { setRealOf(null); onOpenDiagram(id); onOpenChange(false); })} />
      )}

      <Dialog open={!!zoomUrl} onOpenChange={(v) => !v && setZoomUrl(null)}>
        <DialogContent className="max-w-4xl p-2">
          {zoomUrl && <img src={zoomUrl} alt="확대" className="w-full h-auto max-h-[85vh] object-contain" />}
        </DialogContent>
      </Dialog>

      {partCode && (
        <PartTipsDialog
          partCode={partCode}
          partName={partName || partCode}
          open={tipsOpen}
          onOpenChange={setTipsOpen}
        />
      )}
    </>
  );
}
