import { holidayName, holidaysIn } from "@/lib/krHolidays";
import { splitNames } from "@/hooks/useTechnicians";

/**
 * 회사 달력: 법정 공휴일 + 휴가(leave_calendar) + 방문수리(onsite_visits) + 회사 일정(company_events)을
 * 하루씩 모은다. 화면(src/pages/CompanyCalendar.tsx)과 홈 「오늘 회사 일정」이 같이 쓴다.
 */

export type EventKind = "교육" | "회사" | "출장" | "근무" | "개인" | "휴무";

export const EVENT_KINDS: { value: EventKind; label: string; hint: string }[] = [
  { value: "교육", label: "교육", hint: "얀마 본사·와이케이 건기 교육 등" },
  { value: "회사", label: "회사 일정", hint: "회의·행사·회식·점검" },
  { value: "출장", label: "출장·외근", hint: "어디 가야 하는지" },
  { value: "근무", label: "출근·당번", hint: "주말·공휴일에 나오는 사람" },
  { value: "개인", label: "개인 일정", hint: "병원·개인 용무 (같이 봐요)" },
  { value: "휴무", label: "회사 쉬는 날", hint: "임시공휴일·여름휴가 등 회사 전체 휴무" },
];
export const kindLabel = (k: EventKind) => EVENT_KINDS.find((x) => x.value === k)?.label ?? k;

export type CompanyEvent = {
  id: string;
  kind: EventKind;
  title: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  place: string | null;
  people: string | null;
  branch: string | null;
  memo: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};
export const EVENT_FIELDS = "id, kind, title, start_date, end_date, start_time, end_time, place, people, branch, memo, created_by, created_by_name, created_at, updated_at";

export type LeaveLite = { id: string; name: string; kind: string; start_date: string; end_date: string; status: string };
export type VisitLite = {
  id: string; status: string | null; scheduled_on: string | null; completed_on: string | null; technician: string | null;
  customer_name: string | null; address: string | null; machine: string | null; model: string | null; category: string | null; branch: string | null;
};
export const VISIT_FIELDS = "id, status, scheduled_on, completed_on, technician, customer_name, address, machine, model, category, branch";

/** 걸러 보기 단추 (공휴일은 늘 보인다) */
export type CalFilterKey = "휴가" | "방문" | EventKind;
export const FILTER_KEYS: { value: CalFilterKey; label: string }[] = [
  { value: "휴가", label: "휴가" },
  { value: "교육", label: "교육" },
  { value: "회사", label: "회사" },
  { value: "출장", label: "출장·외근" },
  { value: "근무", label: "출근·당번" },
  { value: "개인", label: "개인" },
  { value: "방문", label: "방문수리" },
];

export type CalSource = "holiday" | "event" | "leave" | "visit";
export type CalItem = {
  key: string;
  source: CalSource;
  filter: CalFilterKey | "공휴일";
  tone: Tone;
  date: string;
  title: string;
  /** 달력 칸에 쓰는 짧은 이름 */
  short: string;
  /** 시각이 있는 일정의 그날 시작 시각 (정렬용) */
  time: string | null;
  /** 목록 줄 앞에 붙는 그날 시각: 「09:00~17:00」「09:00부터」「~17:00까지」 */
  timeText: string | null;
  /** 두 번째 줄: 기간 · 장소 · 사람 */
  sub: string | null;
  /** 오른쪽 작은 표: 공휴일 / 휴가 / 교육 / 출장 / 방문수리 … */
  badge: string;
  people: string[];
  branch: string | null;
  /** 여러 날 일정이면 그중 며칠째 */
  span: { index: number; total: number } | null;
  /** 승인 대기 휴가·끝난 방문 */
  dim: boolean;
  id: string | null;
};

export type Tone = "holiday" | "off" | "leave" | "edu" | "company" | "trip" | "duty" | "personal" | "visit";
export const TONE_STYLE: Record<Tone, { chip: string; dot: string; bar: string }> = {
  holiday: { chip: "bg-rose-500/15 text-rose-700 dark:text-rose-300", dot: "bg-rose-500", bar: "border-l-rose-500" },
  off: { chip: "bg-rose-500/15 text-rose-700 dark:text-rose-300", dot: "bg-rose-500", bar: "border-l-rose-500" },
  leave: { chip: "bg-violet-500/15 text-violet-700 dark:text-violet-300", dot: "bg-violet-500", bar: "border-l-violet-500" },
  edu: { chip: "bg-sky-500/15 text-sky-700 dark:text-sky-300", dot: "bg-sky-500", bar: "border-l-sky-500" },
  company: { chip: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500", bar: "border-l-emerald-500" },
  trip: { chip: "bg-orange-500/15 text-orange-700 dark:text-orange-300", dot: "bg-orange-500", bar: "border-l-orange-500" },
  duty: { chip: "bg-teal-500/15 text-teal-700 dark:text-teal-300", dot: "bg-teal-500", bar: "border-l-teal-500" },
  personal: { chip: "bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300", dot: "bg-fuchsia-500", bar: "border-l-fuchsia-500" },
  visit: { chip: "bg-amber-500/15 text-amber-800 dark:text-amber-300", dot: "bg-amber-500", bar: "border-l-amber-500" },
};
const KIND_BADGE: Record<EventKind, string> = { 교육: "교육", 회사: "회사", 출장: "출장", 근무: "출근", 개인: "개인", 휴무: "쉬는 날" };
const KIND_TONE: Record<EventKind, Tone> = { 교육: "edu", 회사: "company", 출장: "trip", 근무: "duty", 개인: "personal", 휴무: "off" };
export const kindTone = (k: EventKind): Tone => KIND_TONE[k] ?? "company";
export const filterTone = (k: CalFilterKey): Tone => (k === "휴가" ? "leave" : k === "방문" ? "visit" : kindTone(k));

// ── 날짜 ──
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
export const dayDiff = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
export const dowOf = (iso: string) => parse(iso).getUTCDay();
export const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** 일요일부터 시작하는 달력 칸 (앞뒤 달 날짜 포함, 4~6주) */
export function monthGrid(ym: string): string[][] {
  const first = `${ym}-01`;
  const start = addDays(first, -dowOf(first));
  const last = addDays(`${shiftMonth(ym, 1)}-01`, -1);
  const end = addDays(last, 6 - dowOf(last));
  const weeks: string[][] = [];
  for (let d = start; d <= end; d = addDays(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  return weeks;
}
export function gridRange(ym: string): { from: string; to: string } {
  const w = monthGrid(ym);
  return { from: w[0][0], to: w[w.length - 1][6] };
}

/** 「12월 21일 (월)」 */
export function dayLabel(iso: string): string {
  return `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 (${DOW[dowOf(iso)]})`;
}
export function relLabel(iso: string, today: string): string | null {
  const d = dayDiff(today, iso);
  return d === 0 ? "오늘" : d === 1 ? "내일" : d === -1 ? "어제" : d === 2 ? "모레" : null;
}
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
export const hm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** 「전남 장흥군 관산읍 …」 → 「장흥군 관산읍」 */
export function shortArea(address: string | null | undefined): string | null {
  const t = (address ?? "").split(/\s+/).filter(Boolean);
  if (!t.length) return null;
  const county = t.find((w) => /(군|시)$/.test(w) && !/(도|광역시|특별시|특별자치도)$/.test(w));
  const town = t.find((w) => /(읍|면|동)$/.test(w));
  const s = [county, town].filter(Boolean).join(" ");
  return s || t.slice(0, 2).join(" ");
}

// ── 일정 한 줄 ──
/** 그날 보이는 시각: 「09:00~17:00」「09:00부터」「~17:00까지」, 종일이면 null */
export function timeOn(ev: Pick<CompanyEvent, "start_date" | "end_date" | "start_time" | "end_time">, date: string): string | null {
  const s = hm(ev.start_time), e = hm(ev.end_time);
  if (!s) return null;
  const first = date === ev.start_date, last = date === ev.end_date;
  if (first && last) return e ? `${s}~${e}` : s;
  if (first) return `${s}부터`;
  if (last && e) return `~${e}까지`;
  return null;
}

/** 「1월 5일 (화) 09:00 ~ 1월 6일 (수) 17:00」 */
export function periodText(ev: Pick<CompanyEvent, "start_date" | "end_date" | "start_time" | "end_time">): string {
  const s = hm(ev.start_time), e = hm(ev.end_time);
  const a = `${dayLabel(ev.start_date)}${s ? ` ${s}` : ""}`;
  if (ev.start_date === ev.end_date) return e ? `${a} ~ ${e}` : s ? a : `${a} 종일`;
  return `${a} ~ ${dayLabel(ev.end_date)}${e ? ` ${e}` : ""}${!s && !e ? ` (${dayDiff(ev.start_date, ev.end_date) + 1}일)` : ""}`;
}

const peopleText = (names: string[], kind?: EventKind) =>
  names.length ? (names.length > 3 ? `${names.slice(0, 3).join(", ")} 외 ${names.length - 3}명` : names.join(", "))
    : kind && (kind === "회사" || kind === "교육" || kind === "휴무") ? "전 직원" : null;

type BuildInput = {
  from: string;
  to: string;
  events?: CompanyEvent[];
  leaves?: LeaveLite[];
  visits?: VisitLite[];
  /** 직원 이름 → 지점 (휴가에 지점을 붙여 지점 보기에 쓴다) */
  branchOf?: (name: string) => string | null;
};

const RANK: Record<CalSource, number> = { holiday: 0, leave: 2, event: 3, visit: 5 };
const KIND_ORDER: (CalFilterKey | "공휴일")[] = ["교육", "회사", "출장", "근무", "개인"];
function rankOf(it: CalItem) {
  // 종일 일정은 회사 전체 일(교육·회사)부터, 시각 있는 일정은 시각 순으로
  if (it.source === "event") return it.filter === "휴무" ? 1 : it.time ? 4 : 3 + KIND_ORDER.indexOf(it.filter) / 10;
  return RANK[it.source];
}
export function sortDay(items: CalItem[]): CalItem[] {
  return items.slice().sort((a, b) => rankOf(a) - rankOf(b) || (a.time ?? "").localeCompare(b.time ?? "") || a.title.localeCompare(b.title, "ko"));
}

/** 방문수리가 달력에 놓이는 날: 잡은 날, 없으면 끝난 날 */
export const visitDate = (v: VisitLite) => v.scheduled_on ?? (v.status === "완료" ? v.completed_on : null);

/** 기간 안 하루별 일정 (날짜 → 정렬된 목록) */
export function buildCalendar({ from, to, events = [], leaves = [], visits = [], branchOf }: BuildInput): Map<string, CalItem[]> {
  const map = new Map<string, CalItem[]>();
  const push = (it: CalItem) => { if (it.date < from || it.date > to) return; map.set(it.date, [...(map.get(it.date) ?? []), it]); };

  for (const h of holidaysIn(from, to)) {
    push({ key: `h:${h.date}`, source: "holiday", filter: "공휴일", tone: "holiday", date: h.date, title: h.name, short: h.name, time: null, timeText: null, sub: "법정 공휴일", badge: "공휴일", people: [], branch: null, span: null, dim: false, id: null });
  }

  for (const ev of events) {
    const total = dayDiff(ev.start_date, ev.end_date) + 1;
    const names = splitNames(ev.people);
    const s = ev.start_date < from ? from : ev.start_date;
    const e = ev.end_date > to ? to : ev.end_date;
    for (let d = s; d <= e; d = addDays(d, 1)) {
      const t = timeOn(ev, d);
      push({
        key: `e:${ev.id}:${d}`, source: "event", filter: ev.kind, tone: kindTone(ev.kind), date: d,
        title: ev.title, short: ev.title,
        time: d === ev.start_date ? hm(ev.start_time) : null, timeText: t, badge: KIND_BADGE[ev.kind] ?? kindLabel(ev.kind),
        sub: [total > 1 ? `${md(ev.start_date)}~${md(ev.end_date)} ${dayDiff(ev.start_date, d) + 1}일째` : null, ev.place, peopleText(names, ev.kind)].filter(Boolean).join(" · ") || null,
        people: names, branch: ev.branch, span: total > 1 ? { index: dayDiff(ev.start_date, d), total } : null, dim: false, id: ev.id,
      });
    }
  }

  for (const l of leaves) {
    const total = dayDiff(l.start_date, l.end_date) + 1;
    const s = l.start_date < from ? from : l.start_date;
    const e = l.end_date > to ? to : l.end_date;
    const half = l.kind.includes("반차");
    for (let d = s; d <= e; d = addDays(d, 1)) {
      if (holidayName(d) || dowOf(d) === 0 || dowOf(d) === 6) {
        // 여러 날 휴가 사이의 주말·공휴일은 휴가 일수에 안 들어가므로 칸에도 안 넣는다
        if (total > 1) continue;
      }
      push({
        key: `l:${l.id}:${d}`, source: "leave", filter: "휴가", tone: "leave", date: d,
        title: `${l.name} ${l.kind}`, short: `${l.name}${half ? "½" : ""}`, time: null, timeText: null, badge: "휴가",
        sub: [total > 1 ? `${md(l.start_date)}~${md(l.end_date)}` : null, l.status === "신청" ? "승인 대기" : null].filter(Boolean).join(" · ") || null,
        people: [l.name], branch: branchOf?.(l.name) ?? null, span: total > 1 ? { index: dayDiff(l.start_date, d), total } : null,
        dim: l.status === "신청", id: l.id,
      });
    }
  }

  for (const v of visits) {
    const d = visitDate(v);
    if (!d) continue;
    const names = splitNames(v.technician);
    const what = v.model || v.machine;
    push({
      key: `v:${v.id}`, source: "visit", filter: "방문", tone: "visit", date: d,
      title: `${v.customer_name || "손님"}${what ? ` · ${what}` : ""}`, short: v.customer_name || "방문",
      time: null, timeText: null, badge: "방문수리", sub: [names.length ? names.join(", ") : "기사 미정", shortArea(v.address), v.status === "완료" ? "완료" : v.category].filter(Boolean).join(" · ") || null,
      people: names, branch: v.branch, span: null, dim: v.status === "완료", id: v.id,
    });
  }

  for (const [d, list] of map) map.set(d, sortDay(list));
  return map;
}

// ── 걸러 보기 ──
export type CalFilter = { hidden: CalFilterKey[]; mine: boolean; branch: "all" | "장흥" | "강진" };
export const DEFAULT_FILTER: CalFilter = { hidden: [], mine: false, branch: "all" };
const COMPANY_WIDE: (CalFilterKey | "공휴일")[] = ["회사", "교육", "휴무"];

export function visibleItem(it: CalItem, f: CalFilter, myName: string | null | undefined): boolean {
  if (it.source === "holiday" || it.filter === "휴무") return true;
  if (f.hidden.includes(it.filter as CalFilterKey)) return false;
  if (f.branch !== "all" && it.branch && it.branch !== f.branch) return false;
  if (f.mine) {
    if (!it.people.length) return it.source === "event" && COMPANY_WIDE.includes(it.filter);
    return !!myName && it.people.includes(myName.trim());
  }
  return true;
}
export const visibleDay = (items: CalItem[] | undefined, f: CalFilter, myName: string | null | undefined) =>
  (items ?? []).filter((it) => visibleItem(it, f, myName));

/** 달력 막대 글: 「선진지 견학 · 직원A」. 전 직원 일정은 제목만 */
export function barText(it: CalItem): string {
  if (it.source !== "event") return it.source === "leave" ? it.title : it.short;
  const who = it.people.length > 2 ? `${it.people[0]} 외 ${it.people.length - 1}명` : it.people.join(", ");
  return who ? `${it.title} · ${who}` : it.title;
}

export type WeekBar = {
  key: string;
  item: CalItem;
  /** 그 주의 몇 번째 칸부터 몇 번째 칸까지 (0~6) */
  from: number;
  to: number;
  lane: number;
  /** 지난주에서 이어지거나 다음 주로 이어진다 */
  before: boolean;
  after: boolean;
  /** 방문수리 묶음이면 몇 건인지 */
  visits: number;
};
/**
 * 한 주의 일정을 막대로: 여러 날 일정은 끊지 않고 한 줄로 잇고, 겹치면 아래 줄로 내린다.
 * 공휴일은 날짜 옆에 적으니 뺀다. max 줄을 넘는 것은 날마다 몇 개인지만 more 로 준다.
 */
export function weekBars(days: CalItem[][], max: number): { bars: WeekBar[]; lanes: number; more: number[] } {
  const found: Omit<WeekBar, "lane">[] = [];
  days.forEach((items, i) => {
    for (const it of items) {
      if (it.source === "holiday" || it.source === "visit") continue;
      const id = `${it.source}:${it.id}`;
      const on = found.find((b) => b.key.startsWith(`${id}:`) && b.to === i - 1);
      if (on) { on.to = i; on.after = !!it.span && it.span.index < it.span.total - 1; continue; }
      found.push({ key: `${id}:${i}`, item: it, from: i, to: i, before: !!it.span && it.span.index > 0, after: !!it.span && it.span.index < it.span.total - 1, visits: 0 });
    }
  });
  const len = (b: { from: number; to: number }) => b.to - b.from;
  found.sort((a, b) => a.from - b.from || len(b) - len(a) || rankOf(a.item) - rankOf(b.item) || (a.item.time ?? "").localeCompare(b.item.time ?? ""));
  days.forEach((items, i) => {
    const v = items.filter((x) => x.source === "visit");
    if (v.length) found.push({ key: `visit:${i}`, item: v[0], from: i, to: i, before: false, after: false, visits: v.length });
  });
  const used: number[][] = days.map(() => []);
  const bars = found.map((b) => {
    let lane = 0;
    while (used.slice(b.from, b.to + 1).some((u) => u.includes(lane))) lane++;
    for (let i = b.from; i <= b.to; i++) used[i].push(lane);
    return { ...b, lane };
  });
  return { bars: bars.filter((b) => b.lane < max), lanes: Math.min(max, Math.max(0, ...used.flat().map((l) => l + 1))), more: used.map((u) => u.filter((l) => l >= max).length) };
}

/** 이 달 일정을 하나에 한 줄씩 (공휴일·방문수리 빼고, 시작하는 날 순서). since 보다 먼저 끝난 것은 뺀다 */
export function monthEvents(map: Map<string, CalItem[]>, ym: string, since: string, f: CalFilter, myName: string | null | undefined): CalItem[] {
  const out = new Map<string, CalItem>();
  for (const d of [...map.keys()].filter((x) => x.slice(0, 7) === ym && x >= since).sort())
    for (const it of visibleDay(map.get(d), f, myName)) if ((it.source === "event" || it.source === "leave") && !out.has(`${it.source}:${it.id}`)) out.set(`${it.source}:${it.id}`, it);
  const start = (it: CalItem) => (it.span ? addDays(it.date, -it.span.index) : it.date);
  return [...out.values()].sort((a, b) => start(a).localeCompare(start(b)));
}

/** 목록 보기: from 부터 days 일 동안, 보이는 일정이 있는 날만 */
export function agendaDays(map: Map<string, CalItem[]>, from: string, days: number, f: CalFilter, myName: string | null | undefined) {
  const out: { date: string; items: CalItem[] }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const items = visibleDay(map.get(d), f, myName);
    if (items.length) out.push({ date: d, items });
  }
  return out;
}

/** 방문수리 묶음: 「방문수리 3건 · 직원A 2, 직원B 1」 */
export function visitSummary(items: CalItem[]): string | null {
  const v = items.filter((i) => i.source === "visit");
  if (!v.length) return null;
  const by = new Map<string, number>();
  for (const it of v) for (const n of it.people.length ? it.people : ["기사 미정"]) by.set(n, (by.get(n) ?? 0) + 1);
  return `방문수리 ${v.length}건 · ${[...by.entries()].map(([n, c]) => `${n} ${c}`).join(", ")}`;
}

/** 그날 쉬는 날인지 (주말·공휴일·회사 쉬는 날) */
export function isOffDay(date: string, items: CalItem[] | undefined): boolean {
  const w = dowOf(date);
  return w === 0 || w === 6 || !!holidayName(date) || (items ?? []).some((i) => i.filter === "휴무");
}

// ── 일정 입력 ──
export type EventForm = {
  kind: EventKind; title: string; start_date: string; end_date: string; allDay: boolean;
  start_time: string; end_time: string; place: string; people: string; branch: "" | "장흥" | "강진"; memo: string;
};
/** 개인·출장·출근 일정은 처음에 내 이름을 넣어 둔다 */
export const selfKinds: EventKind[] = ["개인", "출장", "근무"];
export function emptyEventForm(date: string, myName?: string | null, kind: EventKind = "교육"): EventForm {
  return { kind, title: "", start_date: date, end_date: date, allDay: true, start_time: "09:00", end_time: "", place: "", people: selfKinds.includes(kind) && myName ? myName : "", branch: "", memo: "" };
}
export function formFromEvent(ev: CompanyEvent): EventForm {
  return {
    kind: ev.kind, title: ev.title, start_date: ev.start_date, end_date: ev.end_date, allDay: !ev.start_time,
    start_time: hm(ev.start_time) ?? "09:00", end_time: hm(ev.end_time) ?? "", place: ev.place ?? "", people: ev.people ?? "",
    branch: ev.branch === "장흥" || ev.branch === "강진" ? ev.branch : "", memo: ev.memo ?? "",
  };
}
export function eventProblems(f: EventForm): string[] {
  const p: string[] = [];
  if (!f.title.trim()) p.push("무슨 일정인지 적어 주세요");
  if (f.title.trim().length > 80) p.push("일정 이름은 80자까지예요");
  if (!f.start_date) p.push("시작 날짜를 골라 주세요");
  if (f.end_date && f.start_date && f.end_date < f.start_date) p.push("끝나는 날이 시작 날보다 빨라요");
  if (f.start_date && f.end_date && dayDiff(f.start_date, f.end_date) > 92) p.push("한 일정은 석 달(92일)까지만 이어져요");
  if (!f.allDay) {
    if (!f.start_time) p.push("시작 시각을 적어 주세요");
    else if (f.end_time && (f.end_date || f.start_date) === f.start_date && f.end_time <= f.start_time) p.push("끝나는 시각이 시작 시각보다 늦어야 해요");
  }
  if (f.kind === "개인" && !splitNames(f.people).length) p.push("누구 일정인지 골라 주세요");
  return p;
}
export function eventPayload(f: EventForm) {
  const names = [...new Set(splitNames(f.people))];
  return {
    kind: f.kind,
    title: f.title.trim(),
    start_date: f.start_date,
    end_date: f.end_date || f.start_date,
    start_time: f.allDay ? null : f.start_time || null,
    end_time: f.allDay || !f.start_time ? null : f.end_time || null,
    place: f.place.trim() || null,
    people: names.length ? names.join(", ") : null,
    branch: f.branch || null,
    memo: f.memo.trim() || null,
  };
}

/** 올린 사람이나 관리자만 고치고 지운다 (RLS 와 같은 규칙) */
export const canEditEvent = (ev: Pick<CompanyEvent, "created_by">, uid: string | null | undefined, isAdmin: boolean) => isAdmin || (!!uid && ev.created_by === uid);

/** 일정에 이름이 오른 사람들에게 보낼 알림 (올린 사람 자신은 뺀다) */
export function eventPush(ev: Pick<CompanyEvent, "kind" | "title" | "start_date" | "end_date" | "start_time" | "end_time" | "place" | "people">, myName: string | null | undefined, changed = false) {
  const to = splitNames(ev.people).filter((n) => n !== (myName ?? "").trim());
  return {
    to,
    title: `${changed ? "일정 바뀜" : "새 일정"} · ${kindLabel(ev.kind)}`,
    body: [ev.title, periodText(ev), ev.place].filter(Boolean).join(" · ").slice(0, 160),
  };
}
