import { Link } from "react-router-dom";
import { CalendarClock, ChevronRight } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { DUE_TONE_STYLE, dueDetail, dueTone, homeRows, homeSummary, whenLabel } from "@/lib/due";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { useDueFeed } from "./dueData";

const SHOW = 4;

/** 홈: 이번 주에 할 일 (급한 순으로 몇 줄). 예전의 차량 검사·대출 띠도 여기 한 줄씩 들어온다. 할 것이 없으면 안 보인다 */
export function DueCard() {
  const { isAdmin, isEmployee, isLoading } = useUserRole();
  const { data = [] } = useDueFeed(!isLoading && (isAdmin || isEmployee));
  const rows = homeRows(data), today = todayKst();
  if (!rows.length) return null;
  return (
    <section aria-label="이번 주에 할 일" className="overflow-hidden rounded-3xl border border-border/70 bg-card card-shadow">
      <Link to="/due" className="flex min-h-11 items-center gap-2 px-5 pb-1 pt-4">
        <CalendarClock className="h-5 w-5 shrink-0 text-primary" />
        <h2 className="shrink-0 whitespace-nowrap text-[17px] font-bold tracking-tight">이번 주에 할 일</h2>
        <span className="min-w-0 truncate text-[13px] text-muted-foreground">{homeSummary(rows)}</span>
        <span className="ml-auto flex shrink-0 items-center text-[13px] font-medium text-muted-foreground">{rows.length > SHOW ? `모두 ${rows.length}` : "모두 보기"} <ChevronRight className="h-4 w-4" /></span>
      </Link>
      <ul className="px-2 pb-2">
        {rows.slice(0, SHOW).map((r) => (
          <li key={`${r.source}-${r.source_id}`}>
            {/* 직접 적은 것·회사 기한은 「끝냄」을 누를 수 있는 곳으로, 나머지는 그 화면으로 */}
            <Link to={r.source === "item" ? `/due?id=${r.source_id}` : r.url} className="flex min-h-[52px] items-center gap-3 rounded-2xl px-3 py-2 hover:bg-foreground/[0.04]">
              <span className={cn("w-[4.6rem] shrink-0 rounded-full px-1 py-1 text-center text-xs font-bold tabular-nums", DUE_TONE_STYLE[dueTone(r.days)])}>{whenLabel(r.days)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{r.title}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{dueDetail(r, today)}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
