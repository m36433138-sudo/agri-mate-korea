import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Copy, Globe, Image as ImageIcon, MapPin, Plus, Tractor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import UsedListingDialog from "@/components/used/UsedListingDialog";
import AddUsedMachineDialog from "@/components/used/AddUsedMachineDialog";
import { SaleProfitBoard } from "@/components/used/SaleProfitBoard";
import { useStockCosts } from "@/components/machines/costData";
import { stockView, type StockView } from "@/lib/saleProfit";
import { MARKET_FEED_URL, kstToday, manwon, useCoverUrls, useUsedListings, won } from "@/components/used/usedData";
import { FUEL_CARD_LABEL, USED_STATUS_LABEL, USED_STATUS_TONE, daysInStock, defaultTitle, usedMatches, usedSummary, type UsedRow } from "@/lib/usedMachines";
import { NO_LOCATION, matchesStorageLocation, storageLocationCounts, storageLocationForSave } from "@/lib/storageLocation";
import { cn } from "@/lib/utils";

type Tab = "stock" | "preparing" | "listed" | "reserved" | "sold" | "hidden";
type View = "listings" | "profit";

/**
 * 중고기계: 중고 재고마다 매물(판매 준비 → 판매중 → 예약 → 판매완료)을 관리하고,
 * 「마켓에 올리기」를 켠 매물은 market-feed 공개 목록으로 market.gwangmun.com에 나간다.
 */
export default function UsedMachinesPage() {
  const { isAdmin, hasPermission } = useUserRole();
  const canEdit = isAdmin || hasPermission("add_machines") || hasPermission("edit_machines");
  // 손익·매출(세금 관리용)은 판매 처리하는 사람과 매입 조회 권한이 본다
  const canSeeProfit = canEdit || hasPermission("view_purchases") || hasPermission("manage_purchases");
  const [params, setParams] = useSearchParams();
  const view: View = canSeeProfit && params.get("view") === "profit" ? "profit" : "listings";
  const setView = (v: View) => {
    const n = new URLSearchParams(params);
    if (v === "profit") n.set("view", "profit"); else n.delete("view");
    setParams(n, { replace: true });
  };
  const [tab, setTab] = useState<Tab>("stock");
  const [q, setQ] = useState("");
  // 보관 위치 필터 (재고 탭에서만): "" = 전체
  const [loc, setLoc] = useState("");
  const [limit, setLimit] = useState(60);
  const [addOpen, setAddOpen] = useState(false);
  const openId = params.get("machine");
  const setOpen = (machineId: string | null) => {
    const n = new URLSearchParams(params);
    if (machineId) n.set("machine", machineId); else n.delete("machine");
    setParams(n, { replace: true });
  };

  const { data: rows = [], isLoading } = useUsedListings();
  const today = kstToday();
  const s = useMemo(() => usedSummary(rows), [rows]);
  // 재고 원가 (매입가 + 정비 부품·공임 + 운송·기타): 손익을 볼 수 있는 사람에게만
  const { data: stockRaw } = useStockCosts(canSeeProfit);
  const costs = useMemo(() => new Map((stockRaw ?? []).map((r) => [r.machine_id, stockView(r)] as const)), [stockRaw]);
  const stockCost = useMemo(() => {
    if (!stockRaw) return null;
    let cost = 0, expected = 0, expectedCount = 0, service = 0;
    for (const r of rows) {
      if (!["preparing", "listed", "reserved"].includes(r.status)) continue;
      const v = costs.get(r.machine_id);
      cost += v ? v.cost : Number(r.machines?.purchase_price) || 0;
      if (v) { service += v.repair.parts + v.repair.labor; if (v.expected != null) { expected += v.expected; expectedCount++; } }
    }
    return { cost, expected, expectedCount, service };
  }, [rows, costs, stockRaw]);
  const stockTab = tab !== "sold" && tab !== "hidden";
  const inTab = useMemo(() => rows.filter((r) => (tab === "stock" ? ["preparing", "listed", "reserved"].includes(r.status) : r.status === tab)), [rows, tab]);
  const locChips = useMemo(() => storageLocationCounts(inTab.map((r) => r.machines?.storage_location)), [inTab]);
  const shown = useMemo(() => inTab.filter((r) => usedMatches(r, q) && (!stockTab || matchesStorageLocation(r.machines?.storage_location, loc)))
    .sort((a, b) => (a.machines?.entry_date ?? "").localeCompare(b.machines?.entry_date ?? "")), [inTab, q, stockTab, loc]);
  useEffect(() => setLimit(60), [tab, q, loc]);
  const visible = shown.slice(0, limit);
  const { data: covers } = useCoverUrls(visible);
  const open = rows.find((r) => r.machine_id === openId) ?? null;

  const copyFeed = async () => {
    try { await navigator.clipboard.writeText(MARKET_FEED_URL); toast.success("주소를 복사했어요"); } catch { toast.error("복사하지 못했어요"); }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="중고기계"
        sub={view === "profit" ? "손익 = 판매가 − (매입가 + 부품대금 + 공임 + 운송비 + 기타)" : isLoading ? "불러오는 중…" : <>재고 {s.inStock}대 · 판매중 {s.by.listed}대 · 마켓에 올림 {s.onMarket}대</>}
        actions={<>
          <Button asChild variant="outline" className="h-11 rounded-full bg-card gap-1.5 hidden sm:inline-flex"><Link to="/machines"><Tractor className="h-4 w-4" />기계관리</Link></Button>
          {canEdit && <Button className="h-11 rounded-full px-5 gap-1.5" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" />중고 입고</Button>}
        </>}
      />

      {canSeeProfit && (
        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          <Segmented<View> label="보기" value={view} onChange={setView} options={[{ value: "listings", label: "매물" }, { value: "profit", label: "손익·매출" }]} />
        </div>
      )}

      {view === "profit" ? <SaleProfitBoard canEdit={canEdit} /> : <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[
          ["중고 재고", `${s.inStock}대`, `판매 준비 ${s.by.preparing} · 판매중 ${s.by.listed} · 예약 ${s.by.reserved}`],
          ["마켓에 올림", `${s.onMarket}대`, "market.gwangmun.com"],
          ...(stockCost ? [
            ["재고 원가 합계", won(stockCost.cost), stockCost.service ? `매입가 + 정비 ${won(stockCost.service)} + 운송·기타` : "매입가 + 정비 부품·공임 + 운송·기타"],
            ["판매 희망가 합계", won(s.asking), stockCost.expectedCount ? `예상 손익 ${stockCost.expected >= 0 ? "+" : ""}${won(stockCost.expected)} (${stockCost.expectedCount}대)` : s.priced ? `가격 넣은 ${s.priced}대` : "가격 넣은 매물이 없어요"],
          ] : [
            ["재고 매입가 합계", won(s.stockCost), "판매 안 된 중고"],
            ["판매 희망가 합계", won(s.asking), s.priced ? `가격 넣은 ${s.priced}대 · 예상 차익 ${s.margin >= 0 ? "+" : ""}${won(s.margin)}` : "가격 넣은 매물이 없어요"],
          ]),
        ].map(([l, v, sub]) => (
          <div key={l} className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{l}</p>
            <p className="text-lg sm:text-xl font-extrabold tabular-nums truncate">{v}</p>
            <p className="text-[11px] text-muted-foreground truncate">{sub}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col xl:flex-row xl:items-center gap-2">
        <SearchField value={q} onChange={setQ} placeholder="모델, 제조번호, 제목, 전 주인, 위치" className="xl:max-w-md" />
        <div className="overflow-x-auto -mx-4 px-4 xl:mx-0 xl:px-0">
          <Segmented<Tab> label="상태" value={tab} onChange={setTab} options={[
            { value: "stock", label: `재고 ${s.inStock}` }, { value: "preparing", label: `판매 준비 ${s.by.preparing}` }, { value: "listed", label: `판매중 ${s.by.listed}` },
            { value: "reserved", label: `예약 ${s.by.reserved}` }, { value: "sold", label: `판매완료 ${s.by.sold}` }, { value: "hidden", label: `숨김 ${s.by.hidden}` },
          ]} />
        </div>
      </div>

      {stockTab && inTab.length > 0 && (
        // 어디 있는지: 장흥 얀마 · 강진 축사 · 강진 얀마 (+ 직접 적은 곳, 안 적은 기계)
        <div role="group" aria-label="보관 위치" className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5">
          <MapPin className="h-4 w-4 text-muted-foreground shrink-0 self-center" />
          {[{ label: "", count: inTab.length }, ...locChips].map((c) => {
            const on = loc === c.label;
            return (
              <button key={c.label || "all"} type="button" aria-pressed={on} onClick={() => setLoc(on && c.label ? "" : c.label)}
                className={cn("h-8 shrink-0 rounded-full border px-3 text-xs whitespace-nowrap tabular-nums transition-colors",
                  on ? "border-primary bg-primary/10 text-primary font-semibold" : "bg-card text-muted-foreground hover:text-foreground",
                  c.label === NO_LOCATION && !on && "border-dashed")}>
                {c.label || "전체 위치"} {c.count}
              </button>
            );
          })}
        </div>
      )}

      {isLoading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-72 rounded-3xl" />)}</div>
        : shown.length === 0 ? (
          <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground space-y-2">
            <p>{q ? "찾는 매물이 없어요." : loc && stockTab ? `「${loc}」에 있는 매물이 없어요.` : tab === "stock" ? "중고 재고가 없어요." : `${USED_STATUS_LABEL[tab]} 매물이 없어요.`}</p>
            {tab === "stock" && !q && <p className="text-xs">사 온 중고는 「중고 입고」로, 손님 기계를 받아 오면 기계 상세의 「중고 인수」로 등록하면 여기 생겨요.</p>}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((r) => <UsedCard key={r.id} r={r} cover={covers?.get(r.machine_id)} today={today} cost={r.status === "sold" ? undefined : costs.get(r.machine_id)} onOpen={() => setOpen(r.machine_id)} />)}
          </div>
        )}
      <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((n) => n + 60)} />

      <section className="rounded-3xl border bg-card p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <Globe className="h-6 w-6 text-primary shrink-0" />
        <div className="flex-1 min-w-0 text-sm">
          <p className="font-semibold">market.gwangmun.com 연동</p>
          <p className="text-xs text-muted-foreground">매물에서 「마켓에 올리기」를 켠 것만 공개 목록에 나가요 (사진은 고른 것만, 매입가·최저가·메모·고객은 안 나감). 기계를 판매 처리하면 판매완료로 바뀌고 30일 뒤 목록에서 빠져요.</p>
        </div>
        {isAdmin && <Button variant="outline" size="sm" className="gap-1 shrink-0" onClick={copyFeed}><Copy className="h-4 w-4" />공개 목록 주소 복사</Button>}
      </section>
      </>}

      {open && <UsedListingDialog row={open} canEdit={canEdit} canSeeCosts={canSeeProfit} onOpenChange={(v) => !v && setOpen(null)} />}
      <AddUsedMachineDialog open={addOpen} onOpenChange={setAddOpen} onCreated={(id) => setOpen(id)} />
    </div>
  );
}

function UsedCard({ r, cover, today, cost, onOpen }: { r: UsedRow; cover?: string; today: string; cost?: StockView; onOpen: () => void }) {
  const m = r.machines;
  const days = daysInStock(m?.entry_date, r.status === "sold" ? r.sold_at : null, today);
  const machine = { model_name: m?.model_name ?? null, manufacturer: m?.manufacturer ?? null, classification: m?.classification ?? null };
  const specs = [r.model_year && `${r.model_year}년식`, r.hours != null && `${r.hours.toLocaleString("ko-KR")}시간`, r.horsepower && `${r.horsepower}마력`, r.rows_count && `${r.rows_count}조`].filter(Boolean);
  const stale = r.status !== "sold" && (days ?? 0) > 90;
  return (
    <button type="button" onClick={onOpen} className="text-left rounded-3xl border bg-card overflow-hidden hover:shadow-md transition-shadow flex flex-col">
      <div className="relative aspect-[4/3] bg-muted">
        {cover ? <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" /> : <div className="h-full w-full flex flex-col items-center justify-center gap-1 text-muted-foreground text-xs"><ImageIcon className="h-6 w-6" />사진 없음</div>}
        <span className={cn("absolute top-2 left-2 rounded-full px-2.5 py-0.5 text-xs font-semibold backdrop-blur", USED_STATUS_TONE[r.status])}>{USED_STATUS_LABEL[r.status]}</span>
        {r.publish_market && r.status !== "hidden" && <span className="absolute top-2 right-2 rounded-full bg-primary text-primary-foreground px-2 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1"><Globe className="h-3 w-3" />마켓</span>}
        {r.status !== "sold" && storageLocationForSave(m?.storage_location) && (
          <span className="absolute bottom-2 left-2 rounded-full bg-black/60 text-white px-2 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{storageLocationForSave(m?.storage_location)}</span>
        )}
        {r.photo_ids.length > 0 && <span className="absolute bottom-2 right-2 rounded-full bg-black/60 text-white px-2 py-0.5 text-[11px]">사진 {r.photo_ids.length}</span>}
      </div>
      <div className="p-3 space-y-1 flex-1">
        <p className="font-bold leading-snug line-clamp-2">{r.title?.trim() || defaultTitle(r, machine)}</p>
        <p className="text-lg font-extrabold text-primary tabular-nums">{manwon(r.asking_price)}{r.asking_price && r.price_negotiable ? <span className="ml-1 text-[11px] font-normal text-muted-foreground">협의</span> : null}</p>
        <p className="text-xs text-muted-foreground truncate">{specs.length ? specs.join(" · ") : "연식·시간 미입력"}</p>
        <p className="text-xs truncate flex items-center gap-1.5">
          <span className="text-muted-foreground">전 주인</span><span className="font-medium">{r.prev_owner_name || "미입력"}</span>
          {r.status !== "sold" && r.fuel_card_status === "pending" && <span className="ml-auto shrink-0 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-semibold">{FUEL_CARD_LABEL.pending}</span>}
        </p>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground pt-1">
          <span className={cn("tabular-nums", stale && "text-rose-600 dark:text-rose-400 font-semibold")}>{r.status === "sold" ? `판매 ${r.sold_at?.slice(0, 10) ?? ""}` : `입고 ${days ?? "-"}일째`}</span>
          {cost && cost.purchase != null ? <span>· 원가 {manwon(cost.cost)}</span> : <span>· 매입 {won(m?.purchase_price)}</span>}
          {r.region && <span className="ml-auto truncate">{r.region.replace("전남 ", "")}</span>}
        </div>
        {cost && (cost.repair.count > 0 || cost.expected != null) && (
          <p className="text-[11px] flex items-center gap-1.5 tabular-nums">
            {cost.repair.count > 0 && <span className="text-sky-700 dark:text-sky-300">정비 {cost.repair.count}건 {won(cost.repair.parts + cost.repair.labor)}</span>}
            {cost.expected != null && <span className={cn("ml-auto font-semibold", cost.expected < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300")}>예상 손익 {cost.expected < 0 ? "−" : "+"}{cost.expected ? manwon(Math.abs(cost.expected)) : "0원"}</span>}
          </p>
        )}
      </div>
    </button>
  );
}
