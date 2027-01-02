import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, BookOpen, ChartNoAxesCombined, ChevronDown, ChevronRight, Landmark, LayoutGrid, ReceiptText, Search, Star, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MY_MENU_KEY, OPEN_TABS_KEY, closeTab, findMenu, menuItem, myMenuItems, openTab, readMyMenu, readOpenTabs, tabLabel, toggleMyMenu, type BookMenuGroup, type BookMenuItem } from "@/lib/booksMenu";
import { cn } from "@/lib/utils";
import { useBookKeys } from "./shortcuts";

/** 마이메뉴 (별표한 메뉴): 이 기기에 기억한다 */
export function useMyMenu() {
  const [list, setList] = useState<string[]>(() => { try { return readMyMenu(localStorage.getItem(MY_MENU_KEY)); } catch { return readMyMenu(null); } });
  const toggle = (id: string) => setList((l) => { const next = toggleMyMenu(l, id); try { localStorage.setItem(MY_MENU_KEY, JSON.stringify(next)); } catch { /* 기억 못 해도 그대로 */ } return next; });
  return { list, toggle };
}
/** 열어 둔 화면 줄: 이 창을 닫을 때까지 기억한다. 지금 화면은 저절로 더해진다 */
export function useOpenTabs(current: string) {
  const [list, setList] = useState<string[]>(() => { try { return openTab(readOpenTabs(sessionStorage.getItem(OPEN_TABS_KEY)), current); } catch { return [current]; } });
  useEffect(() => { setList((l) => openTab(l, current)); }, [current]);
  useEffect(() => { try { sessionStorage.setItem(OPEN_TABS_KEY, JSON.stringify(list)); } catch { /* 기억 못 해도 그대로 */ } }, [list]);
  /** 이름표 닫기. 지금 화면을 닫았으면 옮겨 갈 화면을 돌려준다 */
  const close = (tab: string) => { const r = closeTab(list, tab, current); setList(r.list); return r.go; };
  return { list, close };
}

type MenuProps = {
  groups: BookMenuGroup[];
  /** 지금 화면 (?tab= 값) */
  current: string;
  /** 장부 화면으로 가는 주소 (조회 조건을 지닌 채): pick.link */
  linkOf: (tab: string) => string;
  my: ReturnType<typeof useMyMenu>;
  className?: string;
};
const hrefOf = (it: BookMenuItem, linkOf: (tab: string) => string) => (it.out ? it.to : linkOf(it.id));

// 화면 이름·권한·조회 기간은 기존 메뉴에서 가져오고, 하는 일만 쉬운 말로 덧붙인다.
const tasks = [
  { id: "fund", title: "오늘 통장과 금고 보기", icon: Landmark, tone: "bg-blue-500/10 text-blue-700 dark:text-blue-300" },
  { id: "is", title: "얼마나 벌었는지 보기", icon: ChartNoAxesCombined, tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  { id: "vatform", title: "예상 부가세 확인하기", icon: ReceiptText, tone: "bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  { id: "partner", title: "거래처에 줄 돈·받을 돈", icon: ArrowLeftRight, tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
];

function TaskLinks({ groups, current, linkOf, onClose }: Pick<MenuProps, "groups" | "current" | "linkOf"> & { onClose: () => void }) {
  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
      <h2 className="mb-3 text-lg font-bold tracking-tight sm:mb-5 sm:text-xl">무엇을 확인할까요?</h2>
      <ul className="grid gap-2 sm:grid-cols-2 sm:gap-3">
        {tasks.map(({ id, title, icon: Icon, tone }) => {
          const it = menuItem(groups, id);
          if (!it) return null;
          return (
            <li key={id}>
              <Link to={hrefOf(it, linkOf)} onClick={onClose} aria-current={current === id ? "page" : undefined}
                className="group flex h-full items-center gap-3 rounded-xl border bg-card p-3 transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-primary sm:relative sm:flex-col sm:items-start sm:p-4">
                <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", tone)}><Icon className="h-5 w-5" aria-hidden /></span>
                <span className="min-w-0 flex-1 [word-break:keep-all]">
                  <span className="block text-[15px] font-semibold tracking-tight sm:text-base">{title}</span>
                  <span className="mt-0.5 block text-[13px] text-muted-foreground">{it.label}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary sm:absolute sm:right-4 sm:top-7" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** M으로 열고, 메뉴 찾기에서 Enter를 치면 전문가용 장부를 펼치지 않아도 첫 결과로 간다. */
export function BookMenuButton({ groups, current, linkOf, my, className }: MenuProps) {
  const [open, setOpen] = useState(false), [view, setView] = useState<"all" | "my">("all"), [q, setQ] = useState(""), [at, setAt] = useState<string>("");
  const [expert, setExpert] = useState(false);
  const showMenu = () => { setExpert(false); setOpen(true); };
  useBookKeys({ M: showMenu });
  useEffect(() => { if (open) { setQ(""); setAt(groups.find((g) => g.items.some((i) => i.id === current))?.id ?? groups[0]?.id ?? ""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- 열 때만 맞춘다
  const found = useMemo(() => findMenu(groups, q, 30), [groups, q]);
  const group = groups.find((g) => g.id === at) ?? groups[0], mine = myMenuItems(groups, my.list);
  const item = (it: BookMenuItem, withGroup?: boolean) => {
    const on = my.list.includes(it.id);
    return (
      <li key={it.id} className="flex min-w-0 items-center">
        <Link to={hrefOf(it, linkOf)} onClick={() => setOpen(false)} aria-current={it.id === current ? "page" : undefined}
          className={cn("flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 text-sm hover:bg-primary/[0.07] md:min-h-9 md:text-[13px]", it.id === current && "bg-primary/[0.08] font-semibold text-primary")}>
          <span className="min-w-0 [overflow-wrap:anywhere]">{it.label}</span>{(withGroup || it.out) && <span className="shrink-0 text-[11px] font-normal text-muted-foreground">{it.group}</span>}
        </Link>
        <button type="button" aria-pressed={on} aria-label={on ? `${it.label} 마이메뉴에서 빼기` : `${it.label} 마이메뉴에 넣기`} title={on ? "마이메뉴에서 빼기" : "마이메뉴에 넣기"} onClick={() => my.toggle(it.id)}
          className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-muted md:h-8 md:w-8", on ? "text-amber-500" : "text-muted-foreground/40 hover:text-muted-foreground")}><Star className="h-3.5 w-3.5" fill={on ? "currentColor" : "none"} /></button>
      </li>
    );
  };
  const tab = (v: "all" | "my", label: string) => <button type="button" role="tab" aria-selected={view === v && !q} onClick={() => { setView(v); setQ(""); }} className={cn("h-11 shrink-0 whitespace-nowrap border-b-2 px-2.5 text-sm font-semibold sm:px-3 md:h-10", view === v && !q ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</button>;
  return (
    <>
      <button type="button" onClick={showMenu} title="전체메뉴 (M)" className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold hover:bg-primary-foreground/15 max-md:h-11", className)}><LayoutGrid className="h-4 w-4" /><span className="max-sm:sr-only">전체메뉴</span></button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[min(31rem,88dvh)] max-h-[calc(100dvh-2*max(var(--sat),var(--sab))-1rem)] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-2xl [&>button:last-child]:right-1 [&>button:last-child]:top-1 [&>button:last-child]:grid [&>button:last-child]:size-11 [&>button:last-child]:place-items-center" onOpenAutoFocus={(e) => { if (window.matchMedia?.("(max-width: 767px)").matches) e.preventDefault(); }}>
          <DialogTitle className="sr-only">전체메뉴</DialogTitle><DialogDescription className="sr-only">회계 장부의 모든 화면. 메뉴를 찾거나 별표로 마이메뉴에 넣어요.</DialogDescription>
          <div className="flex shrink-0 items-center gap-1 border-b bg-card py-1 pl-2 pr-12 max-sm:gap-0" role="tablist" aria-label="메뉴 보기">
            {tab("all", "전체메뉴")}{tab("my", "마이메뉴")}
            <div className="relative ml-auto min-w-0 flex-1 sm:w-60 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground max-[350px]:hidden" />
              <input type="search" aria-label="메뉴 찾기" placeholder="메뉴 찾기" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && found[0]) { e.preventDefault(); (e.currentTarget.closest("[role=dialog]")?.querySelector<HTMLAnchorElement>("[data-found] a"))?.click(); } }}
                className="h-9 w-full rounded-md border bg-background pl-8 pr-2 text-base max-[350px]:pl-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:text-[13px] [&::-webkit-search-cancel-button]:hidden" />
            </div>
          </div>
          {q.trim() ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-3" data-found>
              {found.length ? <ul className="grid gap-x-3 sm:grid-cols-2">{found.map((it) => item(it, true))}</ul> : <p className="py-10 text-center text-sm text-muted-foreground">「{q.trim()}」 에 맞는 메뉴가 없어요.</p>}
            </div>
          ) : view === "my" ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {mine.length ? <ul className="grid gap-x-3 sm:grid-cols-2 md:grid-cols-3">{mine.map((it) => item(it, true))}</ul> : <p className="py-10 text-center text-sm text-muted-foreground [word-break:keep-all]">아직 없어요. 전체메뉴에서 자주 여는 화면의 별을 눌러 주세요.</p>}
              <p className="mt-3 px-2.5 text-xs text-muted-foreground">마이메뉴는 이 기기에만 기억해요.</p>
            </div>
          ) : (
            <>
              {!expert && <TaskLinks groups={groups} current={current} linkOf={linkOf} onClose={() => setOpen(false)} />}
              <button type="button" aria-expanded={expert} onClick={() => setExpert((v) => !v)}
                className="flex min-h-14 shrink-0 items-center gap-2.5 border-y bg-card px-5 text-sm font-semibold hover:bg-muted focus-visible:outline-offset-[-3px] sm:px-6">
                <BookOpen aria-hidden className="h-4 w-4 text-muted-foreground" />
                전문가용 장부
                <ChevronDown aria-hidden className={cn("ml-auto h-4 w-4", expert && "rotate-180")} />
              </button>
              {expert && (
                <div className="flex min-h-0 flex-1">
                  <ul role="tablist" aria-label="메뉴 묶음" aria-orientation="vertical" className="w-24 shrink-0 overflow-y-auto bg-primary py-2 text-primary-foreground sm:w-40">
                    {groups.map((g, i) => <li key={g.id} className={cn(g.out && !groups[i - 1]?.out && "mt-2 border-t border-primary-foreground/25 pt-2")}>
                      <button type="button" role="tab" aria-selected={g.id === group?.id} onClick={() => setAt(g.id)} onMouseEnter={() => setAt(g.id)} className={cn("flex min-h-11 w-full items-center px-3 text-left text-sm md:min-h-9 md:text-[13px]", g.id === group?.id ? "bg-background font-semibold text-foreground" : "hover:bg-primary-foreground/15")}>{g.label}</button></li>)}
                  </ul>
                  <div className="min-w-0 flex-1 overflow-y-auto p-1.5 sm:p-3" role="tabpanel" aria-label={group?.label}>
                    <p className="mb-1 border-b-2 border-foreground/30 px-2.5 pb-1.5 text-[13px] font-bold">{group?.label}{group?.out && <span className="ml-2 text-xs font-normal text-muted-foreground">다른 화면으로 가요</span>}</p>
                    <ul className="grid gap-x-3 md:grid-cols-2">{group?.items.map((it) => item(it))}</ul>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 열어 둔 화면 줄: 최근 연 화면의 이름표. 눌러서 오가고 × 로 닫는다 */
export function OpenTabs({ tabs, current, linkOf, onClose, className }: { tabs: string[]; current: string; linkOf: (tab: string) => string; onClose: (tab: string) => void; className?: string }) {
  // 이름표가 화면보다 많으면 지금 화면의 것이 보이게 줄을 옆으로 민다 (화면 전체는 움직이지 않게 줄만)
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = nav.current;
    if (!box) return;
    const show = () => {
      const on = box.querySelector<HTMLElement>("[aria-current=page]")?.parentElement;
      if (!on || box.scrollWidth <= box.clientWidth) return;
      const left = on.offsetLeft - box.offsetLeft, pad = 24;
      if (left - pad < box.scrollLeft) box.scrollLeft = Math.max(0, left - pad);
      else if (left + on.offsetWidth + pad > box.scrollLeft + box.clientWidth) box.scrollLeft = left + on.offsetWidth + pad - box.clientWidth;
    };
    show();
    // 옆의 단축키 안내가 뒤늦게 그려져 줄이 좁아질 때도 다시 맞춘다
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(show);
    ro?.observe(box);
    return () => ro?.disconnect();
  }, [current, tabs.length]);
  return (
    <nav ref={nav} aria-label="열어 둔 화면" className={cn("flex min-w-0 items-end gap-0.5 overflow-x-auto border-b [scrollbar-width:none] print:hidden", className)}>
      {tabs.map((t) => { const on = t === current; return (
        <span key={t} className={cn("group/tab -mb-px flex h-9 shrink-0 items-center rounded-t-md border border-b-0 text-[13px] max-md:h-10", on ? "border-border bg-card font-semibold text-foreground [box-shadow:inset_0_2px_0_hsl(var(--primary))]" : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground")}>
          <Link to={linkOf(t)} replace aria-current={on ? "page" : undefined} className="flex h-full items-center pl-3 pr-1">{tabLabel(t)}</Link>
          {tabs.length > 1 ? <button type="button" aria-label={`${tabLabel(t)} 닫기`} onClick={() => onClose(t)} className={cn("mr-1 flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground", !on && "md:opacity-0 md:group-hover/tab:opacity-100 md:focus-visible:opacity-100")}><X className="h-3 w-3" /></button> : <span className="w-2" />}
        </span>
      ); })}
    </nav>
  );
}
