import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/page/PageParts";
import { cn } from "@/lib/utils";
import { kstDate, useMe } from "@/hooks/useMyAttendance";
import { useUserRole } from "@/hooks/useUserRole";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { useLeaveCalendar } from "@/lib/hrApi";
import { knowsHolidayYear } from "@/lib/krHolidays";
import {
  DEFAULT_FILTER, DOW, addDays, FILTER_KEYS, TONE_STYLE, filterTone, agendaDays, barText, buildCalendar, dayLabel, dowOf, gridRange, isOffDay,
  monthEvents, monthGrid, relLabel, shiftMonth, visibleDay, visitSummary, weekBars,
  type CalFilter, type CalFilterKey, type CalItem, type CompanyEvent,
} from "@/lib/companyCalendar";
import { useCalendarVisits, useCompanyEvents, useUndatedVisitCount } from "@/components/calendar/calendarData";
import { EventDetailDialog, EventFormDialog } from "@/components/calendar/EventDialogs";
import { CalendarDays, ChevronLeft, ChevronRight, Filter, Loader2, Plus, Truck, UserRound } from "lucide-react";
import { useOpenParam } from "@/hooks/useOpenParam";

const isIso = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const FILTER_KEY = "calendar.filter.v1";
const VIEW_KEY = "calendar.view.v1";
function readFilter(): CalFilter {
  try {
    const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
    if (v && Array.isArray(v.hidden)) return { ...DEFAULT_FILTER, ...v };
  } catch { /* 저장소를 못 쓰면 기본값 */ }
  return DEFAULT_FILTER;
}
function readView(): "month" | "list" {
  try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "month"; } catch { return "month"; }
}
function save(key: string, v: string) { try { localStorage.setItem(key, v); } catch { /* 무시 */ } }

/** 화면 폭에 따라 한 주에 겹쳐 보일 줄 수 (휴대폰 3 · 그보다 넓으면 4) */
function useLaneMax() {
  const q = () => (typeof window === "undefined" || window.innerWidth < 640 ? 3 : 4);
  const [n, setN] = useState(q);
  useEffect(() => {
    const on = () => setN(q());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return n;
}

/** 회사 달력: 공휴일·휴가·교육·출장·출근·개인 일정·방문수리를 한 달력에 */
export default function CompanyCalendar() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const today = kstDate();
  const [sel, setSel] = useState(() => (isIso(params.get("d")) ? params.get("d")! : today));
  const [ym, setYm] = useState(() => sel.slice(0, 7));
  const [view, setView] = useState<"month" | "list">(readView);
  const [filter, setFilter] = useState<CalFilter>(readFilter);
  const [showPast, setShowPast] = useState(false);
  const [formOpen, setFormOpen] = useState(params.get("new") === "1");
  const [formDate, setFormDate] = useState(sel);
  const [editing, setEditing] = useState<CompanyEvent | null>(null);
  const [detail, setDetail] = useState<CompanyEvent | null>(null);
  const laneMax = useLaneMax();

  // 알림을 눌러 ?d= 로 다시 들어오면 그날로
  const dParam = params.get("d");
  useEffect(() => {
    if (isIso(dParam)) { setSel(dParam); setYm(dParam.slice(0, 7)); }
  }, [dParam]);
  useOpenParam("new", true, () => setFormOpen(true));

  const { userId, isAdmin, hasPermission } = useUserRole();
  const { data: me } = useMe();
  const myName = me?.name ?? null;
  const canVisits = hasPermission("view_onsite");
  const { from, to } = gridRange(ym);
  const events = useCompanyEvents(from, to);
  const leaves = useLeaveCalendar(from, to);
  const visits = useCalendarVisits(from, to, canVisits);
  const undated = useUndatedVisitCount(canVisits);
  const { data: staff = [] } = useStaffDirectory();
  const branchOf = useMemo(() => {
    const m = new Map(staff.map((s) => [s.name, s.branch ?? null]));
    return (n: string) => m.get(n) ?? null;
  }, [staff]);
  const map = useMemo(
    () => buildCalendar({ from, to, events: events.data, leaves: leaves.data, visits: canVisits ? visits.data : [], branchOf }),
    [from, to, events.data, leaves.data, visits.data, canVisits, branchOf],
  );
  const loading = events.isLoading || leaves.isLoading || (canVisits && visits.isLoading);

  const setF = (f: CalFilter) => { setFilter(f); save(FILTER_KEY, JSON.stringify(f)); };
  const setV = (v: "month" | "list") => { setView(v); save(VIEW_KEY, v); };
  const move = (n: number) => {
    const next = shiftMonth(ym, n);
    setYm(next);
    setSel(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  const goToday = () => { setYm(today.slice(0, 7)); setSel(today); };
  const pick = (d: string) => { setSel(d); if (d.slice(0, 7) !== ym) setYm(d.slice(0, 7)); };
  const openNew = (d: string) => { setEditing(null); setFormDate(d); setFormOpen(true); };
  const openItem = (it: CalItem) => {
    if (it.source === "event") setDetail(events.data?.find((e) => e.id === it.id) ?? null);
    else if (it.source === "leave" && myName && it.people.includes(myName)) navigate("/leave");
    else if (it.source === "visit") navigate("/onsite-repairs");
  };

  const [y, m] = ym.split("-").map(Number);
  const weeks = monthGrid(ym);
  const kindKeys = FILTER_KEYS.filter((k) => k.value !== "방문" || canVisits);
  const hiddenCount = filter.hidden.filter((h) => kindKeys.some((k) => k.value === h)).length;
  const toggleKind = (k: CalFilterKey) => setF({ ...filter, hidden: filter.hidden.includes(k) ? filter.hidden.filter((x) => x !== k) : [...filter.hidden, k] });

  // 목록 보기: 보고 있는 달, 이번 달이면 오늘부터 (지난 날은 버튼으로)
  const monthStart = `${ym}-01`;
  const monthEnd = `${shiftMonth(ym, 1)}-01`;
  const isThisMonth = ym === today.slice(0, 7);
  const listFrom = isThisMonth && !showPast ? today : monthStart;
  const listDays = Math.round((Date.parse(monthEnd) - Date.parse(listFrom)) / 86_400_000);
  const agenda = agendaDays(map, listFrom, listDays, filter, myName);

  const coming = monthEvents(map, ym, isThisMonth ? today : monthStart, filter, myName);

  const selItems = visibleDay(map.get(sel), filter, myName);

  return (
    <div className="space-y-4">
      <PageHeader title="회사 달력" sub="공휴일·휴가·교육·출장·출근·방문수리를 한눈에"
        actions={<Button className="h-11 rounded-xl gap-1.5" onClick={() => openNew(sel)}><Plus className="h-4 w-4" /> 일정 올리기</Button>} />

      {/* 달 바꾸기 + 보기 (390px 한 줄) */}
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" className="h-10 w-9 sm:w-10 shrink-0" onClick={() => move(-1)} aria-label="이전 달"><ChevronLeft className="h-5 w-5" /></Button>
        <h2 className="text-lg sm:text-2xl font-extrabold tabular-nums whitespace-nowrap">{y}년 {m}월</h2>
        <Button variant="ghost" size="icon" className="h-10 w-9 sm:w-10 shrink-0" onClick={() => move(1)} aria-label="다음 달"><ChevronRight className="h-5 w-5" /></Button>
        {(!isThisMonth || sel !== today) && <Button variant="outline" className="h-9 px-2.5 sm:px-3 rounded-full shrink-0" onClick={goToday}>오늘</Button>}
        {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
        <div className="ml-auto flex h-10 shrink-0 items-center rounded-xl bg-foreground/[0.06] p-1" role="group" aria-label="보기">
          {([["month", "달력"], ["list", "목록"]] as const).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setV(v)}
              className={cn("h-8 px-2.5 sm:px-3 rounded-lg text-sm", view === v ? "bg-card shadow-sm font-semibold" : "text-muted-foreground")}>{l}</button>
          ))}
        </div>
      </div>

      {/* 걸러 보기 */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button type="button" aria-pressed={filter.mine} onClick={() => setF({ ...filter, mine: !filter.mine })}
          className={cn("h-10 px-3 sm:px-3.5 rounded-full border text-sm font-medium inline-flex items-center gap-1.5", filter.mine ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>
          <UserRound className="h-4 w-4" /> 내 일정만
        </button>
        <div className="flex h-10 items-center rounded-xl bg-foreground/[0.06] p-1" role="group" aria-label="지점">
          {(["all", "장흥", "강진"] as const).map((b) => (
            <button key={b} type="button" aria-pressed={filter.branch === b} onClick={() => setF({ ...filter, branch: b })}
              className={cn("h-8 px-2.5 sm:px-3 rounded-lg text-sm", filter.branch === b ? "bg-card shadow-sm font-semibold" : "text-muted-foreground")}>{b === "all" ? "전체" : b}</button>
          ))}
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={cn("h-10 px-3 sm:px-3.5 rounded-full border text-sm font-medium inline-flex items-center gap-1.5", hiddenCount ? "border-primary text-foreground" : "border-border text-muted-foreground")}>
              <Filter className="h-4 w-4" /> 종류{hiddenCount ? ` · ${hiddenCount}개 숨김` : ""}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-2">
            {kindKeys.map((k) => {
              const tone = TONE_STYLE[filterTone(k.value)];
              return (
                <label key={k.value} className="flex items-center gap-2.5 h-11 px-2 rounded-lg hover:bg-muted cursor-pointer text-sm">
                  <Checkbox checked={!filter.hidden.includes(k.value)} onCheckedChange={() => toggleKind(k.value)} />
                  <i className={cn("h-2.5 w-2.5 rounded-full", tone.dot)} />{k.label}
                </label>
              );
            })}
            {hiddenCount > 0 && <Button variant="ghost" size="sm" className="w-full mt-1" onClick={() => setF({ ...filter, hidden: [] })}>모두 보기</Button>}
          </PopoverContent>
        </Popover>
      </div>

      {!knowsHolidayYear(y) && <p className="text-xs text-muted-foreground">{y}년 공휴일은 아직 안 넣었어요. 쉬는 날은 「회사 쉬는 날」로 올려 주세요.</p>}

      {view === "month" ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <section className="rounded-3xl border border-border/70 bg-card card-shadow p-2 sm:p-3 min-w-0">
            <div className="grid grid-cols-7 gap-1 pb-1 text-center text-xs font-semibold">
              {DOW.map((d, i) => <span key={d} className={cn(i === 0 ? "text-rose-600" : i === 6 ? "text-sky-600" : "text-muted-foreground")}>{d}</span>)}
            </div>
            <div className="overflow-hidden rounded-2xl border border-border/70 divide-y divide-border/70">
              {weeks.map((week) => {
                const days = week.map((d) => visibleDay(map.get(d), filter, myName));
                const { bars, lanes, more } = weekBars(days, laneMax);
                return (
                  // --l = 막대 한 줄 높이. 겹치는 일정이 많은 주만 키가 커진다
                  <div key={week[0]} className="relative [--l:20px] sm:[--l:26px]" style={{ height: `max(var(--week), calc(34px + ${lanes} * var(--l) + ${more.some(Boolean) ? 20 : 4}px))`, ["--week" as string]: "clamp(76px, 12vw, 108px)" }}>
                    <div className="grid h-full grid-cols-7 divide-x divide-border/70">
                      {week.map((d, i) => {
                        const holiday = days[i].find((x) => x.source === "holiday")?.title;
                        const w = dowOf(d);
                        const red = w === 0 || !!holiday || days[i].some((x) => x.filter === "휴무");
                        return (
                          <button key={d} type="button" onClick={() => pick(d)} aria-pressed={d === sel}
                            aria-label={`${dayLabel(d)}${holiday ? ` ${holiday}` : ""} 일정 ${days[i].filter((x) => x.source !== "holiday").length}개`}
                            className={cn("flex min-w-0 flex-col justify-between overflow-hidden p-1 text-left transition-colors hover:bg-primary/5",
                              d === sel ? "bg-primary/10 ring-2 ring-inset ring-primary" : isOffDay(d, days[i]) && "bg-muted/40")}>
                            <span className={cn("flex min-w-0 items-center gap-1", d.slice(0, 7) !== ym && "opacity-45")}>
                              <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums",
                                d === today ? "bg-primary text-primary-foreground" : red ? "text-rose-600" : w === 6 ? "text-sky-600" : "")}>{Number(d.slice(8))}</span>
                              {holiday && <span className="min-w-0 truncate text-[10px] sm:text-xs font-medium text-rose-600 dark:text-rose-400">{holiday}</span>}
                            </span>
                            {more[i] > 0 && <span className="text-[11px] leading-4 text-muted-foreground">+{more[i]}개</span>}
                          </button>
                        );
                      })}
                    </div>
                    {bars.map((b) => (
                      // 휴대폰에서는 막대가 작아 날짜를 누른 것으로 보고, 넓은 화면에서는 바로 자세히 연다
                      <button key={b.key} type="button" tabIndex={-1} onClick={() => (b.item.source === "event" ? openItem(b.item) : pick(week[b.from]))} title={b.visits ? `방문수리 ${b.visits}건` : barText(b.item)}
                        className={cn("pointer-events-none lg:pointer-events-auto absolute flex items-center gap-1 overflow-hidden bg-card text-left", b.before ? "rounded-l-none" : "rounded-l-md", b.after ? "rounded-r-none" : "rounded-r-md")}
                        style={{ top: `calc(32px + ${b.lane} * var(--l))`, height: "calc(var(--l) - 3px)", left: `calc(${(b.from / 7) * 100}% + ${b.before ? 0 : 3}px)`, width: `calc(${((b.to - b.from + 1) / 7) * 100}% - ${(b.before ? 0 : 3) + (b.after ? 0 : 3)}px)` }}>
                        <span className={cn("flex h-full w-full min-w-0 items-center gap-1 px-1 sm:px-1.5 text-[11px] sm:text-[13px] font-semibold", TONE_STYLE[b.visits ? "visit" : b.item.tone].chip, !b.before && `border-l-[3px] ${TONE_STYLE[b.visits ? "visit" : b.item.tone].bar}`, !b.visits && b.item.dim && "opacity-60")}>
                          {b.visits ? <><Truck className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate"><span className="hidden sm:inline">방문수리 </span>{b.visits}건</span></>
                            : <span className="truncate">{b.item.time && b.from !== b.to ? `${b.item.time} ` : ""}{barText(b.item)}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
            <Legend canVisits={canVisits} />
          </section>

          <section className="rounded-3xl border border-border/70 bg-card card-shadow p-4 space-y-3 lg:sticky lg:top-20">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold">{dayLabel(sel)}</h2>
              {relLabel(sel, today) && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{relLabel(sel, today)}</span>}
              <Button variant="outline" className="ml-auto h-10 rounded-xl gap-1" onClick={() => openNew(sel)}><Plus className="h-4 w-4" /> 일정</Button>
            </div>
            <DayList items={selItems} myName={myName} onOpen={openItem} offDay={isOffDay(sel, map.get(sel))} />
            {canVisits && (undated.data ?? 0) > 0 && (
              <Link to="/onsite-repairs" className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
                <Truck className="h-4 w-4" /> 날짜 안 잡은 방문수리 {undated.data}건은 달력에 안 나와요 · 방문수리에서 보기 ›
              </Link>
            )}
            {coming.length > 0 && (
              <div className="space-y-2 border-t border-border/70 pt-3">
                <h3 className="font-bold">{isThisMonth ? "이 달에 남은 일정" : `${m}월 일정`} <span className="text-muted-foreground">{coming.length}</span></h3>
                <ul className="space-y-1">
                  {coming.map((it) => (
                    <li key={it.key}>
                      <button type="button" onClick={() => (it.source === "event" ? openItem(it) : pick(it.date))} className="flex w-full items-start gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-muted/60">
                        <i className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", TONE_STYLE[it.tone].dot)} />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-[15px] font-semibold leading-snug">{barText(it)}</span>
                          <span className="block text-sm text-muted-foreground tabular-nums">{whenOf(it)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className="space-y-3">
          {isThisMonth && !showPast && today > monthStart && (
            <Button variant="ghost" className="h-10 text-muted-foreground" onClick={() => setShowPast(true)}>지난 날도 보기</Button>
          )}
          {agenda.length === 0 ? (
            <div className="rounded-3xl border border-dashed p-8 text-center space-y-3">
              <CalendarDays className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="text-muted-foreground">{isThisMonth && !showPast ? "남은 날에 일정이 없어요" : "이 달엔 일정이 없어요"}</p>
              <Button variant="outline" className="rounded-full" onClick={() => openNew(isThisMonth ? today : monthStart)}><Plus className="h-4 w-4 mr-1" /> 일정 올리기</Button>
            </div>
          ) : agenda.map(({ date, items }) => (
            <div key={date} className="rounded-3xl border border-border/70 bg-card card-shadow p-4 space-y-2.5">
              <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => { pick(date); setV("month"); }}>
                <span className={cn("text-base font-bold", dowOf(date) === 0 || items.some((i) => i.source === "holiday") ? "text-rose-600" : dowOf(date) === 6 ? "text-sky-600" : "")}>{dayLabel(date)}</span>
                {relLabel(date, today) && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{relLabel(date, today)}</span>}
                <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" />
              </button>
              <DayList items={items} myName={myName} onOpen={openItem} compactVisits />
            </div>
          ))}
        </section>
      )}

      <EventFormDialog open={formOpen} onOpenChange={(v) => { setFormOpen(v); if (!v) setEditing(null); }} date={formDate} event={editing} myName={myName} />
      <EventDetailDialog event={detail} onOpenChange={(v) => !v && setDetail(null)} uid={userId ?? null} isAdmin={isAdmin}
        onEdit={(ev) => { setDetail(null); setEditing(ev); setFormOpen(true); }} />
    </div>
  );
}

/** 「1월 14일 (목) ~ 1월 31일 (일) · 18일 동안」 */
function whenOf(it: CalItem) {
  if (!it.span) return `${dayLabel(it.date)}${it.timeText ? ` ${it.timeText}` : ""}`;
  const start = addDays(it.date, -it.span.index);
  return `${dayLabel(start)} ~ ${dayLabel(addDays(start, it.span.total - 1))} · ${it.span.total}일 동안`;
}

function Legend({ canVisits }: { canVisits: boolean }) {
  const rows: [keyof typeof TONE_STYLE, string][] = [
    ["holiday", "공휴일·쉬는 날"], ["leave", "휴가"], ["edu", "교육"], ["company", "회사"], ["trip", "출장·외근"], ["duty", "출근·당번"], ["personal", "개인"],
    ...(canVisits ? [["visit", "방문수리"] as [keyof typeof TONE_STYLE, string]] : []),
  ];
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 pt-2.5 text-xs text-muted-foreground">
      {rows.map(([t, l]) => <span key={t} className="flex items-center gap-1"><i className={cn("h-2 w-2 rounded-full", TONE_STYLE[t].dot)} />{l}</span>)}
      <span>흐린 휴가 = 승인 대기</span>
    </div>
  );
}

/** 하루 일정 목록: 큰 글씨 한 줄씩. 방문수리는 목록 보기에서 한 줄로 묶는다 */
function DayList({ items, myName, onOpen, offDay, compactVisits }: {
  items: CalItem[]; myName: string | null; onOpen: (it: CalItem) => void; offDay?: boolean; compactVisits?: boolean;
}) {
  const visits = items.filter((i) => i.source === "visit");
  const rest = items.filter((i) => i.source !== "visit");
  if (!items.length) return <p className="py-4 text-center text-sm text-muted-foreground">{offDay ? "쉬는 날이에요. 올린 일정은 없어요." : "이날은 일정이 없어요"}</p>;
  const row = (it: CalItem) => {
    const clickable = it.source === "event" || it.source === "visit" || (it.source === "leave" && !!myName && it.people.includes(myName));
    const body = (
      <>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] sm:text-base font-semibold leading-snug break-words">
            {it.timeText && <span className="mr-1.5 tabular-nums text-primary">{it.timeText}</span>}{it.title}
          </p>
          {it.sub && <p className="mt-0.5 text-sm text-muted-foreground break-words">{it.sub}</p>}
        </div>
        <span className={cn("shrink-0 self-start rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE_STYLE[it.tone].chip)}>{it.badge}</span>
      </>
    );
    const cls = cn("flex w-full gap-3 rounded-2xl border border-l-4 px-3 py-2.5 text-left", TONE_STYLE[it.tone].bar, it.dim && "opacity-60", clickable && "hover:bg-muted/60");
    return clickable
      ? <li key={it.key}><button type="button" className={cls} onClick={() => onOpen(it)}>{body}</button></li>
      : <li key={it.key}><div className={cls}>{body}</div></li>;
  };
  return (
    <ul className="space-y-2">
      {rest.map(row)}
      {visits.length > 0 && (compactVisits ? (
        <li>
          <button type="button" onClick={() => onOpen(visits[0])} className={cn("flex w-full gap-3 rounded-2xl border border-l-4 px-3 py-2.5 text-left hover:bg-muted/60", TONE_STYLE.visit.bar)}>
            <p className="flex-1 text-[15px] font-semibold">{visitSummary(visits)}</p>
            <span className={cn("shrink-0 self-start rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE_STYLE.visit.chip)}>방문수리</span>
          </button>
        </li>
      ) : (
        <>
          <li className="pt-1 text-xs font-semibold text-muted-foreground">{visitSummary(visits)}</li>
          {visits.map(row)}
        </>
      ))}
    </ul>
  );
}
