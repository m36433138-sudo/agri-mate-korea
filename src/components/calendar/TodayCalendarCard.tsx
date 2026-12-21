import { useMemo } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { kstDate } from "@/hooks/useMyAttendance";
import { useLeaveCalendar } from "@/lib/hrApi";
import { TONE_STYLE, addDays, buildCalendar, dayLabel, type CalItem } from "@/lib/companyCalendar";
import { useCompanyEvents } from "./calendarData";
import { CalendarDays, ChevronRight } from "lucide-react";

/** 홈 「회사 달력」 카드: 오늘·내일 공휴일, 휴가인 사람, 교육·출장 같은 일정 (방문수리는 빼고) */
export function TodayCalendarCard() {
  const today = kstDate();
  const tomorrow = addDays(today, 1);
  const events = useCompanyEvents(today, tomorrow);
  const leaves = useLeaveCalendar(today, tomorrow);
  const map = useMemo(() => buildCalendar({ from: today, to: tomorrow, events: events.data, leaves: leaves.data }), [today, tomorrow, events.data, leaves.data]);
  const days = [today, tomorrow].map((d) => ({ d, items: map.get(d) ?? [] }));
  const empty = days.every((x) => !x.items.length);

  return (
    <Link to="/calendar" className="block rounded-3xl bg-card border border-border/70 card-shadow px-5 py-4 hover:border-primary/50 transition-colors">
      <div className="flex items-center gap-3">
        <CalendarDays className="h-6 w-6 text-primary shrink-0" />
        <p className="flex-1 font-bold">회사 달력</p>
        <span className="text-sm text-primary font-semibold shrink-0 flex items-center">달력 보기 <ChevronRight className="h-4 w-4" /></span>
      </div>
      {empty ? (
        <p className="mt-2 text-sm text-muted-foreground">{events.isLoading || leaves.isLoading ? "불러오는 중…" : "오늘·내일은 올라온 일정이 없어요"}</p>
      ) : (
        <div className="mt-2 space-y-2">
          {days.filter((x) => x.items.length).map(({ d, items }) => (
            <div key={d} className="flex gap-3">
              <span className="w-9 shrink-0 pt-0.5 text-sm font-semibold text-muted-foreground" title={dayLabel(d)}>{d === today ? "오늘" : "내일"}</span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">{summarize(items).map((c) => (
                <span key={c.key} className={cn("max-w-full truncate rounded-lg px-2 py-0.5 text-sm font-medium", TONE_STYLE[c.tone].chip)}>{c.text}</span>
              ))}</div>
            </div>
          ))}
        </div>
      )}
    </Link>
  );
}

/** 휴가는 「휴가 직원A·직원B」 한 칩으로 묶고, 일정은 4개까지 */
function summarize(items: CalItem[]) {
  const out: { key: string; tone: CalItem["tone"]; text: string }[] = [];
  for (const h of items.filter((i) => i.source === "holiday")) out.push({ key: h.key, tone: h.tone, text: h.title });
  const leave = items.filter((i) => i.source === "leave");
  if (leave.length) out.push({ key: "leave", tone: "leave", text: `휴가 ${leave.map((l) => l.short).join("·")}` });
  const ev = items.filter((i) => i.source === "event");
  for (const e of ev.slice(0, 4)) out.push({ key: e.key, tone: e.tone, text: `${e.time ? `${e.time} ` : ""}${e.title}` });
  if (ev.length > 4) out.push({ key: "more", tone: "personal", text: `+${ev.length - 4}` });
  return out;
}
