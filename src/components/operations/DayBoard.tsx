import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, ChevronLeft, ChevronRight, Truck, Wrench } from "lucide-react";
import { ShowMore } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import { dayPlan, dayWord, md, plusDays, type JobStepKey, type WaitNote } from "@/lib/boardJob";
import { todayKst } from "@/lib/kstDate";
import { OP_STATUS_META } from "@/lib/operationStatus";
import { cn } from "@/lib/utils";
import { splitNames } from "@/hooks/useTechnicians";
import { getStatus, getTechnicianColor, type SheetRow } from "@/types/operations";
import { JobLineBar } from "./JobLineBar";
import { useDayVisits, useSaveJob } from "./boardJobData";

const Head = ({ row }: { row: SheetRow }) => (
  <p className="flex min-w-0 items-center gap-2">
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset", OP_STATUS_META[getStatus(row)].badge)}>{getStatus(row)}</span>
    <span className="min-w-0 flex-1 truncate"><b>{row.손님성명}</b> <span className="text-sm text-muted-foreground">{[row.기계?.replace("농업용 ", ""), row.품목].filter(Boolean).join(" ")}</span></span>
    <span className="shrink-0 text-xs text-muted-foreground">{row._branch}</span>
  </p>
);

/** 하루 일감: 그날 누가 무엇을 하는지. 방문수리도 같이 보인다 */
export function DayBoard({ rows, branch, tech, notesOf, onOpen }: {
  rows: SheetRow[]; branch: string; tech: string; notesOf: (row: SheetRow) => WaitNote[]; onOpen: (row: SheetRow, step: JobStepKey) => void;
}) {
  const today = todayKst();
  const [day, setDay] = useState(today), [more, setMore] = useState(10);
  const { isAdmin, hasPermission } = useUserRole();
  const { data: visits, isError } = useDayVisits(day, isAdmin || hasPermission("view_onsite"));
  const { save, saving } = useSaveJob();
  const { groups, undated } = useMemo(() => {
    const names = tech === "전체" ? null : splitNames(tech);
    const plan = dayPlan(rows, (visits ?? []).filter((v) => (branch === "전체" || !v.branch || v.branch === branch)), day, today);
    return names ? { ...plan, groups: plan.groups.filter((g) => names.includes(g.name)) } : plan;
  }, [rows, visits, day, today, branch, tech]);
  const arrow = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border bg-card disabled:opacity-40";
  return (
    <section aria-label="하루 일감" className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" className={arrow} aria-label="앞날" disabled={day <= today} onClick={() => setDay(plusDays(day, -1))}><ChevronLeft className="h-5 w-5" /></button>
        <p className="min-w-0 flex-1 text-center text-base font-bold" aria-live="polite">{dayWord(day, today)}{dayWord(day, today) !== md(day) && <span className="ml-1.5 text-sm font-medium text-muted-foreground">{md(day)}</span>}</p>
        {day !== today && <button type="button" className="h-11 px-2 text-sm font-semibold text-primary" onClick={() => setDay(today)}>오늘로</button>}
        <button type="button" className={arrow} aria-label="다음 날" onClick={() => setDay(plusDays(day, 1))}><ChevronRight className="h-5 w-5" /></button>
      </div>
      {isError && <p className="text-sm text-destructive">방문수리를 불러오지 못했어요. 작업현황판 일만 보여요.</p>}
      {!groups.length && <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">{dayWord(day, today)} 하기로 한 일이 아직 없어요.{undated.length > 0 && " 아래에서 골라 넣으세요."}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <section key={g.name} className="min-w-0 space-y-2">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-white" style={{ backgroundColor: g.name ? getTechnicianColor(g.name) : "#64748b" }}><Wrench className="h-3 w-3" />{g.name || "기사 안 정함"}</span>
              <span className="font-medium text-muted-foreground">{g.rows.length + g.visits.length}건</span>
            </h2>
            <ul className="space-y-2">
              {g.rows.map((r) => (
                <li key={r._id} className="space-y-2 rounded-2xl border bg-card p-3">
                  <Head row={r} />
                  <JobLineBar slim row={r} notes={notesOf(r)} onOpen={(s) => onOpen(r, s)} />
                </li>
              ))}
              {g.visits.map((v) => (
                <li key={v.id}>
                  <Link to="/onsite-repairs" className="flex min-h-14 items-center gap-2.5 rounded-2xl border bg-card p-3">
                    <Truck className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-300" />
                    <span className="min-w-0 flex-1"><span className="block truncate"><b>{v.customer_name}</b> <span className="text-sm text-muted-foreground">{[v.machine, v.model].filter(Boolean).join(" ")}</span></span>
                      <span className="block truncate text-xs text-muted-foreground">방문수리{v.address && ` · ${v.address}`}</span></span>
                    {v.scheduled_on! < today && <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:text-red-300">{md(v.scheduled_on!)} 밀림</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {undated.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">아직 언제 할지 안 정한 일 <span className="font-medium text-muted-foreground">{undated.length}건</span></h2>
          <ul className="grid gap-2 lg:grid-cols-2">
            {undated.slice(0, more).map((r) => (
              <li key={r._id} className="flex min-w-0 items-center gap-2 rounded-2xl border bg-card p-3">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(r, "plan")}>
                  <Head row={r} />
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{[r.수리기사 || "기사 안 정함", r._promisedOn && `${dayWord(r._promisedOn, today)}까지`, r.손님요구사항].filter(Boolean).join(" · ")}</span>
                </button>
                <button type="button" disabled={saving} className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-primary/10 px-3 text-sm font-bold text-primary disabled:opacity-50"
                  onClick={() => void save(r, { plan_on: day }, `${dayWord(day, today)} 일감에 넣었어요`).then((ok) => { if (ok && !r.수리기사) onOpen({ ...r, _planOn: day }, "plan"); })}>
                  <CalendarPlus className="h-4 w-4" />{dayWord(day, today)}
                </button>
              </li>
            ))}
          </ul>
          <ShowMore shown={Math.min(more, undated.length)} total={undated.length} onMore={() => setMore((n) => n + 20)} />
        </section>
      )}
    </section>
  );
}
