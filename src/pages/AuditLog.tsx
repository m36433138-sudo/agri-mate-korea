import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterPick, PageHeader } from "@/components/page/PageParts";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { TABLE_LABEL, useAuditFeed } from "@/lib/audit";
import { AuditGroupCard } from "@/components/audit/AuditGroupCard";
import { useAuditGroups } from "@/components/audit/useAuditGroups";
import { useWhoName } from "@/components/audit/ChangeHistory";

/** 관리자: 누가 언제 무엇을 등록·수정·삭제했는지 전체 기록 */
export default function AuditLog() {
  const [table, setTable] = useState("all");
  const [userId, setUserId] = useState("all");
  const [action, setAction] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(100);
  const { data: staff = [] } = useStaffDirectory();
  const who = useWhoName();
  const { data = [], isLoading } = useAuditFeed({
    table: table === "all" ? undefined : table, userId: userId === "all" ? undefined : userId,
    action: action === "all" ? undefined : action, from: from || undefined, to: to || undefined,
  }, limit);
  const { groups, loading: naming, whyFailed } = useAuditGroups(data, table !== "all" || action !== "all");
  const days = useMemo(() => {
    const out: { day: string; list: typeof groups }[] = [];
    for (const g of groups) {
      const day = new Date(g.at).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short", timeZone: "Asia/Seoul" });
      if (out[out.length - 1]?.day === day) out[out.length - 1].list.push(g); else out.push({ day, list: [g] });
    }
    return out;
  }, [groups]);

  return (
    <div className="space-y-4">
      <PageHeader title="변경 기록" sub="누가 언제 무슨 일을 했고, 무엇이 얼마로 바뀌었는지" />
      <div className="grid grid-cols-3 gap-2 md:flex md:flex-wrap md:items-center">
        <Select value={table} onValueChange={(v) => { setTable(v); setLimit(100); }}>
          <SelectTrigger className="h-11 min-w-0 gap-1 rounded-xl bg-card px-3 text-[13px] md:w-36 md:text-sm" aria-label="자료"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">모든 자료</SelectItem>
            {Object.entries(TABLE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={userId} onValueChange={(v) => { setUserId(v); setLimit(100); }}>
          <SelectTrigger className="h-11 min-w-0 gap-1 rounded-xl bg-card px-3 text-[13px] md:w-36 md:text-sm" aria-label="사람"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">모든 사람</SelectItem>
            {staff.filter((s) => s.user_id).map((s) => <SelectItem key={s.user_id!} value={s.user_id!}>{s.name}</SelectItem>)}
            <SelectItem value="system">시스템(자동)</SelectItem>
          </SelectContent>
        </Select>
        <FilterPick<string> label="종류" value={action} onChange={(v) => { setAction(v); setLimit(100); }}
          options={[{ value: "all", label: "모든 일" }, { value: "등록", label: "등록" }, { value: "수정", label: "수정" }, { value: "삭제", label: "삭제" }, { value: "되살림", label: "되살림" }]} />
        <div className="col-span-full flex items-center gap-2 md:col-span-1">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-11 min-w-0 flex-1 rounded-xl bg-card md:w-40 md:flex-none" aria-label="부터" />
          <span className="text-sm text-muted-foreground">~</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-11 min-w-0 flex-1 rounded-xl bg-card md:w-40 md:flex-none" aria-label="까지" />
        </div>
      </div>
      {isLoading || (naming && !groups.some((g) => g.subject)) ? <Skeleton className="h-40 rounded-3xl" /> : data.length === 0 ? (
        <p className="text-sm text-muted-foreground rounded-3xl border border-dashed p-6 text-center">기록이 없어요.</p>
      ) : (
        <div className="space-y-4" data-help-private>
          {days.map(({ day, list }) => (
            <section key={day} className="space-y-2">
              <h2 className="px-1 text-sm font-semibold text-muted-foreground">{day}</h2>
              <ul className="divide-y rounded-3xl border bg-card">
                {list.map((g) => <AuditGroupCard key={g.key} group={g} actor={who(g.userId)} whyUnknown={whyFailed} />)}
              </ul>
            </section>
          ))}
          {data.length >= limit && <div className="text-center"><Button variant="ghost" onClick={() => setLimit(limit + 200)}>더 보기</Button></div>}
        </div>
      )}
    </div>
  );
}
