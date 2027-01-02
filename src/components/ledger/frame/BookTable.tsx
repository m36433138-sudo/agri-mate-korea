import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Retry } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { cardFields } from "./cardFields";
import { colWidth, hasFoot, headGroups, leadCol, type BookCol, type BookRows, type RowKind } from "./bookCols";
import { BookTerm, CardTerms } from "./BookTerm";
import { Money, money } from "./Money";
import "./compactBooks.css";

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
  /**
   * 체크 상자 열 (왼쪽 첫 칸). 머리글의 상자는 보이는 줄 모두, Shift 를 누른 채 누르면 앞서 누른 줄부터 구간, Space 는 커서 줄, Esc 는 모두 풀기.
   * const sel = useRowSelect(rows, rowKey);  <BookTable select={sel.select} … />  <BookShell select={{ count: sel.count, onClear: sel.clear, actions }} />
   */
  select?: RowSelect<Row>;
  /** 커서 줄이 바뀔 때 (누르거나 ↑↓). 아래 분개 칸이 따라가게 할 때 쓴다: onCursor={(r) => setAt(r?.id ?? null)} */
  onCursor?: (row: NoInfer<Row> | null) => void;
  /** 휴대폰 카드를 직접 그릴 때 */
  renderCard?: (row: Row) => ReactNode;
  /** 좁은 표에서만 쓰는 배치. 고른 줄의 보조 번호는 표 아래로 보낸다. */
  compact?: "journal" | "ledger" | "trade" | "bank";
  className?: string;
};

/** 체크한 줄 (열쇠 = rowKey) */
export type RowSelect<Row> = { keys: ReadonlySet<string>; onChange: (next: Set<string>) => void; /** 체크할 수 있는 줄. 안 주면 보통 줄 (묶음·소계·합계는 안 된다) */ can?: (row: Row) => boolean };
/** 체크한 줄을 들고 있기. rows 가 바뀌어 없어진 줄은 세지 않는다 */
export function useRowSelect<Row>(rows: Row[] | undefined, rowKey: (row: Row) => string, can?: (row: Row) => boolean) {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set());
  const picked = useMemo(() => (keys.size ? (rows ?? []).filter((r) => keys.has(rowKey(r))) : []), [rows, keys]); // eslint-disable-line react-hooks/exhaustive-deps -- rowKey 는 화면이 매번 새로 만드는 함수
  const clear = useCallback(() => setKeys(new Set()), []);
  const select: RowSelect<Row> = useMemo(() => ({ keys, onChange: setKeys, can }), [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  return { keys, select, picked, count: picked.length, clear, set: setKeys };
}
const Box = ({ on, some, label, onChange, className }: { on: boolean; some?: boolean; label: string; onChange: (shift: boolean) => void; className?: string }) => (
  <input type="checkbox" aria-label={label} checked={on} ref={(el) => { if (el) el.indeterminate = !!some && !on; }} onChange={() => undefined} onClick={(e) => { e.stopPropagation(); onChange(e.shiftKey); }}
    className={cn("h-4 w-4 cursor-pointer rounded-[3px] align-middle accent-[hsl(var(--primary))] max-md:h-5 max-md:w-5", className)} />
);

const PAGE = 100;
const show = <Row,>(c: BookCol<Row>, row: Row): ReactNode => {
  if (c.cell) return c.cell(row);
  const v = c.value(row);
  return typeof v === "number" ? (c.num ? <Money v={v} /> : v) : v ?? "";
};
const text = <Row,>(c: BookCol<Row>, row: Row) => { const v = c.value(row); return typeof v === "number" ? (c.num ? money(v) : String(v)) : v ?? ""; };
const alignOf = <Row,>(c: BookCol<Row>) => (c.align ?? (c.num ? "right" : "left")) === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left";
const INDENT = ["", "pl-7", "pl-11", "pl-[3.75rem]"], CARD_INDENT = ["", "pl-3", "pl-6", "pl-9"];

const fieldName = <Row,>(c: BookCol<Row>) => c.group && c.group !== c.head ? `${c.group} ${c.head}` : c.head;

/** 거래 열기와 상세 펼치기는 별도 단추여서 체크나 화면 이동을 방해하지 않는다. */
function AmountCard<Row>({ row, fields, onOpen, onPick }: {
  row: Row; fields: NonNullable<ReturnType<typeof cardFields<Row>>>; onOpen?: () => void; onPick: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { main, line, notes, details } = fields;
  const toggle = () => setExpanded((v) => !v);
  const summary = (
    <span className="block min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-xs text-muted-foreground">{fieldName(main)}</span>{" "}
        <span className="min-w-0 text-lg font-bold tabular-nums [&_span]:whitespace-normal">{show(main, row)}</span>
      </span>
      {line.length > 0 && <span className="mt-0.5 block text-[13px] font-medium">{line.map((c, i) => <Fragment key={c.key}>{i > 0 && " · "}{show(c, row)}</Fragment>)}</span>}
      {notes.map((c) => <span key={c.key} className="block text-xs font-medium text-amber-800 dark:text-amber-300">{c.num && `${fieldName(c)} `}{text(c, row)}</span>)}
    </span>
  );
  const action = onOpen ?? (details.length ? () => { onPick(); toggle(); } : undefined);
  return (
    <div className="min-w-0 flex-1 text-sm">
      <div className="flex items-center gap-1 px-3">
        {action ? <button type="button" className="flex min-w-0 flex-1 items-center gap-2 py-3 text-left" onClick={action} aria-expanded={!onOpen ? expanded : undefined}>
          {summary}{onOpen && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
        </button> : <div className="min-w-0 flex-1 py-3" onClick={onPick}>{summary}</div>}
        {details.length > 0 && <button type="button" aria-expanded={expanded} onClick={toggle}
          className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted">
          {expanded ? "접기" : "상세"}<ChevronDown aria-hidden className={cn("h-4 w-4", expanded && "rotate-180")} />
        </button>}
      </div>
      {expanded && <dl className="mx-3 mb-3 space-y-1.5 rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
        {details.map((c) => <div key={c.key} className="flex justify-between gap-3">
          <dt className="shrink-0 text-muted-foreground">{fieldName(c)}</dt>
          <dd className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">{text(c, row)}</dd>
        </div>)}
      </dl>}
    </div>
  );
}

/**
 * 촘촘한 장부 표. 넓은 화면은 머리글과 합계줄이 붙어 있는 표(줄 높이 32px), 휴대폰은 같은 열 정의로 카드 목록.
 * 표를 누르거나 Tab 으로 들어온 뒤 ↑↓(Home·End·PageUp·PageDown)로 줄을 옮기고 Enter 로 연다.
 */
export function BookTable<Row>(p: BookTableProps<Row>) {
  const { cols, rows, rowKey, kind, indent, onOpen, total, onMore, select } = p;
  const phone = useIsMobile();
  const [shown, setShown] = useState(PAGE), [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null), ruler = useRef<HTMLSpanElement>(null), [narrow, setNarrow] = useState(false);
  // 열이 다 들어가면 그대로 두고, 정말 모자랄 때만 줄인 배치로 바꾼다 (ruler = 줄이지 않은 표의 너비)
  useLayoutEffect(() => {
    const el = ruler.current, frame = el?.parentElement;
    if (!el || !frame) return;
    const fit = () => setNarrow(el.offsetWidth > frame.clientWidth + 1);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(fit);
    o.observe(frame); o.observe(el);
    return () => o.disconnect();
  }, [phone, p.compact, !!p.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => (rows && !onMore ? rows.slice(0, shown) : rows ?? []), [rows, onMore, shown]);
  const opens = (r: Row) => !!onOpen && (p.canOpen ? p.canOpen(r) : !kind?.(r));
  useEffect(() => { if (at >= list.length) setAt(list.length - 1); }, [at, list.length]);
  const cursorKey = at >= 0 && list[at] ? rowKey(list[at]) : null, onCursor = useRef(p.onCursor), listRef = useRef(list), last = useRef<number>(-1);
  onCursor.current = p.onCursor; listRef.current = list;
  useEffect(() => { onCursor.current?.(cursorKey === null ? null : listRef.current.find((r) => rowKey(r) === cursorKey) ?? null); }, [cursorKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const picks = (r: Row) => !!select && (select.can ? select.can(r) : !kind?.(r));
  const able = select ? list.filter(picks) : [], onCount = select ? able.filter((r) => select.keys.has(rowKey(r))).length : 0;
  const toggle = (i: number, shift: boolean) => {
    if (!select || !list[i] || !picks(list[i])) return;
    const next = new Set(select.keys), key = rowKey(list[i]), to = !next.has(key);
    const [a, b] = shift && last.current >= 0 ? [Math.min(last.current, i), Math.max(last.current, i)] : [i, i];
    for (let j = a; j <= b; j += 1) if (list[j] && picks(list[j])) { if (to) next.add(rowKey(list[j])); else next.delete(rowKey(list[j])); }
    last.current = i; select.onChange(next);
  };
  const toggleAll = () => { if (!select) return; const next = new Set(select.keys); for (const r of able) { if (onCount === able.length) next.delete(rowKey(r)); else next.add(rowKey(r)); } select.onChange(next); };
  useEffect(() => { if (at >= 0) box.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView?.({ block: "nearest" }); }, [at]);
  const onKey = (e: KeyboardEvent) => {
    // 풀이 버튼의 Enter·Space 및 창의 Esc는 표의 줄 열기·선택·해제와 분리한다.
    if (e.target instanceof Element && e.target.closest("[data-book-help]")) return;
    if (!list.length || e.ctrlKey || e.metaKey || e.altKey) return;
    const page = Math.max(1, Math.floor((box.current?.clientHeight ?? 360) / 32) - 2);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1, PageDown: at + page, PageUp: at - page }[e.key];
    if (to !== undefined) { e.preventDefault(); setAt(Math.min(list.length - 1, Math.max(0, to))); }
    else if (e.key === "Enter" && at >= 0 && opens(list[at])) { e.preventDefault(); onOpen!(list[at]); }
    else if (e.key === " " && select && at >= 0) { e.preventDefault(); toggle(at, e.shiftKey); }
    else if (e.key === "Escape" && select && select.keys.size) { e.preventDefault(); select.onChange(new Set()); }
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
        {loading ? <Skeleton className="h-64 rounded-2xl" /> : !list.length ? <p className="rounded-2xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground [word-break:keep-all]">{emptyText}</p> : (<>
          <CardTerms cols={cols} />
          {select && able.length > 0 && <label className="flex h-9 items-center gap-2 px-2 text-[13px] text-muted-foreground"><span className="flex w-11 justify-center"><Box on={onCount === able.length} some={onCount > 0} label="보이는 줄 모두 고르기" onChange={toggleAll} /></span>모두 고르기</label>}
          <ul aria-label={p.label} className={cn("divide-y overflow-hidden rounded-2xl border bg-card", p.fetching && "opacity-70")}>
            {list.map((r, i) => {
              const k = kind?.(r), can = opens(r), key = rowKey(r);
              const fields = !k && !p.renderCard ? cardFields(cols, r, lead) : null;
              const body = fields ? null : p.renderCard ? p.renderCard(r) : (
                <>
                  <span className={cn("min-w-0 flex-1", CARD_INDENT[k ? 0 : Math.min(3, indent?.(r) ?? 0)])}>
                    {!k && subs.length > 0 && <span className="block truncate text-xs text-muted-foreground tabular-nums">{subs.map((c) => text(c, r)).filter(Boolean).join(" · ")}</span>}
                    <span className={cn("block [overflow-wrap:anywhere]", k ? "font-bold" : "font-medium")}>{title.map((c) => <span key={c.key}>{show(c, r)} </span>)}</span>
                    {values.some((c) => c.value(r)) && <span className={cn("mt-0.5 text-xs text-muted-foreground", "flex flex-wrap gap-x-3")}>{values.filter((c) => c.value(r)).map((c) => <span key={c.key} className="min-w-0 [word-break:keep-all]">{c.group && c.group !== c.head ? `${c.group} ` : ""}{c.head} <span className="whitespace-nowrap font-medium text-foreground tabular-nums">{text(c, r)}</span></span>)}</span>}
                  </span>
                  {mainCol && <span className={cn("max-w-[55%] shrink-0 text-right", k ? "font-bold" : "font-semibold")}><span className="block text-[11px] font-normal text-muted-foreground [word-break:keep-all]">{mainCol.head}</span>{show(mainCol, r)}</span>}
                  {can && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                </>
              );
              const picked = !!select && select.keys.has(key);
              const cls = cn("flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left text-sm", k === "group" && "min-h-11 bg-muted/50", k === "sub" && "bg-amber-400/15", k === "total" && "bg-primary/[0.08]", (p.current === key || picked) && "bg-primary/[0.08]", select && "pl-2");
              const inner = fields ? <AmountCard fields={fields} row={r} onPick={() => setAt(i)}
                onOpen={can ? () => { setAt(i); onOpen!(r); } : undefined} /> : can ? <button type="button" className={cn(cls, "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")} onClick={() => { setAt(i); onOpen!(r); }}>{body}</button> : <div className={cls} onClick={() => setAt(i)}>{body}</div>;
              return <li key={key} data-kind={k} className={cn(select && "flex items-stretch", (picked || (fields && p.current === key)) && "bg-primary/[0.08]")}>{select && <label className="flex w-11 shrink-0 items-center justify-center">{picks(r) && <Box on={picked} label="이 줄 고르기" onChange={(sh) => toggle(i, sh)} />}</label>}{inner}</li>;
            })}
          </ul>
        </>)}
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

  const extra: Record<string, string> = p.compact === "journal" ? { code: "계정과목", pc: "거래처" }
    : p.compact === "trade" ? { pc: "거래처", biz: "사업자번호" }
    : p.compact === "ledger" ? { pc: "거래처" } : {};
  const attrs = (c: BookCol<Row>) => p.compact ? {
    "data-field": c.key, "data-extra": extra[c.key], "data-money": c.num || undefined,
  } : {};
  const selected = list[at];
  const detail = selected && !kind?.(selected) ? cols.filter((c) => extra[c.key] && text(c, selected)) : [];
  const cell = "h-8 border-b px-2.5 align-middle";
  // 머리글 아래는 진한 줄, 소계는 옅은 노랑, 합계와 고른 줄은 옅은 파랑 (붙어 있는 합계줄은 비치지 않게 card 색과 섞는다)
  const tone = (k: RowKind) => (k === "group" ? "bg-muted/50 font-bold" : k === "sub" ? "bg-amber-400/15 font-semibold" : k === "total" ? "bg-primary/[0.08] font-bold" : "");
  const BOX = "2.25rem", boxCell = "w-9 px-0 text-center";
  const natural = `calc(${[...(select ? [BOX] : []), ...cols.map((c) => (c.grow ? "12rem" : colWidth(c)))].join(" + ")})`;
  return (
    <div className={cn("space-y-3", p.className)}>
      <div data-compact-book={p.compact} data-narrow={(p.compact && narrow) || undefined} className="relative overflow-hidden rounded-xl border bg-card">
        {p.compact && <span ref={ruler} data-book-natural aria-hidden className="pointer-events-none invisible absolute left-0 top-0 h-0" style={{ width: natural }} />}
        <div ref={box} data-book-table tabIndex={0} onKeyDown={onKey} onFocus={(e) => { if (at < 0 && list.length && !e.target.closest("[data-book-help]")) setAt(0); }} aria-busy={loading || p.fetching}
          className={cn("group/book overflow-auto outline-none", p.fetching && "opacity-70")} style={{ maxHeight: p.maxHeight ?? "var(--book-table-h, max(20rem, calc(100dvh - 17rem)))" }}>
          <table aria-label={p.label} className="w-full table-fixed border-separate border-spacing-0 text-[13px]" style={{ minWidth: natural }}>
            <colgroup>{select && <col style={{ width: BOX }} />}{cols.map((c) => <col key={c.key} {...attrs(c)} style={c.grow ? undefined : { width: colWidth(c) }} />)}</colgroup>
            <thead className="sticky top-0 z-10 bg-muted text-xs text-foreground/75">
              {groups && <tr>{select && <th rowSpan={2} className={cn("border-b-2 border-foreground/30", boxCell)}><Box on={able.length > 0 && onCount === able.length} some={onCount > 0} label="보이는 줄 모두 고르기" onChange={toggleAll} /></th>}{groups.map((g, i) => <th key={i} colSpan={g.span} scope="colgroup" className={cn("h-7 border-b px-2.5 text-center font-semibold", g.label && "border-x first:border-l-0 last:border-r-0")}><BookTerm head={g.label} /></th>)}</tr>}
              <tr>{select && !groups && <th className={cn("border-b-2 border-foreground/30", boxCell)}><Box on={able.length > 0 && onCount === able.length} some={onCount > 0} label="보이는 줄 모두 고르기" onChange={toggleAll} /></th>}{cols.map((c, i) => <th key={c.key} {...attrs(c)} scope="col" className={cn("h-8 whitespace-nowrap border-b-2 border-foreground/30 px-2.5 font-semibold", alignOf(c))}><BookTerm head={c.head} next={cols[i + 1]?.head} /></th>)}</tr>
            </thead>
            <tbody>
              {loading ? Array.from({ length: 8 }, (_, i) => <tr key={i}>{select && <td className={cell} />}{cols.map((c) => <td key={c.key} {...attrs(c)} className={cell}><Skeleton className={cn("h-3.5 rounded", c.num ? "ml-auto w-16" : c.grow ? "w-2/5" : "w-12")} /></td>)}</tr>)
                : !list.length ? <tr><td colSpan={cols.length + (select ? 1 : 0)} className="px-4 py-12 text-center text-sm text-muted-foreground [word-break:keep-all]">{emptyText}</td></tr>
                : list.map((r, i) => {
                  const k = kind?.(r), can = opens(r), key = rowKey(r), on = i === at, picked = !!select && select.keys.has(key);
                  return (
                    <tr key={key} data-row={i} data-kind={k} data-picked={picked || undefined} aria-selected={on || undefined} aria-current={p.current === key || undefined}
                      onClick={() => { setAt(i); if (can) onOpen!(r); }}
                      className={cn("scroll-my-10", tone(k), can && "cursor-pointer hover:bg-primary/[0.04]", (p.current === key || picked) && "bg-primary/[0.08]", on && "group-focus/book:bg-primary/[0.1] group-focus/book:[box-shadow:inset_2px_0_0_hsl(var(--primary))]")}>
                      {select && <td className={cn(cell, boxCell)} onClick={(e) => e.stopPropagation()}>{picks(r) && <Box on={picked} label="이 줄 고르기" onChange={(sh) => { setAt(i); toggle(i, sh); }} />}</td>}
                      {cols.map((c, j) => <td key={c.key} {...attrs(c)} className={cn(cell, alignOf(c), c.num ? "tabular-nums" : "truncate", j === lead && !k && INDENT[Math.min(3, indent?.(r) ?? 0)], c.className)} title={!c.num && !c.cell ? text(c, r) || undefined : undefined}>{show(c, r)}</td>)}
                    </tr>
                  );
                })}
            </tbody>
            {foot && !loading && list.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 bg-[color-mix(in_srgb,hsl(var(--primary))_9%,hsl(var(--card)))] font-bold">
                <tr>{select && <td className="border-t-2 border-foreground/25" />}{cols.map((c, j) => <td key={c.key} {...attrs(c)} className={cn("h-9 border-t-2 border-foreground/25 px-2.5", alignOf(c), c.num && "tabular-nums", j === lead && c.foot === undefined && !c.align && "text-left")}>{c.foot === undefined ? (j === lead ? p.footLabel ?? "합계" : "") : typeof c.foot === "number" ? money(c.foot) : c.foot}</td>)}</tr>
              </tfoot>
            )}
          </table>
        </div>
        {detail.length > 0 && (
          <dl aria-label="선택한 줄 상세" className="book-row-extra flex-wrap gap-x-6 gap-y-1 border-t bg-muted/40 px-3 py-2 text-xs print:hidden">
            {detail.map((c) => (
              <div key={c.key} className="flex min-w-0 items-baseline gap-2">
                <dt className="shrink-0 text-muted-foreground">{c.head === "Code" ? <BookTerm head="Code" next={extra[c.key]} full /> : c.head}</dt>
                <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">{text(c, selected)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {!loading && more}
    </div>
  );
}
