import { useState } from "react";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { changeLines, TABLE_LABEL, useRowHistory, type AuditEntry } from "@/lib/audit";
import { cn } from "@/lib/utils";
import { ChevronDown, History } from "lucide-react";

/** user_id → 이름 (재직 직원·연결된 관리자). 없으면 시스템(자동)·알 수 없음 */
export function useWhoName() {
  const { data: staff = [] } = useStaffDirectory();
  return (uid: string | null) => (uid ? staff.find((s) => s.user_id === uid)?.name ?? "알 수 없는 계정" : "시스템(자동)");
}

export const ACTION_STYLE: Record<AuditEntry["action"], string> = {
  등록: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  수정: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  삭제: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  되살림: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { year: "2-digit", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function AuditRow({ e, who, showTable }: { e: AuditEntry; who: (uid: string | null) => string; showTable?: boolean }) {
  const lines = changeLines(e);
  return (
    <li className="px-3 py-2.5 text-sm space-y-1">
      <div className="flex items-center gap-2 flex-wrap">
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", ACTION_STYLE[e.action])}>{e.action}</span>
        {showTable && <span className="text-xs font-semibold">{TABLE_LABEL[e.table_name] ?? e.table_name}</span>}
        <b>{who(e.user_id)}</b>
        <span className="text-xs text-muted-foreground ml-auto">{when(e.at)}</span>
      </div>
      {lines.length > 0 && <ul className="text-xs text-muted-foreground space-y-0.5 pl-1">{lines.slice(0, 8).map((l, i) => <li key={i} className="break-words">{l}</li>)}{lines.length > 8 && <li>…외 {lines.length - 8}칸</li>}</ul>}
    </li>
  );
}

/** 상세 화면 아래 「변경 기록」: 누가 언제 등록·수정했는지 (접었다 펴기) */
export function ChangeHistory({ table, rowId, className }: { table: string; rowId: string | null | undefined; className?: string }) {
  const [open, setOpen] = useState(false);
  const { data = [], isLoading } = useRowHistory(table, rowId);
  const who = useWhoName();
  const latest = data[0];
  return (
    <section className={cn("rounded-3xl border border-border/70 bg-card", className)}>
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <History className="h-4 w-4 text-muted-foreground" />
        <span className="font-semibold text-sm">변경 기록</span>
        <span className="text-xs text-muted-foreground flex-1 truncate">
          {isLoading ? "불러오는 중…" : latest ? `마지막 ${latest.action}: ${who(latest.user_id)} · ${when(latest.at)} (총 ${data.length}건)` : "기록 없음 (기록은 이번 업데이트부터 쌓여요)"}
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && data.length > 0 && <ul className="divide-y border-t">{data.map((e) => <AuditRow key={e.id} e={e} who={who} />)}</ul>}
    </section>
  );
}
