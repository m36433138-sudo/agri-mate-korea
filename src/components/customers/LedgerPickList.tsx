import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { carryAsk, moveItemTitle, type CarryAct, type MoveItem } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const RECENT_DAYS = 40;

/** 원장 거래 고르기 (옮기기·지우기 창이 같이 쓴다): 날짜별 묶음, 못 고르는 줄은 까닭을 보여 준다 */
export function LedgerPickList({ items, picked, onFlip, loading, empty }: {
  items: MoveItem[]; picked: Set<string>; onFlip: (ids: string[], on: boolean) => void; loading: boolean; empty: string;
}) {
  const [days, setDays] = useState(RECENT_DAYS);
  const byDay = useMemo(() => {
    const m = new Map<string, MoveItem[]>();
    for (const i of items) m.set(i.date, [...(m.get(i.date) ?? []), i]);
    return [...m.entries()];
  }, [items]);
  if (loading) return <Skeleton className="h-32 rounded-2xl" />;
  if (!byDay.length) return <p className="rounded-2xl border p-4 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <ul className="rounded-2xl border divide-y overflow-hidden">
        {byDay.slice(0, days).map(([d, list]) => {
          const free = list.filter((i) => !i.blocked).map((i) => i.id);
          return (
            <li key={d} className="p-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <Checkbox checked={free.length > 0 && free.every((i) => picked.has(i))} disabled={!free.length} onCheckedChange={(v) => onFlip(free, !!v)} aria-label={`${d} 모두 고르기`} />
                <span className="font-semibold tabular-nums text-sm">{d}</span>
              </label>
              <ul className="mt-1.5 space-y-0.5 pl-6">
                {list.map((i) => (
                  <li key={i.id}>
                    <label className={cn("flex items-start gap-2 rounded-lg px-1.5 py-1 text-sm", i.blocked ? "text-muted-foreground" : "cursor-pointer hover:bg-muted/50")}>
                      <Checkbox className="mt-0.5" checked={picked.has(i.id)} disabled={!!i.blocked} onCheckedChange={(v) => onFlip([i.id], !!v)} />
                      <span className="min-w-0 flex-1 break-words">{moveItemTitle(i)}
                        {i.blocked && <span className="block text-[11px]">{i.blocked}</span>}
                      </span>
                      {i.lines.some((l) => l.total || l.paid || l.discount) && <span className={cn("shrink-0 tabular-nums font-medium", i.amount < 0 && "text-sky-700 dark:text-sky-300")}>{signedWon(i.amount)}</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      {byDay.length > days && <Button variant="outline" size="sm" className="w-full" onClick={() => setDays((n) => n + RECENT_DAYS)}>지난 거래 더 보기</Button>}
    </>
  );
}

export type MjState = "auto" | "done" | "not_done";
/** 천년경영에서도 이미 했는지 이월만으로 알 수 없을 때 묻는다 (옮기기·고치기·지우기 공통) */
export function CarryAsk({ act, ask, state, onState }: { act: CarryAct; ask?: boolean; state: MjState; onState: (s: MjState) => void }) {
  if (!ask && state === "auto") return null;
  const t = carryAsk(act);
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
      <p className="text-amber-800 dark:text-amber-200">{t.question}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={state === "done" ? "default" : "outline"} onClick={() => onState("done")}>{t.yes}</Button>
        <Button size="sm" variant={state === "not_done" ? "default" : "outline"} onClick={() => onState("not_done")}>아니요, 아직이에요</Button>
      </div>
    </div>
  );
}

export function BalanceLine({ name, before, after }: { name: string; before: number; after: number }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="min-w-0 break-words font-semibold">{name}</span>
      <span className="ml-auto flex items-center gap-1.5 tabular-nums">
        <span className="text-muted-foreground">{signedWon(before)}</span><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
        <b className={cn(after < 0 && "text-sky-700 dark:text-sky-300")}>{signedWon(after)}</b>
      </span>
    </p>
  );
}
