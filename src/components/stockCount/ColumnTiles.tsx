import { useState } from "react";
import { ArrowRight, Check, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterChips, SearchField } from "@/components/page/PageParts";
import type { CountStore } from "@/lib/countStore";
import { findParts, homeOf, leftOf, nextColumn, ownersOf, type PlanColumn } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { colName } from "./CountRun";
import { n } from "./countData";

type Show = "all" | "mine" | "left";

/** 세기 첫 화면: 이어서 세기 + 열 타일 */
export function ColumnTiles({ store, plan, mine, canCount, onOpen }: { store: CountStore; plan: PlanColumn[]; mine: string[] | null; canCount: boolean; onOpen: (col: string, code?: string) => void }) {
  const [show, setShow] = useState<Show>(mine ? "mine" : "all");
  const [text, setText] = useState("");
  const info = store.info!, me = info.me;
  const uploaded = new Set(info.files.filter((f) => f.uploaded_at).flatMap((f) => f.columns)), drift = new Set(info.drift);
  const rows = plan.map((c) => ({ c, left: leftOf(c.codes, store.done), drift: drift.size ? c.codes.filter((x) => drift.has(x)).length : 0 }));
  const seen = rows.filter((r) => (show === "mine" ? mine?.includes(r.c.key) : show === "left" ? r.left > 0 : true));
  // 이어서: 내가 마지막으로 센 열이 남았으면 그 열, 아니면 다음 열
  let last: { col: string; at: string } | null = null;
  for (const c of plan) for (const code of c.codes) { const e = store.latest.get(code); if (e && e.userId === me && (!last || e.at > last.at)) last = { col: c.key, at: e.at }; }
  const lastCol = plan.find((c) => c.key === last?.col);
  const go = lastCol && leftOf(lastCol.codes, store.done) > 0 ? lastCol : nextColumn(plan, last?.col ?? null, store.done, mine);
  const hits = text.trim().length > 1 ? findParts(store.parts.values(), text, 12) : null;
  return (
    <div className="space-y-3">
      {canCount && go && (
        <Button className="h-16 w-full justify-between rounded-2xl px-5 text-lg font-bold" onClick={() => onOpen(go.key)}>
          <span>{last ? "이어서 세기" : "세기 시작"} · {colName(go.key)}</span><span className="flex items-center gap-1.5 text-base font-semibold">{n(leftOf(go.codes, store.done))}개<ArrowRight className="h-5 w-5" /></span>
        </Button>
      )}
      <SearchField value={text} onChange={setText} placeholder="품번 뒷자리나 이름으로 바로 찾기" />
      {hits ? (
        <ul className="divide-y rounded-2xl border bg-card">
          {hits.map((p) => (
            <li key={p.code}><button type="button" className="flex min-h-14 w-full items-center gap-2 px-4 py-2 text-left" disabled={!plan.some((c) => c.codes.includes(p.code))} onClick={() => onOpen(plan.find((c) => c.codes.includes(p.code))!.key, p.code)}>
              <span className="min-w-0 flex-1"><b className="block truncate">{p.code}</b><span className="block truncate text-sm text-muted-foreground">{p.name}</span></span>
              <span className="shrink-0 text-right text-sm"><b>{homeOf(p) ?? "위치 없음"}</b><span className="block text-muted-foreground">{n(p.qty)}개{store.done(p.code) && " · 셌음"}</span></span>
            </button></li>
          ))}
          {hits.length === 0 && <li className="p-5 text-center text-sm text-muted-foreground">이 창고 재고에 없는 번호예요. 열을 열고 「목록에 없어요」로 넣을 수 있어요.</li>}
        </ul>
      ) : (
        <>
          <FilterChips<Show> label="열 거르기" value={show} onChange={setShow} options={[
            ...(mine ? [{ value: "mine" as const, label: "내 열", count: mine.filter((k) => plan.some((c) => c.key === k)).length }] : []),
            { value: "all" as const, label: "전체 열", count: rows.length }, { value: "left" as const, label: "남은 열", count: rows.filter((r) => r.left > 0).length },
          ]} />
          {seen.length === 0 && <p className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">{show === "left" ? "모든 열을 다 셌어요" : "셀 부품이 있는 열이 없어요"}</p>}
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {seen.map(({ c, left, drift: d }) => {
              const total = c.codes.length, pct = total ? ((total - left) / total) * 100 : 100, owners = ownersOf(info.count.people, c.key);
              return (
                <li key={c.key}>
                  <button type="button" onClick={() => onOpen(c.key)} aria-label={`${colName(c.key)}, ${left ? `${left}개 남음` : "다 셈"}`}
                    className={cn("flex h-full min-h-[92px] w-full flex-col rounded-2xl border bg-card p-3 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", !left && "bg-emerald-500/[0.07]")}>
                    <span className="flex w-full items-start justify-between gap-1"><span className={cn("font-bold leading-none", c.key.length > 3 ? "text-base" : "text-2xl")}>{c.key}</span>{!left && <Check className="h-5 w-5 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />}</span>
                    <span className="mt-1.5 block text-[13px] leading-tight tabular-nums text-muted-foreground">{left ? <><b className="text-foreground">{n(left)}</b>개 남음</> : `${n(total)}개 다 셈`}</span>
                    {owners.length > 0 && <span className="block w-full truncate text-xs text-muted-foreground">{owners.join(", ")}</span>}
                    {uploaded.has(c.key) && <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-sky-700 dark:text-sky-300"><UploadCloud className="h-3.5 w-3.5" />얀마 올림</span>}
                    {d > 0 && <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">뒤에 {n(d)}개 바뀜</span>}
                    <span className="mt-auto block w-full pt-2"><span className="block h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]"><span className={cn("block h-full rounded-full", left ? "bg-primary" : "bg-emerald-500")} style={{ width: `${pct}%` }} /></span></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
