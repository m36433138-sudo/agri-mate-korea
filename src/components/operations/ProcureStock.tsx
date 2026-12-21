import { stockCells, stockCellText, type ProcureItem, type StockCell, type StockRow } from "@/lib/procureParts";

/** 두 창고 재고 칩: 있으면 초록, 0개면 흐리게, 꼬리 번호(-YNK 등)면 그 번호를 같이 적는다 */
export function StockChips({ cells, compact = false }: { cells: StockCell[]; compact?: boolean }) {
  if (!cells.length) return <span className="text-xs text-muted-foreground">두 창고 재고에 없어요</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {cells.map((c, i) => (
        <span key={`${c.branch}-${c.code}-${i}`}
          className={`inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-xs ${c.qty > 0
            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
            : "bg-muted text-muted-foreground"}`}>
          <span className="break-words">{stockCellText(c)}</span>
          {!c.exact && !compact && <span className="font-mono text-[10px] opacity-80">({c.code} 비슷한 번호)</span>}
        </span>
      ))}
    </span>
  );
}

/** 조달 메모 아래 한 줄: 번호마다 두 창고 위치·재고 */
export function NoteStockLines({ items, rows, loading }: { items: ProcureItem[]; rows: StockRow[] | undefined; loading: boolean }) {
  if (!items.length) return null;
  return (
    <div className="mt-1 space-y-1">
      {items.map((it) => (
        <div key={it.code} className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {items.length > 1 && <span className="font-mono text-[11px] text-muted-foreground">{it.code}</span>}
          {loading ? <span className="text-xs text-muted-foreground">재고 확인 중…</span>
            : <StockChips cells={stockCells(it.code, rows ?? [])} compact />}
        </div>
      ))}
    </div>
  );
}
