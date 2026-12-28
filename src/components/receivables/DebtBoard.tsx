import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { DebtDialog } from "@/components/receivables/DebtDialog";
import { useDebts } from "@/components/receivables/debtData";
import { FilterChips, SearchField, ShowMore } from "@/components/page/PageParts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dayDiff } from "@/lib/companyCalendar";
import { DEBT_FILTERS, inDebtFilter, type DebtFilter, type DebtRow } from "@/lib/debtLimits";
import { wonText } from "@/lib/paperHtml";
import { cn } from "@/lib/utils";

const PAGE = 60, md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
const RED = "bg-red-500/15 text-red-700 dark:text-red-300", AMBER = "bg-amber-500/15 text-amber-800 dark:text-amber-200", GREY = "bg-foreground/[0.06] text-muted-foreground";
function badges(r: DebtRow, today: string): { text: string; tone: string }[] {
  const left = r.proof_until ? dayDiff(today, r.proof_until) : null;
  return [
    r.weak > 0 && { text: "보여 줄 증거 없음", tone: RED }, left !== null && left <= 180 && { text: `시효 ${left}일 남음`, tone: left <= 90 ? RED : AMBER },
    r.over > 0 && { text: "일부는 지난 것 같음", tone: AMBER }, r.unknown > 0 && { text: "언제 것인지 모름", tone: GREY },
  ].filter(Boolean) as { text: string; tone: string }[];
}
const doing = (r: DebtRow) => [r.court ? `법원 ${md(r.court)}` : r.mail ? `내용증명 ${md(r.mail)}` : r.promise ? `약속 ${md(r.promise)}` : null, r.contact ? `연락 ${md(r.contact)}` : "연락 기록 없음"].filter(Boolean).join(" · ");

/** 미수금 관리 「못 받은 돈 정리」: 시효가 급한 고객부터. 누르면 할 일 순서가 열린다 (?c=고객) */
export function DebtBoard() {
  const { data, error, refetch } = useDebts();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<DebtFilter>("all"), [q, setQ] = useState(""), [shown, setShown] = useState(PAGE);
  const open = params.get("c");
  const go = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", "limits"); if (id) n.set("c", id); else n.delete("c"); return n; }, { replace: !id });
  const counts = useMemo(() => Object.fromEntries(DEBT_FILTERS.map((f) => [f.value, data?.items.filter((r) => inDebtFilter(r, f.value, data.today)).length ?? 0])), [data]);
  const word = q.replace(/[\s-]/g, "");
  const list = data?.items.filter((r) => inDebtFilter(r, filter, data.today) && (!word || `${r.name}${r.phone ?? ""}`.replace(/[\s-]/g, "").includes(word))) ?? [];
  return (
    <div className="space-y-3">
      <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm leading-relaxed [word-break:keep-all]">받을 돈은 물건값·수리비가 보통 3년, 빌려준 값이 1년 지나면 못 받을 수 있어요. 여기 날짜는 우리 기록으로 어림한 <b>참고</b>예요. 마지막 판단은 변호사에게 맡기세요.</p>
      <SearchField value={q} onChange={(v) => { setQ(v); setShown(PAGE); }} placeholder="이름, 전화" />
      <FilterChips<DebtFilter> label="시효로 거르기" value={filter} onChange={(v) => { setFilter(v); setShown(PAGE); }} options={DEBT_FILTERS.map((f) => ({ ...f, count: counts[f.value] }))} />
      {error ? <div role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{(error as Error).message}<Button variant="link" onClick={() => void refetch()}>다시 불러오기</Button></div>
        : !data ? <Skeleton className="h-64 rounded-2xl" />
        : !list.length ? <p className="py-10 text-center text-sm text-muted-foreground">{q ? "찾는 고객이 없어요." : filter === "all" ? "받을 돈이 남은 고객이 없어요." : "여기에 드는 고객이 없어요."}</p>
        : <ul className="divide-y rounded-2xl border bg-card">{list.slice(0, shown).map((r) => (
            <li key={r.id}><button type="button" onClick={() => go(r.id)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40">
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{r.name}</span><span className="shrink-0 font-bold tabular-nums">{wonText(r.owed)}</span></span>
                <span className="flex flex-wrap items-center gap-1.5">{badges(r, data.today).map((b) => <span key={b.text} className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", b.tone)}>{b.text}</span>)}<span className="text-[13px] text-muted-foreground">{doing(r)}</span></span>
              </span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /></button></li>
          ))}</ul>}
      {list.length > shown && <ShowMore shown={shown} total={list.length} onMore={() => setShown((n) => n + PAGE)} />}
      {open && <DebtDialog key={open} customerId={open} onClose={() => go(null)} />}
    </div>
  );
}
