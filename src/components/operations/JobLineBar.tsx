import { AlertTriangle, CalendarClock, CheckCircle2, ChevronRight, CircleHelp, Package } from "lucide-react";
import { jobLine, type JobStepKey, type JobTone, type WaitNote } from "@/lib/boardJob";
import { cn } from "@/lib/utils";
import type { SheetRow } from "@/types/operations";

const LOOK: Record<JobTone, { cls: string; icon: typeof AlertTriangle }> = {
  late: { cls: "bg-red-500/10 text-red-700 dark:text-red-300", icon: AlertTriangle },
  ask: { cls: "bg-amber-500/15 text-amber-800 dark:text-amber-200", icon: CircleHelp },
  wait: { cls: "bg-sky-500/10 text-sky-800 dark:text-sky-200", icon: Package },
  calm: { cls: "bg-muted/60 text-foreground", icon: CalendarClock },
  quiet: { cls: "bg-muted/40 text-muted-foreground", icon: CalendarClock },
  good: { cls: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300", icon: CheckCircle2 },
};

/** 카드의 한 줄: 지금 먼저 볼 것 하나 + 약속한 날. 누르면 「작업 챙기기」가 그 걸음에서 열린다 */
export function JobLineBar({ row, notes, onOpen, slim }: { row: SheetRow; notes: WaitNote[]; onOpen: (step: JobStepKey) => void; slim?: boolean }) {
  const l = jobLine(row, notes), { cls, icon: Icon } = LOOK[l.tone];
  return (
    <button type="button" onClick={() => onOpen(l.step)} title="작업 챙기기" aria-label={`작업 챙기기: ${l.text}${l.due ? `, 약속 ${l.due}` : ""}`}
      className={cn("flex w-full min-w-0 items-center gap-2 rounded-xl px-3 text-left font-semibold transition-colors hover:brightness-95 dark:hover:brightness-125", slim ? "min-h-9 text-[13px]" : "min-h-11 text-sm", cls)}>
      <Icon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{l.text}</span>
      {l.due && <span className="shrink-0 whitespace-nowrap text-xs font-bold tabular-nums">{l.due}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 opacity-60" />
    </button>
  );
}
