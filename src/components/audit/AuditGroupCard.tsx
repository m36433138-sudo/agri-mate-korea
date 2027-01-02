import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronRight } from "lucide-react";
import { TABLE_LABEL, type AuditEntry } from "@/lib/audit";
import { accountLine, stockWhy, type AuditGroup, type StockRow } from "@/lib/auditGroups";
import { cn } from "@/lib/utils";
import { ACTION_STYLE } from "./ChangeHistory";
import { auditDisplay } from "./auditDisplay";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Seoul" });
const FOLD = 6;

function Lines({ entry }: { entry: AuditEntry }) {
  const [all, setAll] = useState(false);
  const account = accountLine(entry);
  if (account) return <p className="tabular-nums">{account}</p>;
  const lines = auditDisplay(entry);
  return (
    <ul className="space-y-1 tabular-nums">
      {(all ? lines : lines.slice(0, 8)).map(({ label, before, after }, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-2">
          <span className="min-w-14 text-[13px] text-muted-foreground">{label}</span>
          {before !== undefined && <><span className="text-muted-foreground">{before}</span><ArrowRight className="h-3.5 w-3.5 self-center text-muted-foreground" aria-label="에서" /></>}
          <span className="min-w-0 font-medium">{after}</span>
        </li>
      ))}
      {lines.length > 8 && <li><button type="button" className="min-h-10 text-xs font-semibold text-primary" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "접기" : `${lines.length - 8}칸 더 보기`}</button></li>}
    </ul>
  );
}

function StockLine({ row, showWhy, showTime }: { row: StockRow; showWhy: boolean; showTime: boolean }) {
  return (
    <li className="py-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{row.name}</p>
          <p className="text-xs text-muted-foreground">{[row.branch, row.code, showTime ? clock(row.at) : null].filter(Boolean).join(" · ")}</p>
        </div>
        {row.delta !== 0 && (
          <div className="shrink-0 text-right tabular-nums">
            <p><span className="text-muted-foreground">{row.before}</span> → <b>{row.after}개</b></p>
            <p className={cn("text-xs font-semibold", row.delta > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>
              {showWhy && <span className="font-medium text-muted-foreground">{stockWhy(row.kind, row.delta, row.fresh)} </span>}
              {row.delta > 0 ? `+${row.delta}` : `−${-row.delta}`}
            </p>
          </div>
        )}
      </div>
      {row.note && <p className="text-xs text-muted-foreground">까닭: {row.note}</p>}
      {row.other.map((e) => <div key={e.id} className="mt-1 text-[13px]"><Lines entry={{ ...e, changed: Object.fromEntries(Object.entries(e.changed ?? {}).filter(([k]) => k !== "quantity")) }} /></div>)}
    </li>
  );
}

/** 한 번에 한 일 한 칸: 무슨 일 · 누구 것 · 무엇이 얼마에서 얼마로 */
export function AuditGroupCard({ group: g, actor, whyUnknown }: { group: AuditGroup; actor: string; whyUnknown?: boolean }) {
  const [all, setAll] = useState(false);
  const hand = g.tone === "hand" && !whyUnknown;
  const many = g.stock.length > FOLD || g.main.length > 3;
  const stock = all ? g.stock : g.stock.slice(0, FOLD);
  const main = all ? g.main : g.main.slice(0, 3);
  const title = whyUnknown && g.stock.length && !g.main.length ? "재고 수량이 바뀌었어요" : g.title;
  return (
    <li className="min-w-0 space-y-2 px-4 py-3.5 text-sm [overflow-wrap:anywhere] sm:px-5">
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug">
          {title}{g.stock.length > 1 && !g.main.length ? ` · ${g.stock.length}건` : g.main.length > 1 ? ` · ${g.main.length}건` : ""}
        </h3>
        <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", hand ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : ACTION_STYLE[g.action])}>{hand ? "손으로 고침" : g.action}</span>
      </div>
      <p className="text-xs text-muted-foreground"><b className="font-semibold text-foreground">{actor}</b> · {g.until !== g.at ? `${clock(g.until)} ~ ${clock(g.at)}` : clock(g.at)}</p>
      {g.subject && (() => {
        const body = <><span className="min-w-0 flex-1"><b className="text-[15px] font-semibold">{g.subject.name}</b>{g.subject.sub && <span className="block text-[13px] text-muted-foreground">{g.subject.sub}</span>}</span>{g.subject.path && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}</>;
        const look = "flex min-h-11 items-center gap-2 rounded-xl bg-muted/50 px-3 py-2";
        return g.subject.path ? <Link to={g.subject.path} className={cn(look, "hover:bg-muted")}>{body}</Link> : <div className={look}>{body}</div>;
      })()}
      {hand && <p className="text-[13px] text-muted-foreground">판매나 수리로 빠진 것이 아니라, 재고 창에서 숫자를 직접 바꾼 거예요.</p>}
      {main.map((e) => <div key={e.id}>{g.names.has(e.id) && <p className="font-semibold">{g.names.get(e.id)}</p>}<Lines entry={e} /></div>)}
      {stock.length > 0 && <ul className="divide-y divide-border/60">{stock.map((r) => <StockLine key={`${r.id}${r.at}`} row={r} showWhy={!hand && !whyUnknown} showTime={g.until !== g.at} />)}</ul>}
      {many && <button type="button" className="min-h-10 text-[13px] font-semibold text-primary" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "접기" : `모두 보기 (${Math.max(g.stock.length, g.main.length)}개)`}</button>}
      {g.also.length > 0 && (
        <div className="space-y-1 border-t pt-2 text-[13px] text-muted-foreground">
          <p className="text-xs font-semibold">저절로 같이 바뀐 것</p>
          {g.also.slice(0, all ? undefined : 4).map((e) => <p key={e.id}>{TABLE_LABEL[e.table_name] ?? e.table_name}: {accountLine(e) ?? (e.action === "등록" ? "새로 생김" : e.action === "삭제" ? "지워짐" : auditDisplay(e).map((l) => (l.before !== undefined ? `${l.label} ${l.before} → ${l.after}` : `${l.label} ${l.after}`)).slice(0, 3).join(", ") || "바뀜")}</p>)}
        </div>
      )}
    </li>
  );
}
