import { useMemo, useState } from "react";
import { Eye, EyeOff, Loader2, Lock, Pencil, Plus } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { useIsMobile } from "@/hooks/use-mobile";
import { PageHeader, SearchField, SectionTabs, Segmented } from "@/components/page/PageParts";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  brandsOf, editionChange, filterPriceRows, marginOf, modelKey, ownStockCounts, pct, priceSections, sourceNotes,
  stockGroups, stockSummary, won,
  type OwnStock, type PriceLine, type PriceRow, type PriceSection,
} from "@/lib/priceBook";
import { usePriceBook, usePriceBookAccess, usePriceBookOwnStock, usePriceBookProducts } from "@/components/priceBook/priceBookData";
import { PriceRowDialog } from "@/components/priceBook/PriceRowDialog";
import { QtyBadge, StockCards, StockSummaryPanel, StockTable } from "@/components/priceBook/StockParts";

const HIDE_KEY = "priceBook.hide";
const VIEW_KEY = "priceBook.view";
type View = "price" | "stock";
const readHide = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };
const readView = (): View => { try { return localStorage.getItem(VIEW_KEY) === "stock" ? "stock" : "price"; } catch { return "price"; } };

function Money({ value, hide, className }: { value: number | null; hide: boolean; className?: string }) {
  if (value === null) return <span className={cn("text-muted-foreground", className)}>-</span>;
  return <span className={cn("tabular-nums", className)}>{hide ? "•••••••" : won(value)}</span>;
}

function Signed({ value, hide }: { value: number | null; hide: boolean }) {
  if (value === null) return <span className="text-muted-foreground">-</span>;
  if (hide) return <span>•••••</span>;
  const tone = value > 0 ? "text-rose-600 dark:text-rose-400" : value < 0 ? "text-sky-600 dark:text-sky-400" : "";
  return <span className={cn("tabular-nums", tone)}>{value > 0 ? "+" : ""}{won(value)}</span>;
}

function MarginText({ row, hide }: { row: PriceRow; hide: boolean }) {
  const m = marginOf(row);
  if (!m) return <span className="text-muted-foreground">-</span>;
  return <span className="tabular-nums text-emerald-700 dark:text-emerald-300">{hide ? "•••••" : won(m.amount)}</span>;
}

function ChangeText({ line, hide }: { line: PriceLine; hide: boolean }) {
  const change = editionChange(line);
  if (!change) return null;
  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
      <span>{change.from} → {change.to}</span>
      {change.list !== null ? <span>참고가 <Signed value={change.list} hide={hide} /></span> : null}
      <span>공급가 <Signed value={change.supply} hide={hide} />{change.supplyRate !== null && !hide ? ` (${change.supplyRate > 0 ? "+" : ""}${pct(change.supplyRate)})` : ""}</span>
    </span>
  );
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-sm font-medium truncate">{children}</div>
    </div>
  );
}

/** 휴대폰: 연식/버전 한 줄 = 작은 카드 */
function EditionRow({ row, hide, onEdit }: { row: PriceRow; hide: boolean; onEdit: () => void }) {
  const m = marginOf(row);
  return (
    <div className="flex items-start gap-2 py-2 border-t first:border-t-0">
      <div className="flex-1 min-w-0 grid grid-cols-2 gap-x-3 gap-y-1.5">
        <div className="col-span-2 flex flex-wrap items-center gap-1.5 text-xs">
          {row.edition ? <Badge variant="secondary" className="font-normal">{row.edition}</Badge> : null}
          <QtyBadge qty={row.stock_qty} />
          {row.price_note ? <span className="text-amber-700 dark:text-amber-300">{row.price_note}</span> : null}
        </div>
        {/* 빈 칸(참고가·원가 없음 등)은 빼서 휴대폰에서 짧게 */}
        {row.list_price !== null ? <Cell label="참고가"><Money value={row.list_price} hide={hide} /></Cell> : null}
        <Cell label="공급가"><Money value={row.supply_price} hide={hide} /></Cell>
        {row.cost_price !== null ? <Cell label={row.cost_basis ? `원가 (${row.cost_basis})` : "원가"}><Money value={row.cost_price} hide={hide} /></Cell> : null}
        {m ? (
          <Cell label={`남는 돈 (${m.base} 기준)`}>
            <MarginText row={row} hide={hide} />{!hide ? <span className="text-xs text-muted-foreground"> {pct(m.rate)}</span> : null}
          </Cell>
        ) : null}
      </div>
      <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label="이 줄 고치기" onClick={onEdit}>
        <Pencil className="h-4 w-4" />
      </Button>
    </div>
  );
}

function LineBlock({ line, hide, onEdit }: { line: PriceLine; hide: boolean; onEdit: (r: PriceRow) => void }) {
  const change = editionChange(line);
  return (
    <div className="rounded-xl border bg-card/50 px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{line.model}</span>
        {line.variant ? <span className="text-sm text-muted-foreground">{line.variant}</span> : null}
      </div>
      {line.rows.map((r) => <EditionRow key={r.id} row={r} hide={hide} onEdit={() => onEdit(r)} />)}
      {change ? (
        <div className="mt-1 pt-2 border-t text-xs text-muted-foreground"><ChangeText line={line} hide={hide} /></div>
      ) : null}
    </div>
  );
}

/** 넓은 화면: 모델 묶음 하나 = 표 하나 (구분·연식마다 한 줄, 버전 증감은 그 아래 한 줄) */
function SectionTable({ section, hide, onEdit }: { section: PriceSection; hide: boolean; onEdit: (r: PriceRow) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] table-fixed text-sm">
        <colgroup>
          <col className="w-[20%]" /><col className="w-[14%]" /><col className="w-[9%]" /><col className="w-[12%]" />
          <col className="w-[12%]" /><col className="w-[12%]" /><col className="w-[11%]" /><col className="w-[6%]" /><col className="w-11" />
        </colgroup>
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="text-left font-medium py-1.5 pr-3">모델 · 구분</th>
            <th className="text-left font-medium py-1.5 px-2">연식</th>
            <th className="text-right font-medium py-1.5 px-2">재고</th>
            <th className="text-right font-medium py-1.5 px-2">참고가</th>
            <th className="text-right font-medium py-1.5 px-2">공급가</th>
            <th className="text-right font-medium py-1.5 px-2">원가</th>
            <th className="text-right font-medium py-1.5 px-2">남는 돈</th>
            <th className="text-right font-medium py-1.5 px-2">비율</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {section.lines.map((line) => {
            const change = editionChange(line);
            const span = line.rows.length + (change ? 1 : 0);
            return [
              ...line.rows.map((r, i) => {
                const m = marginOf(r);
                return (
                  <tr key={r.id} className={cn(i === 0 && "border-t")}>
                    {i === 0 ? (
                      <td rowSpan={span} className="align-top py-2 pr-3">
                        <div className="font-semibold">{line.model}</div>
                        {line.variant ? <div className="text-xs text-muted-foreground">{line.variant}</div> : null}
                      </td>
                    ) : null}
                    <td className="py-2 px-2 whitespace-nowrap">
                      {r.edition ?? <span className="text-muted-foreground">-</span>}
                      {r.price_note ? <div className="text-xs text-amber-700 dark:text-amber-300 whitespace-normal">{r.price_note}</div> : null}
                    </td>
                    <td className="py-2 px-2 text-right">{r.stock_qty ? <QtyBadge qty={r.stock_qty} /> : <span className="text-muted-foreground">-</span>}</td>
                    <td className="py-2 px-2 text-right"><Money value={r.list_price} hide={hide} /></td>
                    <td className="py-2 px-2 text-right font-medium"><Money value={r.supply_price} hide={hide} /></td>
                    <td className="py-2 px-2 text-right">
                      <Money value={r.cost_price} hide={hide} />
                      {r.cost_basis && r.cost_price !== null ? <div className="text-[11px] text-muted-foreground">{r.cost_basis}</div> : null}
                    </td>
                    <td className="py-2 px-2 text-right"><MarginText row={r} hide={hide} /></td>
                    <td className="py-2 px-2 text-right tabular-nums">{m && !hide ? pct(m.rate) : <span className="text-muted-foreground">-</span>}</td>
                    <td className="py-1 text-right">
                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label="이 줄 고치기" onClick={() => onEdit(r)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              }),
              change ? (
                <tr key={`${line.key}-change`}>
                  <td colSpan={8} className="pb-2 px-2 text-xs text-muted-foreground"><ChangeText line={line} hide={hide} /></td>
                </tr>
              ) : null,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 묶음 머리의 재고 합계 (공급처 안내문 대수 + 우리 매장 재고) */
function SectionStock({ section, own }: { section: PriceSection; own: Map<string, OwnStock> }) {
  const supplier = section.lines.reduce((a, l) => a + l.rows.reduce((b, r) => b + (r.stock_qty ?? 0), 0), 0);
  const models = [...new Set(section.lines.map((l) => modelKey(l.brand, l.model)))];
  const ours = models.reduce((a, k) => a + (own.get(k)?.qty ?? 0), 0);
  return <><QtyBadge qty={supplier} /><QtyBadge qty={ours} kind="own" /></>;
}

/** 기계 공급가·원가표 (/price-book). price_book_viewers 에 있는 계정만 열린다 (migration 0112) */
export default function PriceBookPage() {
  const { userId, isLoading: roleLoading } = useUserRole();
  const access = usePriceBookAccess(userId);
  const allowed = access.data === true;
  const rows = usePriceBook(allowed);
  const products = usePriceBookProducts(allowed);
  const ownStock = usePriceBookOwnStock(allowed);
  const isMobile = useIsMobile();
  const [brand, setBrand] = useState<string>("all");
  const [view, setView] = useState<View>(readView);
  const [q, setQ] = useState("");
  const [hide, setHide] = useState(readHide);
  const [editing, setEditing] = useState<PriceRow | null>(null);
  const [open, setOpen] = useState(false);

  const all = useMemo(() => rows.data ?? [], [rows.data]);
  const own = useMemo(() => ownStockCounts(ownStock.data ?? []), [ownStock.data]);
  const brands = brandsOf(all);
  const byBrand = brand === "all" ? all : all.filter((r) => r.brand === brand);
  const shown = filterPriceRows(all, q, brand === "all" ? null : brand, products.data ?? []);
  const brandRank = (b: string) => brands.indexOf(b);
  // 가격 비교는 제조사 순서(얀마 먼저)로, 재고 현황은 공급처 재고가 있는 모델 먼저
  const sections = priceSections(shown, products.data ?? []).sort((a, b) => brandRank(a.brand) - brandRank(b.brand));
  const groups = stockGroups(shown, own).sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0));
  const summaries = stockSummary(byBrand, own).filter((s) => s.qty > 0 || s.ownQty > 0);
  const notes = sourceNotes(shown);
  const sourceOf = (b: string) => byBrand.find((r) => r.brand === b && (r.stock_qty ?? 0) > 0 && r.source)?.source ?? null;

  const toggleHide = () => {
    setHide((h) => {
      try { localStorage.setItem(HIDE_KEY, h ? "0" : "1"); } catch { /* 기억 못 해도 동작 */ }
      return !h;
    });
  };
  const changeView = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* 기억 못 해도 동작 */ }
  };
  const edit = (r: PriceRow) => { setEditing(r); setOpen(true); };

  if (roleLoading || access.isLoading) {
    return <div className="py-24 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!allowed) {
    return (
      <div className="max-w-lg mx-auto py-16 px-4 text-center space-y-3">
        <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
        <p className="font-medium">볼 수 없는 화면이에요</p>
        <p className="text-sm text-muted-foreground">지정된 계정만 열 수 있어요.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="공급가·원가표"
        sub={<span className="inline-flex items-center gap-1"><Lock className="h-3.5 w-3.5" /> 지정한 계정만 봐요 · 다른 관리자·직원에게는 메뉴도 안 보여요</span>}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 rounded-xl bg-card" onClick={toggleHide} aria-pressed={hide}>
              {hide ? <Eye className="h-4 w-4 mr-1.5" /> : <EyeOff className="h-4 w-4 mr-1.5" />}{hide ? "숫자 보기" : "숫자 가리기"}
            </Button>
            <Button className="h-11 rounded-xl px-5" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4" />줄 넣기</Button>
          </div>
        }
      />

      {summaries.length ? <StockSummaryPanel summaries={summaries} hide={hide} sourceOf={sourceOf} /> : null}

      <SectionTabs label="공급가·원가표 보기" value={view} onChange={changeView} options={[{ value: "price", label: "가격 비교" }, { value: "stock", label: "재고 현황" }]} />

      <div className="flex flex-col sm:flex-row gap-2">
        {brands.length > 1 ? (
          <Segmented label="제조사" value={brand} onChange={setBrand}
            options={[{ value: "all", label: "전체" }, ...brands.map((b) => ({ value: b, label: b }))]} />
        ) : null}
        <SearchField value={q} onChange={setQ} placeholder="모델·구분 검색 (예: YR06 RTK, 6R175)" />
      </div>

      {rows.isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : rows.error ? (
        <p className="text-sm text-rose-600">불러오지 못했어요: {(rows.error as Error).message}</p>
      ) : view === "stock" ? (
        groups.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">{all.length ? "재고가 적힌 모델이 없어요. 공급처 안내문의 대수는 줄마다 「재고 대수」 칸에 넣어요." : "아직 넣은 가격이 없어요."}</p>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              <QtyBadge qty={1} className="mr-1" />공급처 안내문에 적힌 대수 · <QtyBadge qty={1} kind="own" className="mx-1" />우리 매장 재고중 새 기계 · 금액 = 공급가 × 대수
            </p>
            {isMobile ? <StockCards groups={groups} hide={hide} /> : <StockTable groups={groups} hide={hide} />}
          </div>
        )
      ) : sections.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">{all.length ? "찾는 모델이 없어요." : "아직 넣은 가격이 없어요."}</p>
      ) : (
        <div className="space-y-3">
          {sections.map((s) => (
            <Card key={s.key}>
              <CardContent className="p-3 sm:p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold">{s.title}</h2>
                  <Badge variant="outline" className="font-normal">{s.brand}</Badge>
                  <SectionStock section={s} own={own} />
                  {!s.product ? <span className="text-xs text-muted-foreground">제품 목록에 안 이어짐</span> : null}
                </div>
                {isMobile ? (
                  <div className="space-y-2">
                    {s.lines.map((l) => <LineBlock key={l.key} line={l} hide={hide} onEdit={edit} />)}
                  </div>
                ) : (
                  <SectionTable section={s} hide={hide} onEdit={edit} />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {notes.length ? (
        <div className="text-xs text-muted-foreground space-y-0.5">
          {notes.map((n) => <p key={n}>· {n}</p>)}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">이 화면의 숫자는 변경 기록·휴지통에도 남지 않아요. 화면 캡처·인쇄로 밖에 나가지 않게 조심해 주세요.</p>

      <PriceRowDialog open={open} onOpenChange={setOpen} row={editing} products={products.data ?? []}
        defaultBrand={brand === "all" ? undefined : brand} />
    </div>
  );
}
