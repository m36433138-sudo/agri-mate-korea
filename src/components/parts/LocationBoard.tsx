import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, GitBranch, Lightbulb, Map as MapIcon, MapPin, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterChips, ShowMore } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { cn } from "@/lib/utils";
import { bayQuery, bayRange, columnQuery, groupSpots, kinds, stockedKinds, type LocBay, type LocColumn, type LocEntry, type LocHit, type LocIndex } from "@/lib/partLocation";
import { useLocationParts, type Branch, type InventoryItem } from "./locationData";

const n = (v: number) => v.toLocaleString("ko-KR");
/** 이보다 적은 부품이 적힌 열은 접어 둔다 (잘못 적힌 열 이름이 많다) */
const SMALL_COLUMN = 5;
const STEP = 100;

function ColumnTile({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="min-w-0 rounded-xl border bg-card px-2 py-2.5 text-center transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="block truncate text-base font-bold leading-tight">{title}</span>
      <span className="mt-0.5 block truncate text-[11px] tabular-nums text-muted-foreground">{sub}</span>
    </button>
  );
}

/** 검색하기 전: 이 창고의 열 목록. 누르면 그 열의 부품이 위치 순서로 나온다. */
export function LocationColumns({ index, onSearch }: { index: LocIndex; onSearch: (text: string) => void }) {
  const [all, setAll] = useState(false);
  const big = index.columns.filter((c) => kinds(c.entries) >= SMALL_COLUMN);
  const small = index.columns.length - big.length;
  if (!index.columns.length) return null;
  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-semibold">위치로 찾기</h2>
        <p className="text-xs text-muted-foreground">열을 누르거나 검색칸에 「Q1-4」처럼 적어요</p>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-10">
        {(all ? index.columns : big).map((c) => <ColumnTile key={c.col} title={c.col} sub={`${n(kinds(c.entries))}종`} onClick={() => onSearch(columnQuery(c.col))} />)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>위치를 안 적은 부품 {n(index.none)}종</span>
        {small > 0 && <Button variant="ghost" size="sm" className="h-9 px-2 text-xs" onClick={() => setAll((v) => !v)}>{all ? "적게 적힌 열 접기" : `적게 적힌 열 ${small}개 더 보기`}</Button>}
      </div>
    </section>
  );
}

type RowActions = {
  onEdit: (item: InventoryItem) => void;
  onFamily: (code: string) => void;
  onDiagram?: (code: string) => void;
  onTips: (item: InventoryItem) => void;
};

function PartRow({ entry, spotName, item, loading, held, actions }: { entry: LocEntry; spotName: string; item?: InventoryItem; loading: boolean; held?: number; actions: RowActions }) {
  const qty = item?.quantity ?? entry.qty;
  const low = qty > 0 && qty < (item?.min_stock ?? 1);
  const elsewhere = item ? [item.location_main, item.location_sub].map((v) => v?.trim()).filter((v): v is string => !!v && v !== entry.raw) : [];
  const odd = entry.raw.toUpperCase() !== spotName;
  return (
    <li className="flex items-center gap-2 py-2">
      <div className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", qty <= 0 && "opacity-60")}>
        {item ? <p className="text-[15px] font-semibold leading-snug">{item.part_name}</p> : loading ? <Skeleton className="h-5 w-32" /> : null}
        <p className="font-mono text-xs text-muted-foreground">{entry.code}{item?.alt_part_code && <span className="font-sans"> · 설계변경코드 {item.alt_part_code}</span>}</p>
        {(odd || elsewhere.length > 0) && (
          <p className="text-xs text-muted-foreground">{[odd && `적힌 위치 ${entry.raw}`, elsewhere.length > 0 && `다른 위치 ${elsewhere.join(", ")}`].filter(Boolean).join(" · ")}</p>
        )}
      </div>
      {item?.sales_price != null && <p className="hidden shrink-0 text-xs tabular-nums text-muted-foreground md:block">{n(item.sales_price)}원</p>}
      <div className="w-14 shrink-0 text-right">
        <p className={cn("text-lg font-bold leading-none tabular-nums", qty <= 0 ? "text-muted-foreground" : low && "text-destructive")}>{n(qty)}<span className="ml-0.5 text-xs font-normal text-muted-foreground">개</span></p>
        {!!held && <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">빼놓음 {held}</span>}
      </div>
      <MoreMenu label={`${entry.code} 더 보기`} className="h-10 w-9 border-0 bg-transparent"
        actions={[
          { label: "관련 품번", icon: GitBranch, onSelect: () => actions.onFamily(entry.code) },
          actions.onDiagram && { label: "도면", icon: MapIcon, onSelect: () => actions.onDiagram?.(entry.code) },
          item && { label: "팁·사진", icon: Lightbulb, onSelect: () => actions.onTips(item) },
          item && { label: "수정", icon: Pencil, onSelect: () => actions.onEdit(item) },
        ]} />
    </li>
  );
}

/** 위치 검색 결과: 고른 자리의 부품 + 그 열(앞 번호)의 위치 번호를 숫자 순서대로 */
export function LocationBoard({ branch, hit, onSearch, held, ...actions }: { branch: Branch; hit: LocHit; onSearch: (text: string) => void; held: Map<string, number> } & RowActions) {
  const { column } = hit;
  const bay = hit.kind === "column" ? null : hit.bay;
  const [stockedOnly, setStockedOnly] = useState(false);
  const place = `${branch}|${column.col}|${bay ? String(bay.token) : ""}`;
  // 다른 열·앞 번호로 옮기면 처음부터 다시 그린다
  const [more, setMore] = useState({ place, shown: STEP });
  const shown = more.place === place ? more.shown : STEP;

  const base = bay?.entries ?? column.entries;
  const list = useMemo(() => (stockedOnly ? base.filter((e) => e.qty > 0) : base), [base, stockedOnly]);
  const visible = list.slice(0, shown);
  const spot = hit.kind === "spot" ? hit.spot : [];
  const spotKeys = new Set(spot.map((e) => e.key));
  const codes = [...new Set([...spot, ...visible].map((e) => e.code))];
  const parts = useLocationParts(branch, codes);

  const numbered = column.bays.filter((b) => b.token !== null);
  const at = bay ? column.bays.indexOf(bay) : -1;
  const row = (e: LocEntry, name: string) => (
    <PartRow key={`${e.key}|${e.code}`} entry={e} spotName={name} item={parts.data?.get(e.code)} loading={parts.isFetching} held={held.get(e.code)} actions={actions} />
  );
  const title = bay ? bay.name : `${column.col}열`;

  return (
    <div className="space-y-4">
      {hit.kind === "spot" && (
        <Card className="border-primary/40 p-4">
          <h2 className="flex items-center gap-1.5 text-primary">
            <MapPin className="h-5 w-5 shrink-0" />
            <span className="text-xl font-bold">{hit.name}</span>
            <span className="text-sm font-semibold">{branch} · 부품 {n(kinds(spot))}종</span>
          </h2>
          <ul className="mt-1 divide-y">{spot.map((e) => row(e, hit.name.toUpperCase()))}</ul>
        </Card>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold">{branch} {title}{hit.kind === "spot" && " 전체"}</h2>
            <p role="status" className="text-xs text-muted-foreground tabular-nums">
              {[bay ? bay.from !== null && `${n(bay.from)} ~ ${n(bay.to ?? bay.from)}번` : bayRange(column), `부품 ${n(kinds(base))}종`, `재고 있는 것 ${n(stockedKinds(base))}종`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Button variant="outline" aria-pressed={stockedOnly} className={cn("h-9 rounded-full px-3 text-[13px]", stockedOnly ? "border-primary bg-primary/10 text-primary" : "bg-card text-muted-foreground")} onClick={() => setStockedOnly((v) => !v)}>
            재고 있는 것만
          </Button>
        </div>
        {hit.kind === "bay" && hit.missing && <p className="rounded-xl bg-muted px-3 py-2 text-sm">{hit.missing}에 적힌 부품은 없어요. {bay?.name}에 있는 것을 보여 드려요.</p>}

        {bay ? (
          <FilterChips label={`${column.col}열 앞 번호`} value={String(bay.token)} onChange={(v) => { const b = column.bays.find((x) => String(x.token) === v); if (b) onSearch(b.token === null ? columnQuery(column.col) : bayQuery(column.col, b)); }}
            lead={<button type="button" onClick={() => onSearch(columnQuery(column.col))} className="h-9 shrink-0 whitespace-nowrap rounded-full border bg-card px-3 text-[13px] text-muted-foreground hover:text-foreground">{column.col}열 전체</button>}
            options={numbered.map((b) => ({ value: String(b.token), label: b.name, count: kinds(b.entries) }))} />
        ) : numbered.length > 1 && <BayGrid column={column} onSearch={onSearch} />}
      </div>

      {parts.isError && <p role="alert" className="text-sm">부품 이름을 불러오지 못했어요. <Button variant="outline" size="sm" onClick={() => void parts.refetch()}>다시 시도</Button></p>}
      {!list.length ? <p className="py-8 text-center text-sm text-muted-foreground">재고가 있는 부품이 없어요.</p> : (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {groupSpots(visible).map((g) => {
              const on = spotKeys.has(g.key);
              return (
                <li key={g.key} className={cn("grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-2 pl-3 pr-1 sm:grid-cols-[7rem_minmax(0,1fr)] sm:pl-4", on && "bg-primary/[0.07]")}>
                  <p className={cn("break-words py-2.5 text-[15px] font-bold leading-tight tabular-nums", on && "text-primary")}>{g.name}</p>
                  <ul className="divide-y divide-border/60">{g.entries.map((e) => row(e, g.name))}</ul>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <ShowMore shown={visible.length} total={list.length} onMore={() => setMore({ place, shown: shown + STEP })} />
      {bay && list.length <= shown && <BayMove column={column} at={at} onSearch={onSearch} />}
    </div>
  );
}

function BayGrid({ column, onSearch }: { column: LocColumn; onSearch: (text: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8" role="group" aria-label={`${column.col}열 앞 번호`}>
      {column.bays.filter((b) => b.token !== null).map((b) => (
        <ColumnTile key={String(b.token)} title={b.name} onClick={() => onSearch(bayQuery(column.col, b))}
          sub={[b.from !== null && (b.from === b.to ? `${b.from}번` : `${b.from}~${b.to}번`), `${n(kinds(b.entries))}종`].filter(Boolean).join(" · ")} />
      ))}
    </div>
  );
}

/** 목록 끝에서 옆 앞 번호로 (창고를 걸으며 이어 볼 때) */
function BayMove({ column, at, onSearch }: { column: LocColumn; at: number; onSearch: (text: string) => void }) {
  const prev = column.bays[at - 1], next = column.bays[at + 1];
  const go = (b: LocBay) => onSearch(bayQuery(column.col, b));
  return (
    <div className="flex justify-between gap-2">
      {prev && prev.token !== null ? <Button variant="outline" className="h-11 rounded-xl bg-card" onClick={() => go(prev)}><ChevronLeft className="h-4 w-4" />{prev.name}</Button> : <span />}
      {next && <Button variant="outline" className="h-11 rounded-xl bg-card" onClick={() => go(next)}>{next.name}<ChevronRight className="h-4 w-4" /></Button>}
    </div>
  );
}
