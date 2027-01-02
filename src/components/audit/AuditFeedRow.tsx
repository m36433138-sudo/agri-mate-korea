import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { TABLE_LABEL, type AuditEntry } from "@/lib/audit";
import { cn } from "@/lib/utils";
import { ACTION_STYLE } from "./ChangeHistory";
import { auditDisplay, recordedStock, when } from "./auditDisplay";

import type { SubjectLookup } from "./useAuditSubjects";

export function AuditFeedRow({
  entry,
  actor,
  lookup,
}: {
  entry: AuditEntry;
  actor: string;
  lookup?: SubjectLookup;
}) {
  const [expanded, setExpanded] = useState(false);
  const recorded = recordedStock(entry);
  const subject = recorded ?? lookup?.subject;
  const lines = auditDisplay(entry);
  const inventory = entry.table_name === "inventory";
  const payment = entry.table_name === "finance_payments";
  const heading = inventory ? "품목" : "입금 고객";
  return (
    <li className="min-w-0 space-y-2 px-3.5 py-3.5 text-sm [overflow-wrap:anywhere] sm:px-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className={cn("rounded-md px-1.5 py-0.5 font-semibold", ACTION_STYLE[entry.action])}>{entry.action}</span>
        <span className="font-semibold">{TABLE_LABEL[entry.table_name] ?? entry.table_name}</span>
        <span className="ml-auto text-muted-foreground">{actor}</span>
        <time dateTime={entry.at} className="text-muted-foreground">
          {when(entry.at)}
        </time>
      </div>
      {subject ? (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-help-private>
          <strong className="text-[15px]">{subject.name || subject.code}</strong>
          {subject.branch && <span className="text-xs font-medium text-primary">{subject.branch}</span>}
          {subject.name && subject.code && (
            <span className="font-mono text-[13px] text-muted-foreground">{subject.code}</span>
          )}
          {!recorded && <span className="text-[11px] text-muted-foreground">현재 {heading}</span>}
        </div>
      ) : (
        (inventory || payment) && (
          <p className="text-xs text-muted-foreground">{lookup?.loading ? heading + " 확인 중…" : lookup?.failed ? heading + " 조회 실패" : heading + " 정보 없음"}</p>
        )
      )}
      {lines.length > 0 && (
        <ul className="space-y-1 tabular-nums">
          {(expanded ? lines : lines.slice(0, 8)).map(({ label, before, after, delta }, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="min-w-12 text-[13px] text-muted-foreground">{label}</span>
              {before !== undefined && (
                <>
                  <span className="text-muted-foreground">
                    <span className="sr-only">변경 전 </span>
                    {before}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 self-center text-muted-foreground" aria-hidden />
                </>
              )}
              <span className="font-semibold">
                {before !== undefined && <span className="sr-only">변경 후 </span>}
                {after}
              </span>
              {!!delta && (
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-xs font-semibold",
                    delta > 0
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/10 text-rose-700 dark:text-rose-300",
                  )}
                >
                  {Math.abs(delta).toLocaleString("ko-KR")}개 {delta > 0 ? "증가" : "감소"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {lines.length > 8 && (
        <button
          type="button"
          className="min-h-10 text-xs font-semibold text-primary"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "접기" : `변경 항목 ${lines.length - 8}개 더 보기`}
        </button>
      )}
    </li>
  );
}
