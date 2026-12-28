import type { ReactNode } from "react";
import { useState } from "react";
import { AlertTriangle, ChevronDown, Info, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DayStamps } from "@/components/hr/DayStamps";
import { hoursText } from "@/lib/fingerprintAttendance";
import { dowOf, needsCheck, type FpPersonMonth } from "@/lib/fingerprintPeople";
import { cn } from "@/lib/utils";

/** "2026-12-07" → "12.07" */
export const md = (iso: string) => iso.slice(5).replace("-", ".");

/** 45 → "45분", 105 → "1시간 45분" */
export const hm = (min: number) => hoursText(min).replace(/^0시간 (?=[1-9])/, "");

/** 안내·주의 한 덩어리 */
export function Notice({ tone = "info", title, children, action }: { tone?: "info" | "warn"; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const Icon = tone === "warn" ? AlertTriangle : Info;
  return (
    <div className={cn("flex gap-2.5 rounded-2xl border p-3.5 text-sm", tone === "warn" ? "border-amber-500/30 bg-amber-500/10" : "bg-card")}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")} />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-[13px] leading-relaxed text-muted-foreground">{children}</div>}
        {action && <div className="flex flex-wrap gap-2 pt-1.5">{action}</div>}
      </div>
    </div>
  );
}

export function LoadFailed({ what, error, onRetry }: { what: string; error: unknown; onRetry: () => void }) {
  return (
    <Notice tone="warn" title={`${what} 불러오지 못했어요`} action={<Button size="sm" variant="outline" className="h-9 gap-1.5 bg-card" onClick={onRetry}><RefreshCw className="h-4 w-4" />다시 불러오기</Button>}>
      {error instanceof Error && error.message ? error.message : "인터넷 연결을 확인하고 다시 눌러 주세요."}
    </Notice>
  );
}

export function PersonBadges({ p }: { p: FpPersonMonth }) {
  return (
    <>
      {p.checks > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">확인할 날 {p.checks}일</span>}
      {p.fixed > 0 && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">고친 날 {p.fixed}일</span>}
    </>
  );
}

/** 한 사람의 주별 연장, 주를 누르면 날마다 들어온·나간 시각 */
export function PersonWeeks({ p, openLast }: { p: FpPersonMonth; /** 처음에 마지막 주를 펼쳐 둔다 (본인 화면) */ openLast?: boolean }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(openLast && p.weeks.length ? [p.weeks[p.weeks.length - 1].monday] : []));
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <ul className="divide-y">
      {p.weeks.map((w) => {
        const on = open.has(w.monday);
        const checks = w.days.filter(needsCheck).length;
        return (
          <li key={w.monday}>
            <button type="button" aria-expanded={on} onClick={() => toggle(w.monday)} className="flex min-h-12 w-full items-center gap-2 px-3.5 py-2.5 text-left hover:bg-foreground/[0.03] sm:px-4">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                  <span className="font-medium tabular-nums">{md(w.monday)} ~ {md(w.sunday)}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">근무 {hm(w.total)}</span>
                  {checks > 0 && <span className="rounded bg-amber-500/15 px-1.5 text-[11px] text-amber-700 dark:text-amber-300">확인 {checks}</span>}
                </span>
                {(w.noDataDays > 0 || w.laterDays > 0) && (
                  <span className="block text-[11px] text-muted-foreground">
                    {w.noDataDays > 0 && <span className="text-amber-700 dark:text-amber-300">자료 없는 평일 {w.noDataDays}일은 8시간으로 봤어요 </span>}
                    {w.laterDays > 0 && <>{w.laterDays}일은 아직 안 올라왔어요</>}
                  </span>
                )}
              </span>
              <span className={cn("shrink-0 text-sm font-semibold tabular-nums", w.overtime > 0 ? "text-primary" : "text-muted-foreground")}>{w.overtime > 0 ? `연장 ${hm(w.overtime)}` : "연장 없음"}</span>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", on && "rotate-180")} />
            </button>
            {on && (
              <ul className="border-t bg-foreground/[0.02]">
                {w.days.map((d) => (
                  <li key={d.date} className={cn("flex items-baseline gap-2.5 px-3.5 py-1.5 text-[13px] sm:px-4", d.later && "opacity-60")}>
                    <span className={cn("w-[62px] shrink-0 tabular-nums", d.kind !== "work" ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>{md(d.date)} {dowOf(d.date)}</span>
                    <span className="min-w-0 flex-1 tabular-nums"><DayStamps d={d} /></span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{d.total ? hm(d.total) : "-"}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
