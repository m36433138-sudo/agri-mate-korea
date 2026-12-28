import { useMemo, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FilterChips, ShowMore } from "@/components/page/PageParts";
import type { CountStore } from "@/lib/countStore";
import { todayKst } from "@/lib/kstDate";
import { columnOf, isFixed, leftOf, resultSheet, sumResult, worstFirst, type PlanColumn, type ResultRow } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { colName } from "./CountRun";
import { clock, day, n, saveFile, useCountResult, won } from "./countData";

type Kind = "all" | "qty" | "moved" | "made";
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${n(Math.abs(v))}`;

function Num({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <div className="rounded-2xl border bg-card px-3 py-2.5"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("text-xl font-bold tabular-nums", value > 0 && tone)}>{n(value)}<span className="ml-0.5 text-xs font-medium text-muted-foreground">개</span></p></div>;
}

/** 결과: 얼마나 맞고 틀렸는지, 늘고 준 금액, 많이 틀린 부품 */
export function ResultView({ store, plan }: { store: CountStore; plan: PlanColumn[] }) {
  const { data, isLoading, error, refetch } = useCountResult(store.id, store.changes);
  const [kind, setKind] = useState<Kind>("all"), [shown, setShown] = useState(30), [making, setMaking] = useState(false);
  const sum = useMemo(() => sumResult(data?.rows ?? []), [data]);
  const worst = useMemo(() => worstFirst(data?.rows ?? []), [data]);
  const count = store.info!.count;
  const left = plan.flatMap((c) => c.codes).filter((c) => !store.done(c));
  if (isLoading) return <p className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />결과를 모으는 중…</p>;
  if (error || !data) return <div className="rounded-2xl border bg-card p-6 text-center text-sm">결과를 불러오지 못했어요. {(error as Error)?.message}<Button variant="outline" className="mt-3 h-11 w-full rounded-xl" onClick={() => void refetch()}>다시 불러오기</Button></div>;
  const list = worst.filter((r) => (kind === "qty" ? r.delta !== 0 && !r.made : kind === "moved" ? r.moved : kind === "made" ? r.made : true));

  const excel = async () => {
    setMaking(true);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new(), rows = [...worst, ...data.rows.filter((r) => !isFixed(r))];
      const sheet = XLSX.utils.aoa_to_sheet(resultSheet(rows, left.map((c) => store.parts.get(c)!).filter(Boolean), data.cost));
      sheet["!cols"] = [14, 20, 28, 10, 9, 9, 8, 10, 10, 10, 14].map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(wb, sheet, "부품별");
      const cols = [["열", "부품 수", "센 부품", "안 센 부품"], ...plan.map((c) => { const l = leftOf(c.codes, store.done); return [c.key, c.codes.length, c.codes.length - l, l]; })];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cols), "열별");
      saveFile(new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]), `재고실사_${count.branch}_${todayKst().replace(/-/g, "")}.xlsx`);
    } catch (e) { toast.error("엑셀을 만들지 못했어요", { description: (e as Error).message }); }
    setMaking(false);
  };
  const money = (label: string, up: number, down: number, note?: string) => (
    <div className="flex items-baseline justify-between gap-2 py-2 text-sm"><span className="shrink-0 text-muted-foreground">{label}{note && <span className="block text-xs">{note}</span>}</span>
      <span className="text-right font-semibold tabular-nums"><span className="text-sky-700 dark:text-sky-300">+{label === "개수" ? `${n(up)}개` : won(up)}</span><span className="mx-1.5 text-muted-foreground">/</span><span className="text-destructive">−{label === "개수" ? `${n(down)}개` : won(down)}</span></span></div>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <Num label="맞음" value={sum.same} /><Num label="수량 다름" value={sum.qty} tone="text-amber-700 dark:text-amber-300" /><Num label="위치 다름" value={sum.moved} tone="text-amber-700 dark:text-amber-300" />
        <Num label="새로 찾음" value={sum.made} tone="text-sky-700 dark:text-sky-300" /><Num label="안 셈" value={left.length} tone="text-destructive" />
      </div>
      {(sum.up > 0 || sum.down > 0) && (
        <div className="divide-y rounded-2xl border bg-card px-4 py-1">
          {money("개수", sum.up, sum.down)}{money("판매가로", sum.upAmount, sum.downAmount)}
          {data.cost && money("원가로", sum.upCost, sum.downCost, sum.noCost ? `원가 모르는 ${n(sum.noCost)}개 빼고` : undefined)}
        </div>
      )}
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 text-base font-bold">고친 부품 <span className="font-normal text-muted-foreground">많이 틀린 것부터</span></h3>
        <Button variant="outline" className="h-11 shrink-0 gap-1.5 rounded-xl" disabled={making || !data.rows.length} onClick={() => void excel()}>{making ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}엑셀</Button>
      </div>
      {worst.length > 0 && <FilterChips<Kind> label="고친 부품 거르기" value={kind} onChange={(v) => { setKind(v); setShown(30); }} options={[{ value: "all", label: "모두", count: worst.length }, { value: "qty", label: "수량 다름", count: sum.qty }, { value: "moved", label: "위치 다름", count: sum.moved }, { value: "made", label: "새로 찾음", count: sum.made }]} />}
      {list.length === 0 ? <p className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">{data.rows.length ? "여기에 맞는 부품이 없어요" : "아직 센 부품이 없어요"}</p> : (
        <ul className="divide-y rounded-2xl border bg-card">{list.slice(0, shown).map((r) => <Fixed key={r.code} r={r} cost={data.cost} />)}</ul>
      )}
      <ShowMore shown={shown} total={list.length} onMore={() => setShown((s) => s + 100)} />
      <h3 className="pt-1 text-base font-bold">열마다</h3>
      <ul className="grid gap-x-6 rounded-2xl border bg-card px-4 py-1 sm:grid-cols-2">
        {plan.map((c) => {
          const l = leftOf(c.codes, store.done), t = c.codes.length;
          return <li key={c.key} className="flex items-center gap-3 border-b py-2 text-sm last:border-0"><b className="w-16 shrink-0 truncate">{colName(c.key)}</b><span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/[0.08]"><span className={cn("block h-full", l ? "bg-primary" : "bg-emerald-500")} style={{ width: `${t ? ((t - l) / t) * 100 : 100}%` }} /></span><span className="w-24 shrink-0 text-right tabular-nums text-muted-foreground">{n(t - l)} / {n(t)}</span></li>;
        })}
      </ul>
    </div>
  );
}

function Fixed({ r, cost }: { r: ResultRow; cost: boolean }) {
  const kst = new Date(Date.parse(r.at) + 9 * 3600_000).toISOString();
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate text-base font-semibold">{r.code}</p>
        <p className="truncate text-muted-foreground">{r.name}</p>
        {r.moved && <p className="font-medium">{r.from ?? "위치 없음"} → {r.to ?? "위치 없음"}{(r.subFrom ?? "") !== (r.subTo ?? "") && ` · 둘째 ${r.subTo ?? "지움"}`}</p>}
        <p className="text-xs text-muted-foreground">{r.moved ? "" : `${columnOf(r.to) === "위치 없음" ? "위치 없음" : r.to} · `}{r.who} {day(kst.slice(0, 10))} {clock(r.at)}{r.memo && ` · ${r.memo}`}</p>
      </div>
      <div className="shrink-0 text-right text-sm tabular-nums">
        <p className="text-base font-bold">{r.made ? `새 줄 ${n(r.counted)}개` : r.delta ? `${n(r.system)} → ${n(r.counted)}개` : `${n(r.counted)}개`}</p>
        {r.delta !== 0 && <p className={cn("font-semibold", r.delta > 0 ? "text-sky-700 dark:text-sky-300" : "text-destructive")}>{signed(r.delta)}개{r.price > 0 && ` · ${signed(r.delta * r.price)}원`}</p>}
        {cost && r.delta !== 0 && r.cost != null && <p className="text-xs text-muted-foreground">원가 {signed(r.delta * r.cost)}원</p>}
      </div>
    </li>
  );
}
