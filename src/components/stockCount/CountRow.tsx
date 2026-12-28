import { memo } from "react";
import { Check, ChevronRight, MapPin, Pencil, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Save } from "@/lib/countStore";
import { entryText, homeOf, isChange, ro, spotKey, type CountEntry, type CountPart, type PlanItem } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { clock, n } from "./countData";

export type RowDo = {
  ok: (p: CountPart, spot: string, el: HTMLElement | null) => void;
  fix: (p: CountPart, spot: string, what: "qty" | "loc") => void;
  none: (p: CountPart, spot: string, el: HTMLElement | null) => void;
  retry: () => void;
  goto: (code: string) => void;
};

function Tag({ children, tone }: { children: React.ReactNode; tone: "amber" | "sky" }) {
  return <span className={cn("inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold", tone === "amber" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-sky-500/15 text-sky-700 dark:text-sky-300")}>{children}</span>;
}

/** 부품 한 줄. 안 센 것은 크게, 센 것은 얇게. */
export const CountRow = memo(function CountRow({ part: p, role, spot, entry: e, pending, mine, hold, wait, canCount, hit, act }: {
  part: CountPart; role: PlanItem["role"]; spot: string; entry: CountEntry | undefined; pending: Save["state"] | undefined; mine: boolean; hold: number; wait: number; canCount: boolean; /** 찾아서 온 줄 */ hit: boolean; act: RowDo;
}) {
  const home = homeOf(p);
  if (role !== "home") return (
    <li className="flex items-center gap-2 border-b px-4 py-2.5 text-sm text-muted-foreground last:border-0" data-code={p.code}>
      <span className="min-w-0 flex-1"><b className="font-semibold">{p.code}</b> <span className="break-keep">{p.name}</span>
        <span className="block text-xs">{role === "moved" ? (home ? `${ro(home)} 옮겼어요` : "위치를 지웠어요") : `여기에도 있어요. ${home}에서 한꺼번에 세요 (전산 ${n(p.qty)}개)`}</span></span>
      <Button variant="ghost" size="sm" className="h-10 shrink-0 gap-0.5 px-2 text-xs" onClick={() => act.goto(p.code)}>{home ?? "보기"}<ChevronRight className="h-4 w-4" /></Button>
    </li>
  );
  if (e || pending) {
    const fixed = e ? entryText(e) : null, changed = !!e && isChange(e);
    const stuck = pending === "failed";
    return (
      <li className={cn("border-b last:border-0", hit && "bg-primary/10")} data-code={p.code}>
        <div className="flex items-center">
          <button type="button" disabled={!canCount || !!pending} onClick={() => act.fix(p, spot, "qty")} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", stuck ? "bg-destructive/15 text-destructive" : changed ? "bg-amber-500/20 text-amber-700 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}><Check className="h-4 w-4" strokeWidth={3} /></span>
            <span className="min-w-0 flex-1 text-sm leading-tight">
              <span className="block truncate"><b className="font-semibold">{p.code}</b> <span className="text-muted-foreground">{p.name}</span></span>
              <span className={cn("block truncate text-xs", changed ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                {fixed ?? `${n(p.qty)}개`}{e?.memo && ` · ${e.memo}`}
                {e && !pending && <span className="font-normal text-muted-foreground"> · {mine ? "" : `${e.who ?? "다른 사람"} `}{clock(e.at)}</span>}
                {pending && !stuck && <span className="font-normal text-muted-foreground"> · {pending === "sending" ? "저장 중" : "저장 기다림"}</span>}
              </span>
            </span>
          </button>
          {stuck && <Button variant="outline" size="sm" className="mr-3 h-10 shrink-0 gap-1 border-destructive/40 text-destructive" onClick={act.retry}><RotateCw className="h-4 w-4" />저장 안 됨 · 다시</Button>}
        </div>
      </li>
    );
  }
  const lost = !home, minus = p.qty < 0;
  const second = p.main && p.sub && spotKey(p.main) !== spotKey(p.sub) ? p.sub : null;
  return (
    <li className={cn("space-y-2.5 border-b px-4 py-3.5 last:border-0", hit && "bg-primary/10")} data-code={p.code} data-todo>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-all text-xl font-bold leading-tight tracking-tight tabular-nums">{p.code}</p>
          <p className="mt-0.5 line-clamp-2 break-keep text-[15px] leading-snug text-muted-foreground">{p.name || "이름 없음"}</p>
        </div>
        <button type="button" disabled={!canCount} onClick={() => act.fix(p, spot, "loc")} aria-label={`위치 ${home ?? "없음"} 고치기`}
          className={cn("inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border px-3 text-base font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", lost ? "border-dashed text-muted-foreground" : "bg-card")}>
          <MapPin className="h-4 w-4 opacity-60" />{home ?? "위치 없음"}
        </button>
      </div>
      {(second || hold > 0 || wait > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {second && <Tag tone="sky">{second}에도 있어요 · 합쳐서 세요</Tag>}
          {hold > 0 && <Tag tone="amber">빼놓음 {n(hold)}개 (수량에 들어 있음)</Tag>}
          {wait > 0 && <Tag tone="amber">입고 대기 {n(wait)}개 (수량에 아직 없음)</Tag>}
        </div>
      )}
      <div className="flex items-stretch gap-2">
        <button type="button" disabled={!canCount} onClick={() => act.fix(p, spot, "qty")} aria-label={`전산 수량 ${p.qty}개, 고치기`}
          className="flex h-14 min-w-[6.75rem] items-center justify-center gap-1.5 rounded-xl border-2 bg-card px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className={cn("text-[26px] font-bold leading-none tabular-nums", minus && "text-destructive")}>{n(p.qty)}</span><span className="text-sm text-muted-foreground">개</span>
          {canCount && <Pencil className="h-3.5 w-3.5 text-muted-foreground" />}
        </button>
        {!canCount ? null : lost ? (
          <>
            <Button variant="outline" className="h-14 shrink-0 rounded-xl px-4 text-base font-bold" onClick={(ev) => act.none(p, spot, ev.currentTarget)}>없어요</Button>
            <Button className="h-14 min-w-0 flex-1 rounded-xl text-lg font-bold" data-go onClick={() => act.fix(p, spot, "loc")}>찾았어요</Button>
          </>
        ) : minus ? <Button className="h-14 min-w-0 flex-1 rounded-xl text-base font-bold" data-go onClick={() => act.fix(p, spot, "qty")}>몇 개인지 적기</Button>
          : <Button className="h-14 min-w-0 flex-1 gap-1.5 rounded-xl text-lg font-bold" data-go onClick={(ev) => act.ok(p, spot, ev.currentTarget)}><Check className="h-6 w-6" strokeWidth={3} />{p.qty === 0 ? "0개 맞아요" : "맞아요"}</Button>}
      </div>
    </li>
  );
});
