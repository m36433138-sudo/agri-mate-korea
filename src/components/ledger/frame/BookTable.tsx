import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Retry } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { colWidth, hasFoot, headGroups, leadCol, type BookCol, type BookRows, type RowKind } from "./bookCols";
import { Money, money } from "./Money";

export type BookTableProps<Row> = BookRows<Row> & {
  /** rows 대신 undefined 를 주면 읽는 중으로 본다 */
  rows: Row[] | undefined;
  rowKey: (row: Row) => string;
  /** 표의 이름 (화면 낭독기·시험이 찾는 이름) */
  label: string;
  /** 줄을 누르거나 Enter 를 치면 한 단계 아래로 */
  onOpen?: (row: Row) => void;
  /** 열 수 있는 줄. 안 주면 보통 줄만 열린다 (묶음 머리·소계·합계는 안 열린다) */
  canOpen?: (row: Row) => boolean;
  /** 지금 열려 있는 줄 (옆에 상세가 떠 있을 때 표시) */
  current?: string | null;
  loading?: boolean;
  /** 다시 읽는 중: 표를 흐리게 */
  fetching?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  /** 줄이 없을 때의 글. 「왜 비었는지, 무엇을 하면 채워지는지」를 적는다 */
  empty?: ReactNode;
  /** 서버에서 나눠 읽을 때: 전체 줄 수와 「더 보기」. 안 주면 받은 줄을 100줄씩 그린다 */
  total?: number;
  onMore?: () => void;
  /** 표가 스스로 구르는 높이 (머리글·합계줄이 붙어 있게). 기본은 화면 높이에서 머리말을 뺀 만큼 */
  maxHeight?: string;
  /** 휴대폰 카드를 직접 그릴 때 */
  renderCard?: (row: Row) => ReactNode;
  className?: string;
};

const PAGE = 100;
const show = <Row,>(c: BookCol<Row>, row: Row): ReactNode => {
  if (c.cell) return c.cell(row);
  const v = c.value(row);
  return typeof v === "number" ? (c.num ? <Money v={v} /> : v) : v ?? "";
};
const text = <Row,>(c: BookCol<Row>, row: Row) => { const v = c.value(row); return typeof v === "number" ? (c.num ? money(v) : String(v)) : v ?? ""; };
const alignOf = <Row,>(c: BookCol<Row>) => (c.align ?? (c.num ? "right" : "left")) === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left";
const INDENT = ["", "pl-7", "pl-11", "pl-[3.75rem]"], CARD_INDENT = ["", "pl-3", "pl-6", "pl-9"];

/**
 * 촘촘한 장부 표. 넓은 화면은 머리글과 합계줄이 붙어 있는 표(줄 높이 36px), 휴대폰은 같은 열 정의로 카드 목록.
 * 표를 누르거나 Tab 으로 들어온 뒤 ↑↓(Home·End·PageUp·PageDown)로 줄을 옮기고 Enter 로 연다.
 */
export function BookTable<Row>(p: BookTableProps<Row>) {
  const { cols, rows, rowKey, kind, indent, onOpen, total, onMore } = p;
  const phone = useIsMobile();
  const [shown, setShown] = useState(PAGE), [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo(() => (rows && !onMore ? rows.slice(0, shown) : rows ?? []), [rows, onMore, shown]);
  const opens = (r: Row) => !!onOpen && (p.canOpen ? p.canOpen(r) : !kind?.(r));
  useEffect(() => { if (at >= list.length) setAt(list.length - 1); }, [at, list.length]);
  useEffect(() => { if (at >= 0) box.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView?.({ block: "nearest" }); }, [at]);
  const onKey = (e: KeyboardEvent) => {
    if (!list.length || e.ctrlKey || e.metaKey || e.altKey) return;
    const page = Math.max(1, Math.floor((box.current?.clientHeight ?? 360) / 36) - 2);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1, PageDown: at + page, PageUp: at - page }[e.key];
    if (to !== undefined) { e.preventDefault(); setAt(Math.min(list.length - 1, Math.max(0, to))); }
    else if (e.key === "Enter" && at >= 0 && opens(list[at])) { e.preventDefault(); onOpen!(list[at]); }
  };
  const more = <ShowMore shown={list.length} total={onMore ? total ?? list.length : rows?.length ?? 0} onMore={onMore ?? (() => setShown((n) => n + PAGE))} />;

  if (p.error) return <Retry busy={!!p.fetching} onRetry={() => p.onRetry?.()}>{p.error.message}</Retry>;
  const loading = p.loading || rows === undefined, lead = leadCol(cols), foot = hasFoot(cols), groups = headGroups(cols);
  const emptyText = p.empty ?? "이 조건에는 줄이 없어요.";

  if (phone) {
    const title = cols.filter((c, i) => (c.card ?? (i === lead ? "title" : "")) === "title");
    const nums = cols.filter((c) => c.num && !c.card), mainCol = cols.find((c) => c.card === "main") ?? nums[nums.length - 1];
    const values = cols.filter((c) => c !== mainCol && (c.card === "value" || (c.num && !c.card)));
    const subs = cols.filter((c) => c.card === "sub" || (!c.card && !c.num && !title.includes(c)));
    return (
      <div className={cn("space-y-3", p.className)} aria-busy={loading || p.fetching}>
        {loading ? <Skeleton className="h-64 rounded-2xl" /> : !list.length ? <p className="rounded-2xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground [word-break:keep-all]">{emptyText}</p> : (
          <ul aria-label={p.label} className={cn("divide-y overflow-hidden rounded-2xl border bg-card", p.fetching && "opacity-70")}>
            {list.map((r) => {
              const k = kind?.(r), can = opens(r), key = rowKey(r);
              const body = p.renderCard ? p.renderCard(r) : (
                <>
                  <span className={cn("min-w-0 flex-1", CARD_INDENT[k ? 0 : Math.min(3, indent?.(r) ?? 0)])}>
                    {!k && subs.length > 0 && <span className="block truncate text-xs text-muted-foreground tabular-nums">{subs.map((c) => text(c, r)).filter(Boolean).join(" · ")}</span>}
                    <span className={cn("block [overflow-wrap:anywhere]", k ? "font-bold" : "font-medium")}>{title.map((c) => <span key={c.key}>{show(c, r)} </span>)}</span>
                    {values.some((c) => c.value(r)) && <span className={cn("mt-0.5 text-xs text-muted-foreground", values.length > 2 ? "grid grid-cols-2 gap-x-3" : "flex flex-wrap gap-x-3")}>{values.filter((c) => c.value(r)).map((c) => <span key={c.key} className="whitespace-nowrap">{c.group && c.group !== c.head ? `${c.group} ` : ""}{c.head} <span className="font-medium text-foreground tabular-nums">{text(c, r)}</span></span>)}</span>}
                  </span>
                  {mainCol && <span className={cn("shrink-0 text-right", k ? "font-bold" : "font-semibold")}><span className="block text-[11px] font-normal text-muted-foreground">{mainCol.head}</span>{show(mainCol, r)}</span>}
                  {can && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                </>
              );
              const cls = cn("flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left text-sm", k === "group" && "min-h-11 bg-muted/50", (k === "sub" || k === "total") && "bg-muted/30", p.current === key && "bg-primary/[0.07]");
              return <li key={key} data-kind={k}>{can ? <button type="button" className={cn(cls, "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")} onClick={() => onOpen!(r)}>{body}</button> : <div className={cls}>{body}</div>}</li>;
            })}
          </ul>
        )}
        {!loading && foot && list.length > 0 && (
          <dl aria-label={`${p.label} ${p.footLabel ?? "합계"}`} className="rounded-2xl border bg-card px-4 py-3 text-sm">
            <dt className="mb-1 font-bold">{p.footLabel ?? "합계"}</dt>
            {cols.filter((c) => c.foot !== undefined && c.foot !== null).map((c) => <dd key={c.key} className="flex justify-between gap-3 py-0.5"><span className="text-muted-foreground">{c.group && c.group !== c.head ? `${c.group} ` : ""}{c.head}</span><span className="font-semibold tabular-nums">{typeof c.foot === "number" ? money(c.foot) : c.foot}</span></dd>)}
          </dl>
        )}
        {more}
      </div>
    );
  }

  const cell = "h-9 border-b px-2.5 align-middle";
  const tone = (k: RowKind) => (k === "group" ? "bg-muted/50 font-bold" : k === "sub" ? "bg-muted/25 font-semibold" : k === "total" ? "bg-muted/50 font-bold" : "");
  return (
    <div className={cn("space-y-3", p.className)}>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div ref={box} data-book-table tabIndex={0} onKeyDown={onKey} onFocus={() => { if (at < 0 && list.length) setAt(0); }} aria-busy={loading || p.fetching}
          className={cn("group/book overflow-auto outline-none", p.fetching && "opacity-70")} style={{ maxHeight: p.maxHeight ?? "max(20rem, calc(100dvh - 17rem))" }}>
          <table aria-label={p.label} className="w-full table-fixed border-separate border-spacing-0 text-[13px]" style={{ minWidth: `calc(${cols.map((c) => (c.grow ? "12rem" : colWidth(c))).join(" + ")})` }}>
            <colgroup>{cols.map((c) => <col key={c.key} style={c.grow ? undefined : { width: colWidth(c) }} />)}</colgroup>
            <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
              {groups && <tr>{groups.map((g, i) => <th key={i} colSpan={g.span} scope="colgroup" className={cn("h-7 border-b px-2.5 text-center font-semibold", g.label && "border-x first:border-l-0 last:border-r-0")}>{g.label}</th>)}</tr>}
              <tr>{cols.map((c) => <th key={c.key} scope="col" className={cn("h-9 whitespace-nowrap border-b px-2.5 font-semibold", alignOf(c))}>{c.head}</th>)}</tr>
            </thead>
            <tbody>
              {loading ? Array.from({ length: 8 }, (_, i) => <tr key={i}>{cols.map((c) => <td key={c.key} className={cell}><Skeleton className={cn("h-3.5 rounded", c.num ? "ml-auto w-16" : c.grow ? "w-2/5" : "w-12")} /></td>)}</tr>)
                : !list.length ? <tr><td colSpan={cols.length} className="px-4 py-12 text-center text-sm text-muted-foreground [word-break:keep-all]">{emptyText}</td></tr>
                : list.map((r, i) => {
                  const k = kind?.(r), can = opens(r), key = rowKey(r), on = i === at;
                  return (
                    <tr key={key} data-row={i} data-kind={k} aria-selected={on || undefined} aria-current={p.current === key || undefined}
                      onClick={() => { setAt(i); if (can) onOpen!(r); }}
                      className={cn("scroll-my-10", tone(k), can && "cursor-pointer hover:bg-primary/[0.04]", p.current === key && "bg-primary/[0.07]", on && "group-focus/book:bg-primary/[0.08] group-focus/book:[box-shadow:inset_2px_0_0_hsl(var(--primary))]")}>
                      {cols.map((c, j) => <td key={c.key} className={cn(cell, alignOf(c), c.num ? "tabular-nums" : "truncate", j === lead && !k && INDENT[Math.min(3, indent?.(r) ?? 0)], c.className)} title={!c.num && !c.cell ? text(c, r) || undefined : undefined}>{show(c, r)}</td>)}
                    </tr>
                  );
                })}
            </tbody>
            {foot && !loading && list.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 bg-card font-bold">
                <tr>{cols.map((c, j) => <td key={c.key} className={cn("h-10 border-t-2 border-foreground/25 px-2.5", alignOf(c), c.num && "tabular-nums", j === lead && c.foot === undefined && !c.align && "text-left")}>{c.foot === undefined ? (j === lead ? p.footLabel ?? "합계" : "") : typeof c.foot === "number" ? money(c.foot) : c.foot}</td>)}</tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      {!loading && more}
    </div>
  );
}
