import { AlertTriangle } from "lucide-react";
import { canCheckStock, stockCells, stockCellText, stockShortage, type ProcureItem, type StockCell, type StockRow } from "@/lib/procureParts";

/** 두 창고 재고 칩: 있으면 초록, 0개면 흐리게, 꼬리 번호(-YNK 등)면 그 번호를 같이 적는다 */
export function StockChips({ cells }: { cells: StockCell[] }) {
  if (!cells.length) return <span className="text-xs text-muted-foreground">두 창고 재고에 없어요</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {cells.map((c, i) => (
        <span key={`${c.branch}-${c.code}-${i}`}
          className={`inline-flex max-w-full flex-wrap items-center gap-x-1 rounded-md px-1.5 py-0.5 text-xs ${c.qty > 0
            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
            : "bg-muted text-muted-foreground"}`}>
          <span className="break-words">{stockCellText(c)}</span>
          {!c.exact && <span className="break-all font-mono text-[10px] opacity-80">({c.code} 비슷한 번호)</span>}
        </span>
      ))}
    </span>
  );
}

/** 「필요 N개」 */
export function NeedBadge({ qty }: { qty: number }) {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-orange-500/20 px-1.5 py-0.5 text-xs font-bold text-orange-800 dark:text-orange-200">
      필요 {qty}개
    </span>
  );
}

/** 부품번호 하나의 두 창고 위치·재고와, 합쳐도 모자라면 「재고 부족 · N개 발주 필요」 */
export function PartStockLine({ item, rows, loading, failed }: {
  item: ProcureItem; rows: StockRow[] | undefined; loading: boolean; failed: boolean;
}) {
  if (!canCheckStock(item.code)) return <span className="text-xs text-muted-foreground">이 번호는 재고를 자동으로 못 찾아요</span>;
  if (failed) return <span className="text-xs text-destructive">재고를 못 불러왔어요</span>;
  if (loading || !rows) return <span className="text-xs text-muted-foreground">재고 확인 중…</span>;
  const cells = stockCells(item.code, rows);
  const short = stockShortage(cells, item.qty);
  return (
    <>
      <StockChips cells={cells} />
      {short > 0 && (
        <span className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-1.5 py-0.5 text-xs font-semibold text-red-700 dark:text-red-300">
          <AlertTriangle className="h-3 w-3 shrink-0" /> 재고 부족 · {short}개 발주 필요
        </span>
      )}
    </>
  );
}

/** 조달 메모 아래: 번호마다 두 창고 위치·재고. 글에서 읽은 번호(freeText)면 수량도 여기 적는다 */
export function NoteStockLines({ items, rows, loading, failed, freeText }: {
  items: ProcureItem[]; rows: StockRow[] | undefined; loading: boolean; failed: boolean; freeText: boolean;
}) {
  if (!items.length) return null;
  return (
    <div className="mt-1 space-y-1">
      {items.map((it) => (
        <div key={it.code} className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {items.length > 1 && <span className="break-all font-mono text-[11px] text-muted-foreground">{it.code}</span>}
          {freeText && it.qty != null && <NeedBadge qty={it.qty} />}
          <PartStockLine item={it} rows={rows} loading={loading} failed={failed} />
        </div>
      ))}
    </div>
  );
}
