import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Info, Loader2, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { BOOK_SUBS, tabLabel } from "@/lib/booksMenu";
import { cn } from "@/lib/utils";

/** 제목 띠·기능모음·액션바에 놓는 단추 하나 */
export type ShellAction = {
  key: string;
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
  disabled?: boolean;
  /** 못 누를 때의 까닭 (단추 위 풍선 글) */
  why?: string;
  /** primary = 가장 자주 누르는 것(채운 단추), danger = 지우기 */
  tone?: "primary" | "danger";
  /** 단축키 글 (「F8」). 걸기는 화면이 useBookKeys 로 한다 */
  hint?: string;
  busy?: boolean;
};

/** BooksPage 가 제목 띠에 비워 둔 자리: fn = 화면의 기능 단추와 기능모음, out = 엑셀·인쇄, keys = 단축키 안내(열어 둔 화면 줄의 오른쪽). /books 밖에서는 null 이라 부품이 제자리에 그린다 */
export type ShellSlots = { fn: HTMLElement | null; out: HTMLElement | null; keys?: HTMLElement | null };
const Slots = createContext<ShellSlots>({ fn: null, out: null, keys: null });
export const ShellSlotsProvider = Slots.Provider;
export const useShellSlots = () => useContext(Slots);

const GUIDE_KEY = "books.guide";
/** 사람이 접거나 편 적이 있으면 그것(이 기기에 기억). 없으면 null: 표의 열이 다 보일 때만 펴 둔다 */
const readGuide = (): boolean | null => { try { const v = localStorage.getItem(GUIDE_KEY); return v === null ? null : v !== "0"; } catch { return null; } };
/** 편 가이드 칸이 차지하는 너비 (w-64 + 사이 띄움) */
const GUIDE_W = 272;
/**
 * 가이드 칸을 편 채로 본문의 표가 옆으로 밀리지 않는지 (밀리면 오른쪽 금액 열이 가려진다). BookTable 과, 스스로 표를 그리는 화면이 data-book-fit 을 붙인 칸을 잰다.
 * 접혀 있을 때는 본문을 잠깐 가이드 칸만큼 좁혀서 잰다: 그리기 전에 되돌리므로 보이지 않고, 펴 있든 접혀 있든 같은 답이 나와 깜빡이지 않는다.
 */
export function guideFits(main: HTMLElement, open: boolean): boolean {
  const keep = main.style.maxWidth;
  if (!open) main.style.maxWidth = `${Math.max(0, main.clientWidth - GUIDE_W)}px`;
  let ok = true;
  for (const box of main.querySelectorAll<HTMLElement>("[data-book-table],[data-book-fit]")) if (box.scrollWidth > box.clientWidth + 1) { ok = false; break; }
  // 좁으면 스스로 줄어드는 표는 밀리지 않으므로, 줄이지 않은 너비로 잰다
  for (const n of main.querySelectorAll<HTMLElement>("[data-book-natural]")) if (n.offsetWidth > (n.parentElement?.clientWidth ?? 0) + 1) ok = false;
  if (!open) main.style.maxWidth = keep;
  return ok;
}
/** 가이드 칸은 1280px 부터 옆에 붙는다. 그보다 좁으면 「안내」 단추로 여는 창 */
function useWide() {
  const q = "(min-width: 1280px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

const toneOf = (a: ShellAction) => (a.tone === "primary" ? "default" : "outline") as "default" | "outline";
/** 제목 띠의 단추 줄: 앞의 것은 단추로, more 는 「기능모음」 아래로 펼친다 */
export function ShellButtons({ actions = [], more = [], className }: { actions?: ShellAction[]; more?: ShellAction[]; className?: string }) {
  if (!actions.length && !more.length) return null;
  return (
    <div className={cn("flex min-w-0 items-center gap-1.5 max-md:overflow-x-auto max-md:[scrollbar-width:none] md:flex-wrap", className)}>
      {actions.map((a) => (
        <Button key={a.key} type="button" size="sm" variant={toneOf(a)} data-tone={a.tone} disabled={a.disabled || a.busy} title={a.disabled && a.why ? a.why : a.hint ? `${a.label} (${a.hint})` : undefined} onClick={a.onClick}
          className={cn("h-10 shrink-0 gap-1.5 rounded-lg px-3 md:h-8 md:rounded-[8px] md:px-2.5 md:text-[13px]", a.tone !== "primary" && "bg-card", a.tone === "danger" && "text-destructive hover:text-destructive")}>
          {a.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : a.icon && <a.icon className="h-3.5 w-3.5" />}{a.label}
        </Button>
      ))}
      {more.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" size="sm" variant="outline" className="h-10 shrink-0 gap-1 rounded-lg bg-card px-3 md:h-8 md:rounded-[8px] md:px-2.5 md:text-[13px]">기능모음<ChevronDown className="h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            {more.map((a) => (
              <DropdownMenuItem key={a.key} disabled={a.disabled || a.busy} onSelect={a.onClick} className={cn("min-h-10 gap-2 md:min-h-8 md:text-[13px]", a.tone === "danger" && "text-destructive focus:text-destructive")}>
                {a.icon && <a.icon className="h-3.5 w-3.5" />}<span className="flex-1">{a.label}</span>{a.hint && <span className="text-[11px] text-muted-foreground">{a.hint}</span>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export type ActionBarProps = {
  /** 체크한 줄 수. 0 이면 그리지 않는다 */
  count: number;
  /** 체크를 모두 푼다 */
  onClear: () => void;
  /** 고른 줄로 할 수 있는 일 (복사, 이동, 인쇄, 삭제 …) */
  actions: ShellAction[];
  /** 「전표」처럼 세는 것의 이름. 기본 「건」 → 「3건 고름」 */
  unit?: string;
  className?: string;
};
/**
 * 아래 액션바: 체크한 줄이 있을 때만 화면 아래에 붙어 「N건 고름」과 할 수 있는 일을 보인다.
 * 화면 아래에 떠 있고(본문 너비만큼), 휴대폰은 아래 탭 줄 바로 위에 뜬다.
 */
export function ActionBar({ count, onClear, actions, unit = "건", className }: ActionBarProps) {
  // Layout 의 main 이 스스로 구르고 화면 틀에 transform 이 있어 sticky·fixed 가 제자리에 서지 않는다: body 에 그리고, 본문 너비는 제자리의 빈 줄에서 잰다
  const anchor = useRef<HTMLDivElement>(null), [box, setBox] = useState<{ left: number; width: number } | null>(null);
  const on = count > 0;
  useLayoutEffect(() => {
    const el = anchor.current;
    if (!on || !el) return;
    const measure = () => { const r = el.getBoundingClientRect(); setBox((b) => (b && b.left === r.left && b.width === r.width ? b : { left: r.left, width: r.width })); };
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el); ro?.observe(document.body);
    window.addEventListener("resize", measure);
    return () => { ro?.disconnect(); window.removeEventListener("resize", measure); };
  }, [on]);
  if (!on) return null;
  const bar = (
    <div role="toolbar" aria-label="고른 줄로 할 일" style={box ? { left: box.left, width: box.width } : undefined}
      className={cn("fixed bottom-3 z-40 flex min-w-0 items-center gap-2 rounded-xl bg-foreground px-3 py-2 text-background shadow-lg max-md:bottom-[calc(4rem+var(--sab,0px))] print:hidden", !box && "inset-x-3", className)}>
      <button type="button" onClick={onClear} aria-label="고른 것 풀기" title="고른 것 풀기 (Esc)" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-background/70 hover:bg-background/15 hover:text-background"><X className="h-4 w-4" /></button>
      <p className="shrink-0 text-[13px]" aria-live="polite"><b className="tabular-nums">{count.toLocaleString("ko-KR")}{unit}</b> 고름</p>
      <div className="ml-auto flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {actions.map((a) => (
          <button key={a.key} type="button" disabled={a.disabled || a.busy} title={a.disabled && a.why ? a.why : undefined} onClick={a.onClick}
            className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-background/30 px-3 text-[13px] font-medium hover:bg-background/15 disabled:opacity-40 md:h-8 md:px-2.5", a.tone === "primary" && "border-transparent bg-primary text-primary-foreground hover:bg-primary/90", a.tone === "danger" && "text-rose-300 dark:text-rose-600")}>
            {a.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : a.icon && <a.icon className="h-3.5 w-3.5" />}{a.label}
          </button>
        ))}
      </div>
    </div>
  );
  // 빈 줄: 너비를 재는 자리이자, 띠가 마지막 줄을 가리지 않게 띄우는 자리
  return <><div ref={anchor} className="h-12 print:hidden" aria-hidden />{typeof document === "undefined" ? bar : createPortal(bar, document.body)}</>;
}

export type BookShellProps = {
  /** 제목 띠 오른쪽의 기능 단추 (둘에서 넷). 이 화면에서 가장 자주 하는 일 */
  actions?: ShellAction[];
  /** 「기능모음」 아래로 펼치는 나머지 기능 */
  more?: ShellAction[];
  /** 조회 영역: <BookBar …/> */
  bar?: ReactNode;
  /** 조회 영역과 표 사이의 알림 (기초 잔액 없음, 가린 전표 …) */
  notes?: ReactNode;
  /** 본문: <BookTable …/> (여러 개여도 된다) */
  children: ReactNode;
  /** 아래 분개 칸: <SplitLines …/>. 있으면 표 높이가 그만큼 줄어든다 */
  split?: ReactNode;
  /** 오른쪽 가이드 칸의 내용: <GuidePanel …/>. 1280px 부터 옆에 붙고 접을 수 있다(표의 열이 다 보일 때만 펴 두고, 사람이 접거나 편 것은 기억). 좁으면 「안내」 단추로 연다 */
  guide?: ReactNode;
  /** 체크한 줄로 할 일: 아래 액션바 */
  select?: ActionBarProps;
  className?: string;
};
/**
 * 회계 화면 한 장의 배치: 제목 띠의 기능 단추 · 조회 영역 · 본문 표 · 아래 분개 칸 · 오른쪽 가이드 칸 · 아래 액션바.
 * 제목(화면 이름)과 전체메뉴, 열어 둔 화면 줄은 BooksPage 가 그린다. /books 밖에서 쓰면 기능 단추를 조회 영역 위에 그린다.
 */
export function BookShell({ actions, more, bar, notes, children, split, guide, select, className }: BookShellProps) {
  const slots = useShellSlots(), phone = useIsMobile(), wide = useWide();
  const [pref, setPref] = useState(readGuide), [fits, setFits] = useState(true), [sheet, setSheet] = useState(false);
  const side = !!guide && wide, open = pref ?? fits;
  const main = useRef<HTMLDivElement>(null), openRef = useRef(open);
  openRef.current = open;
  const toggle = () => { try { localStorage.setItem(GUIDE_KEY, open ? "0" : "1"); } catch { /* 기억 못 해도 그대로 */ } setPref(!open); };
  // 사람이 고른 적이 없으면 표의 열이 다 보이는지 재서 펴거나 접는다 (표가 바뀌거나 창 크기가 바뀔 때마다)
  const auto = side && pref === null;
  useLayoutEffect(() => {
    const el = main.current;
    if (!auto || !el) return;
    let raf = 0;
    const measure = () => setFits(guideFits(el, openRef.current));
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later), mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(later);
    ro?.observe(el); mo?.observe(el, { childList: true, subtree: true });
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); mo?.disconnect(); };
  }, [auto]);
  const guideBtn: ShellAction[] = guide && !wide ? [{ key: "guide", label: "안내", icon: Info, onClick: () => setSheet(true) }] : [];
  const buttons = <ShellButtons actions={[...(actions ?? []), ...guideBtn]} more={more} />;
  return (
    <div className={cn("space-y-2", className)} style={split && !phone ? ({ "--book-table-h": "max(12rem, calc(100dvh - 29rem))" } as React.CSSProperties) : undefined}>
      {slots.fn ? createPortal(buttons, slots.fn) : (actions?.length || more?.length || guideBtn.length) ? <div className="flex justify-end print:hidden">{buttons}</div> : null}
      <div className={cn("flex min-w-0 items-start", side && open ? "gap-5" : "gap-2")}>
        <div ref={main} className="min-w-0 flex-1 space-y-2">
          {bar}
          {notes}
          {children}
          {split}
          {select && <ActionBar {...select} />}
        </div>
        {side && (
          <aside aria-label="가이드" className={cn("sticky top-2 shrink-0 self-start print:hidden", open ? "w-64" : "w-5")}>
            <button type="button" onClick={toggle} aria-expanded={open} aria-label={open ? "가이드 접기" : "가이드 펴기"} title={open ? "가이드 접기" : "가이드 펴기"}
              className={cn("absolute top-2 z-10 flex h-10 w-4 items-center justify-center rounded-md border bg-card text-muted-foreground hover:text-foreground", open ? "-left-4" : "left-0.5")}>
              {open ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
            </button>
            {open && <div className="max-h-[calc(100dvh-9rem)] overflow-y-auto rounded-xl border bg-card">{guide}</div>}
          </aside>
        )}
      </div>
      {guide && !wide && (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent side={phone ? "bottom" : "right"} className={cn("gap-0 overflow-y-auto p-0", phone ? "max-h-[80dvh] rounded-t-2xl" : "w-[20rem] sm:max-w-[20rem]")}>
            <SheetTitle className="px-4 pb-2 pt-4 text-base">안내</SheetTitle><SheetDescription className="sr-only">이 화면에 적는 법과 거래처 정보</SheetDescription>
            {guide}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

/** 아직 만들지 않은 화면의 빈 껍데기: 이름과 설명만 보인다. 만드는 사람이 BookShell 로 바꾼다 */
export function Soon({ tab }: { tab: string }) {
  return (
    <BookShell>
      <div className="rounded-xl border bg-card px-4 py-14 text-center">
        <p className="text-base font-semibold">{tabLabel(tab)}</p>
        <p className="mt-1 text-sm text-muted-foreground [word-break:keep-all]">{BOOK_SUBS[tab]}</p>
        <p className="mt-3 text-[13px] text-muted-foreground">이 화면은 만드는 중이에요.</p>
      </div>
    </BookShell>
  );
}
