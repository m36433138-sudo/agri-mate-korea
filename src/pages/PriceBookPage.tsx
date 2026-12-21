import { useMemo, useState } from "react";
import { Eye, EyeOff, Loader2, Lock, Pencil, Plus } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { PageHeader, SearchField, Segmented } from "@/components/page/PageParts";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  brandsOf, editionChange, filterPriceRows, marginOf, pct, priceSections, sourceNotes, won,
  type PriceLine, type PriceRow,
} from "@/lib/priceBook";
import { usePriceBook, usePriceBookAccess, usePriceBookProducts } from "@/components/priceBook/priceBookData";
import { PriceRowDialog } from "@/components/priceBook/PriceRowDialog";

const HIDE_KEY = "priceBook.hide";
const readHide = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };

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

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-sm font-medium truncate">{children}</div>
    </div>
  );
}

function EditionRow({ row, hide, onEdit }: { row: PriceRow; hide: boolean; onEdit: () => void }) {
  const m = marginOf(row);
  return (
    <div className="flex items-start gap-2 py-2 border-t first:border-t-0">
      <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-5 gap-x-3 gap-y-1.5">
        <div className="col-span-2 sm:col-span-5 flex flex-wrap items-center gap-1.5 text-xs">
          {row.edition ? <Badge variant="secondary" className="font-normal">{row.edition}</Badge> : null}
          {row.stock_qty !== null ? <span className="text-muted-foreground">공급 가능 {row.stock_qty}대</span> : null}
          {row.price_note ? <span className="text-amber-700 dark:text-amber-300">{row.price_note}</span> : null}
        </div>
        <Cell label="참고가"><Money value={row.list_price} hide={hide} /></Cell>
        <Cell label="공급가"><Money value={row.supply_price} hide={hide} /></Cell>
        <Cell label={row.cost_basis ? `원가 (${row.cost_basis})` : "원가"}><Money value={row.cost_price} hide={hide} /></Cell>
        <Cell label={m ? `참고가 − ${m.base}` : "남는 돈"}>
          {m ? <span className="tabular-nums text-emerald-700 dark:text-emerald-300">{hide ? "•••••" : won(m.amount)}</span> : <span className="text-muted-foreground">-</span>}
        </Cell>
        <Cell label="비율">{m && !hide ? <span className="tabular-nums">{pct(m.rate)}</span> : <span className="text-muted-foreground">-</span>}</Cell>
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
        <div className="mt-1 pt-2 border-t text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
          <span>{change.from} → {change.to}</span>
          <span>참고가 <Signed value={change.list} hide={hide} /></span>
          <span>공급가 <Signed value={change.supply} hide={hide} />{change.supplyRate !== null && !hide ? ` (${change.supplyRate > 0 ? "+" : ""}${pct(change.supplyRate)})` : ""}</span>
        </div>
      ) : null}
    </div>
  );
}

/** 기계 공급가·원가표 (/price-book). price_book_viewers 에 있는 계정만 열린다 (migration 0112) */
export default function PriceBookPage() {
  const { userId, isLoading: roleLoading } = useUserRole();
  const access = usePriceBookAccess(userId);
  const allowed = access.data === true;
  const rows = usePriceBook(allowed);
  const products = usePriceBookProducts(allowed);
  const [brand, setBrand] = useState<string>("all");
  const [q, setQ] = useState("");
  const [hide, setHide] = useState(readHide);
  const [editing, setEditing] = useState<PriceRow | null>(null);
  const [open, setOpen] = useState(false);

  const all = useMemo(() => rows.data ?? [], [rows.data]);
  const brands = brandsOf(all);
  const shown = filterPriceRows(all, q, brand === "all" ? null : brand, products.data ?? []);
  const sections = priceSections(shown, products.data ?? []);
  const notes = sourceNotes(shown);

  const toggleHide = () => {
    setHide((h) => {
      try { localStorage.setItem(HIDE_KEY, h ? "0" : "1"); } catch { /* 기억 못 해도 동작 */ }
      return !h;
    });
  };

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
            <Button variant="outline" onClick={toggleHide} aria-pressed={hide}>
              {hide ? <Eye className="h-4 w-4 mr-1.5" /> : <EyeOff className="h-4 w-4 mr-1.5" />}{hide ? "숫자 보기" : "숫자 가리기"}
            </Button>
            <Button onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4 mr-1.5" />줄 넣기</Button>
          </div>
        }
      />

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
      ) : sections.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">{all.length ? "찾는 모델이 없어요." : "아직 넣은 가격이 없어요."}</p>
      ) : (
        <div className="space-y-3">
          {sections.map((s) => (
            <Card key={s.key}>
              <CardContent className="p-3 sm:p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold">{s.title}</h2>
                  <Badge variant="outline" className="font-normal">{s.brand}</Badge>
                  {!s.product ? <span className="text-xs text-muted-foreground">제품 목록에 안 이어짐</span> : null}
                </div>
                <div className="space-y-2">
                  {s.lines.map((l) => <LineBlock key={l.key} line={l} hide={hide} onEdit={(r) => { setEditing(r); setOpen(true); }} />)}
                </div>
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
