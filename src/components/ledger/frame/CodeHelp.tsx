import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PARTNER_KIND } from "@/lib/ledgerBooks";
import { findAccounts, type Chart, type ChartAccount } from "@/lib/chart";
import { cn } from "@/lib/utils";
import { fetchPartners } from "./bookData";
import { parseCodeRange, type CodeRange } from "./codeRange";
import { findPartners } from "./PartnerPick";
import { Kbd } from "./shortcuts";

/** 코드도움 창에서 고른 것. 계정은 code = 계정 번호, 거래처는 code = 거래처 코드(아직 없으면 "") */
export type CodeItem = { code: string; name: string; /** 계정의 묶음(당좌자산 …), 거래처의 구분(고객·업체 …) */ sub?: string; /** 거래처의 사업자번호 */ bizno?: string | null; account?: ChartAccount };
export type CodeHelpProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "account" | "partner";
  /** 계정 코드도움에 쓴다 (useChart().chart) */
  chart?: Chart;
  /** 고를 수 있는 계정만 */
  filter?: (a: ChartAccount) => boolean;
  /** 창을 열 때 찾는 말 (칸에 치던 글) */
  query?: string;
  /** 하나 고르기 (Enter, 줄 누르기) */
  onPick?: (item: CodeItem) => void;
  /** 구간 고르기 (조회 조건): 주면 처음 줄을 누르고 Shift 를 누른 채 끝 줄을 눌러 구간을 넣는다. 찾는 칸에 「102~110」 을 쳐도 된다 */
  onRange?: (range: CodeRange, items: CodeItem[]) => void;
};

/** 거래처 목록: gl_partner_list (코드·이름·사업자번호로 찾기, 구간). 코드를 아직 매기지 않았거나 목록에 없으면 고객·업체 이름 찾기도 함께 (코드 없이) */
async function partnerList(q: string, range: CodeRange | null): Promise<CodeItem[]> {
  const r = await fetchPartners({ q: range ? undefined : q || undefined, active: true, limit: 300, ...(range ? { range: [range.from ? Number(range.from) : null, range.to ? Number(range.to) : null] as [number | null, number | null] } : {}) });
  const coded: CodeItem[] = r.rows.map((x) => ({ code: String(x.code), name: x.name, sub: PARTNER_KIND[x.kind], bizno: x.bizno }));
  if (range || !q || coded.length >= 8) return coded;
  const seen = new Set(coded.map((c) => c.name));
  return [...coded, ...(await findPartners(q)).filter((h) => !seen.has(h.name)).map((h) => ({ code: "", name: h.name, sub: PARTNER_KIND[h.kind] }))];
}

/**
 * 코드도움 창 (F2, 칸을 두 번 누르기): 계정과목이나 거래처를 번호·이름으로 찾아 고른다. ↑↓ 로 옮기고 Enter 로 고른다.
 * AccountPick·PartnerPick 은 F2 로 이 창을 스스로 연다. 화면이 직접 열 때:
 *   <CodeHelp kind="account" chart={chart} open={open} onOpenChange={setOpen} onPick={(it) => setCode(it.code)} />
 *   <CodeHelp kind="account" chart={chart} open={open} onOpenChange={setOpen} onRange={(r) => setRange(r)} />      // 조회 조건의 구간
 */
export function CodeHelp({ open, onOpenChange, kind, chart, filter, query = "", onPick, onRange }: CodeHelpProps) {
  const [q, setQ] = useState(query), [at, setAt] = useState(0), [anchor, setAnchor] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null), term = useDeferredValue(q.trim());
  useEffect(() => { if (open) { setQ(query); setAt(0); setAnchor(null); } }, [open, query]);
  const typed = onRange && /[~]|\d\s*-\s*\d/.test(term) ? parseCodeRange(term) : null;
  const partners = useQuery({ queryKey: ["code-help", "partner", term], enabled: open && kind === "partner", staleTime: 30_000, queryFn: () => partnerList(term, typed), placeholderData: (o: CodeItem[] | undefined) => o });
  const items = useMemo<CodeItem[]>(() => {
    if (kind === "partner") return partners.data ?? [];
    if (!chart) return [];
    const all = typed ? chart.list.filter((a) => (!typed.from || Number(a.code) >= Number(typed.from)) && (!typed.to || Number(a.code) <= Number(typed.to))) : findAccounts(chart, term, 400);
    return (filter ? all.filter(filter) : all).map((a) => ({ code: a.code, name: a.name, sub: a.group, account: a }));
  }, [kind, chart, term, typed?.from, typed?.to, filter, partners.data]); // eslint-disable-line react-hooks/exhaustive-deps -- typed 는 글에서 나온 값
  useEffect(() => { if (at >= items.length) setAt(Math.max(0, items.length - 1)); }, [at, items.length]);
  useEffect(() => { list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView?.({ block: "nearest" }); }, [at]);
  const span = anchor === null ? null : [Math.min(anchor, at), Math.max(anchor, at)] as const;
  const close = () => onOpenChange(false);
  const pick = (i: number) => {
    const it = items[i];
    // 목록에 없는 거래처는 친 이름 그대로 (은행, 세무서처럼 등록하지 않은 곳)
    if (!it) { if (kind === "partner" && onPick && term && !partners.isFetching) { onPick({ code: "", name: term }); close(); } return; } if (onPick) { onPick(it); close(); } else if (onRange) { onRange({ from: it.code, to: it.code }, [it]); close(); }
  };
  const putRange = () => {
    if (!onRange) return;
    if (typed && !span) { onRange(typed, items); close(); return; }
    const [a, b] = span ?? [at, at], sel = items.slice(a, b + 1).filter((x) => x.code);
    if (!sel.length) return;
    onRange({ from: sel[0].code, to: sel[sel.length - 1].code }, sel); close();
  };
  const name = kind === "account" ? "계정과목" : "거래처";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(40rem,88dvh)] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg" onOpenAutoFocus={(e) => { e.preventDefault(); const el = (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>("input"); el?.focus(); el?.select(); }}>
        <DialogHeader className="border-b px-4 py-3 text-left"><DialogTitle className="text-base">{name} 코드도움</DialogTitle>
          <DialogDescription className="text-xs">{onRange ? "처음 줄을 누르고 Shift 를 누른 채 끝 줄을 누르면 구간이 골라져요. 「102~110」 처럼 쳐도 돼요." : "번호나 이름 두 글자를 치고, 위아래 화살표로 옮겨 Enter 로 골라요."}</DialogDescription></DialogHeader>
        <div className="relative border-b">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input type="text" role="combobox" aria-expanded aria-controls="code-help-list" aria-label={`${name} 찾기`} autoComplete="off" spellCheck={false} value={q} placeholder={kind === "account" ? "번호나 이름 (예: 108, 외상)" : "코드나 이름"}
            onChange={(e) => { setQ(e.target.value); setAt(0); setAnchor(null); }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const to = Math.min(items.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1))); if (onRange && e.shiftKey && anchor === null) setAnchor(at); if (!e.shiftKey) setAnchor(null); setAt(to); }
              else if (e.key === "Enter") { e.preventDefault(); if (onRange && (span || typed)) putRange(); else pick(at); }
            }}
            className="h-11 w-full bg-transparent pl-10 pr-4 text-base focus-visible:outline-none md:text-sm" />
        </div>
        <div ref={list} id="code-help-list" role="listbox" aria-label={`${name} 목록`} aria-multiselectable={onRange ? true : undefined} className="min-h-40 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-10 grid grid-cols-[4.5rem_minmax(0,1fr)_6.5rem] border-b-2 border-foreground/30 bg-muted px-2 text-xs font-semibold text-foreground/75"><span className="px-2 py-1.5">코드</span><span className="px-2 py-1.5">{name}명</span><span className="px-2 py-1.5">{kind === "account" ? "분류" : "구분"}</span></div>
          {items.map((it, i) => { const inSpan = !!span && i >= span[0] && i <= span[1]; return (
            <div key={`${it.code}:${it.name}:${i}`} role="option" data-at={i} aria-selected={i === at || inSpan} onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { if (onRange && e.shiftKey) { if (anchor === null) setAnchor(at); setAt(i); } else if (onRange && !onPick) { setAnchor(null); setAt(i); } else pick(i); }} onDoubleClick={() => pick(i)}
              className={cn("grid min-h-9 cursor-pointer grid-cols-[4.5rem_minmax(0,1fr)_6.5rem] items-center border-b px-2 text-[13px]", inSpan ? "bg-primary/[0.12]" : i === at ? "bg-primary/[0.08] [box-shadow:inset_2px_0_0_hsl(var(--primary))]" : "hover:bg-muted/50")}>
              <span className="px-2 font-medium tabular-nums">{it.code || <span className="font-normal text-muted-foreground">없음</span>}</span><span className="min-w-0 truncate px-2">{it.name}{it.bizno && <span className="ml-2 text-xs text-muted-foreground tabular-nums">{it.bizno}</span>}</span><span className="truncate px-2 text-xs text-muted-foreground">{it.sub}</span>
            </div>
          ); })}
          {!items.length && <p className="px-4 py-8 text-center text-[13px] text-muted-foreground [word-break:keep-all]">{kind === "partner" && partners.isFetching ? "찾는 중이에요" : kind === "partner" && !term ? "거래처 이름이나 코드를 쳐 주세요." : kind === "account" ? "맞는 계정이 없어요. 계정과목 메뉴에서 더할 수 있어요." : "맞는 거래처가 없어요. Enter 를 치면 적은 이름 그대로 들어가요."}</p>}
        </div>
        <div className="flex items-center gap-3 border-t px-4 py-2 text-xs text-muted-foreground">
          <span className="hidden items-center gap-1 md:flex"><Kbd>↑↓</Kbd>옮기기</span><span className="hidden items-center gap-1 md:flex"><Kbd>Enter</Kbd>고르기</span>{onRange && <span className="hidden items-center gap-1 md:flex"><Kbd>Shift</Kbd>구간</span>}
          <span className="ml-auto tabular-nums">{items.length.toLocaleString("ko-KR")}개</span>
          {onRange && <Button type="button" size="sm" className="h-8 px-3 text-xs" disabled={!items.length} onClick={putRange}>{span && span[0] !== span[1] ? `${items[span[0]]?.code}~${items[span[1]]?.code} 넣기` : typed ? "이 구간 넣기" : "고른 것 넣기"}</Button>}
          <Button type="button" size="sm" variant="outline" className="h-8 px-3 text-xs" onClick={close}>닫기</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
