import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Loader2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ShowMore } from "@/components/page/PageParts";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { LoadFailed, hm } from "./OvertimeParts";

type Old = { id: string; employee_id: string; date: string; clock_in: string | null; clock_out: string | null; overtime_minutes: number; break_minutes: number | null; is_modified: boolean; is_settled: boolean; employees: { name: string } | null };
const PAGE = 60;
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "-");

/** 앱의 출근·퇴근 버튼으로 찍던 때의 기록 (관리자, 보기만). 펼칠 때 처음 읽는다 */
export default function OldClockRecords() {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const q = useQuery({
    queryKey: ["old-clock-records"], enabled: open, staleTime: 10 * 60_000,
    queryFn: () => fetchAllRows<Old>((a, b) => supabase.from("attendance_records")
      .select("id, employee_id, date, clock_in, clock_out, overtime_minutes, break_minutes, is_modified, is_settled, employees(name)")
      .order("date", { ascending: false }).order("id").range(a, b) as never),
  });
  const rows = useMemo(() => q.data ?? [], [q.data]);
  const names = useMemo(() => [...new Map(rows.map((r) => [r.employee_id, r.employees?.name ?? "이름 없음"])).entries()].sort((a, b) => a[1].localeCompare(b[1], "ko")), [rows]);
  const shown = who === "all" ? rows : rows.filter((r) => r.employee_id === who);
  const open_ = shown.filter((r) => !r.is_settled && r.overtime_minutes > 0);
  return (
    <section className="rounded-2xl border bg-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-12 w-full items-center gap-2 px-3.5 py-2.5 text-left sm:px-4">
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">옛 출퇴근 기록</span><span className="block text-xs text-muted-foreground">앱의 출근·퇴근 버튼으로 찍던 때의 기록이에요. 보기만 돼요.</span></span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t p-3.5 sm:p-4">
          {q.isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</p>
            : q.error ? <LoadFailed what="옛 기록을" error={q.error} onRetry={() => void q.refetch()} />
            : !rows.length ? <p className="text-sm text-muted-foreground">남아 있는 기록이 없어요.</p>
            : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={who} onValueChange={(v) => { setWho(v); setLimit(PAGE); }}>
                    <SelectTrigger aria-label="직원" className="h-11 w-40 rounded-xl"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">모든 직원</SelectItem>{names.map(([id, n]) => <SelectItem key={id} value={id}>{n}</SelectItem>)}</SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground">{shown.length.toLocaleString("ko-KR")}일{open_.length > 0 && ` · 정산 표시가 없는 초과 ${hm(open_.reduce((s, r) => s + r.overtime_minutes, 0))}`}</span>
                </div>
                <ul className="divide-y text-[13px]">
                  {shown.slice(0, limit).map((r) => (
                    <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 tabular-nums">
                      <span className="w-[74px] shrink-0 text-muted-foreground">{r.date.slice(2).replace(/-/g, ".")}</span>
                      <span className="w-16 shrink-0 truncate font-medium">{r.employees?.name ?? "이름 없음"}</span>
                      <span>{time(r.clock_in)}~{time(r.clock_out)}</span>
                      <span className="ml-auto text-right text-muted-foreground">
                        {r.break_minutes ? `외출 ${hm(r.break_minutes)} · ` : ""}{r.overtime_minutes > 0 ? `초과 ${hm(r.overtime_minutes)}` : "초과 없음"}{r.is_modified && " · 고침"}{r.is_settled && " · 정산함"}
                      </span>
                    </li>
                  ))}
                </ul>
                <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((n) => n + PAGE)} />
              </>
            )}
        </div>
      )}
    </section>
  );
}
