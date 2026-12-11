import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, Segmented } from "@/components/page/PageParts";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { TABLE_LABEL, useAuditFeed } from "@/lib/audit";
import { AuditRow, useWhoName } from "@/components/audit/ChangeHistory";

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

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader title="변경 기록" sub="누가 언제 무엇을 등록·수정·삭제했는지 (이번 업데이트부터 쌓여요)" />
      <div className="flex flex-wrap gap-2 items-center">
        <Select value={table} onValueChange={(v) => { setTable(v); setLimit(100); }}>
          <SelectTrigger className="w-36 h-11 rounded-xl bg-card" aria-label="자료"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">모든 자료</SelectItem>
            {Object.entries(TABLE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={userId} onValueChange={(v) => { setUserId(v); setLimit(100); }}>
          <SelectTrigger className="w-36 h-11 rounded-xl bg-card" aria-label="사람"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">모든 사람</SelectItem>
            {staff.filter((s) => s.user_id).map((s) => <SelectItem key={s.user_id!} value={s.user_id!}>{s.name}</SelectItem>)}
            <SelectItem value="system">시스템(자동)</SelectItem>
          </SelectContent>
        </Select>
        <Segmented<string> label="종류" value={action} onChange={(v) => { setAction(v); setLimit(100); }}
          options={[{ value: "all", label: "전체" }, { value: "등록", label: "등록" }, { value: "수정", label: "수정" }, { value: "삭제", label: "삭제" }, { value: "되살림", label: "되살림" }]} />
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40 h-11" aria-label="부터" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40 h-11" aria-label="까지" />
      </div>
      {isLoading ? <Skeleton className="h-40 rounded-3xl" /> : data.length === 0 ? (
        <p className="text-sm text-muted-foreground rounded-3xl border border-dashed p-6 text-center">기록이 없어요.</p>
      ) : (
        <ul className="divide-y rounded-3xl border bg-card">
          {data.map((e) => <AuditRow key={e.id} e={e} who={who} showTable />)}
          {data.length >= limit && <li className="p-2 text-center"><Button variant="ghost" size="sm" onClick={() => setLimit(limit + 200)}>더 보기</Button></li>}
        </ul>
      )}
    </div>
  );
}
