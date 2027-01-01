import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, weekday } from "@/lib/funds";
import { BOOK_KEYS, useBookKeys } from "../frame";

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
/**
 * 자금 화면의 기준일 하나 (?d=). 다른 장부의 기간(이번 달 …)과 따로 둔다: 경리일보는 열 때마다 오늘이어야 하고, 앞날은 볼 수 없다.
 * 화면만의 값이라 탭을 바꾸면 지워진다.
 */
export function useFundDay(today: string) {
  const [params, setParams] = useSearchParams(), raw = params.get("d");
  const on = isDay(raw) && raw <= today ? raw : today;
  const set = useCallback((d: string) => setParams((p) => { const n = new URLSearchParams(p); if (!isDay(d) || d >= today) n.delete("d"); else n.set("d", d); return n; }, { replace: true }), [setParams, today]);
  return { on, set, isToday: on === today };
}
/** ◀ 날짜 ▶ 오늘. [ ] 키로도 하루씩 넘긴다 */
export function DayPick({ day, today }: { day: ReturnType<typeof useFundDay>; today: string }) {
  const { on, set, isToday } = day;
  useBookKeys({ "[": () => set(addDays(on, -1)), "]": () => { if (!isToday) set(addDays(on, 1)); } });
  const nav = "h-11 w-11 shrink-0 rounded-xl md:h-9 md:w-9 md:rounded-[8px]";
  return (
    <div className="flex min-w-0 items-center gap-1 max-md:!basis-full" role="group" aria-label="기준일">
      <Button type="button" variant="outline" size="icon" className={nav} aria-label={`하루 전 (${BOOK_KEYS.prev.keys})`} onClick={() => set(addDays(on, -1))}><ChevronLeft className="h-4 w-4" /></Button>
      <input type="date" aria-label="일자" value={on} max={today} onChange={(e) => set(e.target.value)}
        className="h-11 min-w-0 flex-1 rounded-xl border bg-card px-2.5 text-[15px] tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:w-[8.25rem] md:flex-none md:rounded-[8px] md:text-[13px] dark:[color-scheme:dark]" />
      <span className="shrink-0 text-[13px] text-muted-foreground">({weekday(on)})</span>
      <Button type="button" variant="outline" size="icon" className={nav} aria-label={`하루 뒤 (${BOOK_KEYS.next.keys})`} disabled={isToday} onClick={() => set(addDays(on, 1))}><ChevronRight className="h-4 w-4" /></Button>
      {!isToday && <Button type="button" variant="ghost" className="h-11 shrink-0 rounded-xl px-2.5 md:h-9 md:rounded-[8px] md:text-[13px]" onClick={() => set(today)}>오늘</Button>}
    </div>
  );
}
/** 통장을 볼 권한이 없을 때 서버가 거절한 글을 조금 풀어 준다 */
export const fundError = (e: Error | null | undefined) => (e ? (/권한/.test(e.message) ? `${e.message}. 자금 화면은 통장·자금을 볼 수 있는 사람만 열 수 있어요(계정 관리 → 권한 → 통장·자금 보기).` : e.message) : "");
