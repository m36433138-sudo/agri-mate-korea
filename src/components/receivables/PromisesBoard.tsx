import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/page/PageParts";
import { PromiseDialog } from "@/components/receivables/PromiseDialog";
import { PromiseRowItem } from "@/components/receivables/PromiseRowItem";
import { kstToday, usePromises } from "@/components/receivables/receivableData";
import { monthSummary } from "@/lib/promises";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
};
type Show = "all" | "todo" | "missed";

/** 「입금 약속」 탭: 그 달에 누가 언제 얼마 주기로 했는지, 받은 돈·남은 돈, 지난달까지 못 받은 약속 */
export function PromisesBoard() {
  const today = kstToday();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [show, setShow] = useState<Show>("all");
  const [adding, setAdding] = useState(false);
  const { data, isLoading, error } = usePromises();
  const views = useMemo(() => data?.views ?? [], [data]);
  const sum = monthSummary(views, ym);
  const inMonth = views.filter((v) => v.promised_on.startsWith(ym) && v.status !== "cancelled")
    .filter((v) => show === "all" || (show === "todo" ? v.received < v.amount && v.status === "open" : v.state === "missed" || v.state === "partial"))
    .sort((a, b) => a.promised_on.localeCompare(b.promised_on));
  const behind = views.filter((v) => v.promised_on < `${ym}-01` && v.status === "open" && v.received < v.amount)
    .sort((a, b) => a.promised_on.localeCompare(b.promised_on));
  const [y, m] = ym.split("-").map(Number);

  if (error) return <p className="text-sm text-destructive">입금 약속을 불러오지 못했어요: {(error as Error).message}</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-11 w-11 rounded-xl" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="지난달"><ChevronLeft className="h-4 w-4" /></Button>
          <p className="w-32 text-center text-lg font-extrabold tabular-nums">{y}년 {m}월</p>
          <Button size="icon" variant="outline" className="h-11 w-11 rounded-xl" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="다음 달"><ChevronRight className="h-4 w-4" /></Button>
        </div>
        {ym !== today.slice(0, 7) && <Button variant="ghost" className="h-11" onClick={() => setYm(today.slice(0, 7))}>이번 달</Button>}
        <Button className="h-11 rounded-full px-5 ml-auto gap-1" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />약속 적기</Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          ["받기로 한 돈", won(sum.promised), `약속 ${sum.count}건`, ""],
          ["받은 돈", won(sum.received), sum.promised ? `${Math.round((sum.received / sum.promised) * 100)}%` : "–", "text-emerald-700 dark:text-emerald-300"],
          ["남은 돈", won(sum.remaining), `예정 ${sum.upcoming}건`, ""],
          ["못 받은 약속", `${sum.missed}건`, "약속일이 지났는데 다 못 받음", sum.missed ? "text-destructive" : ""],
        ].map(([l, v, s, tone]) => (
          <div key={l} className="rounded-3xl border border-border/70 bg-card card-shadow p-4 sm:p-5">
            <p className="text-[13px] sm:text-sm font-medium text-muted-foreground">{l}</p>
            <p className={`mt-2 text-[20px] sm:text-[24px] leading-none font-extrabold tracking-tight tabular-nums ${tone}`}>{isLoading ? "–" : v}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">{s}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground rounded-2xl bg-muted/50 px-4 py-2.5">
        받은 돈은 천년경영 원장 입금{data?.asOf ? `(${data.asOf}까지)` : ""}과 그 뒤 앱에서 기록한 입금으로 계산해요. 천년경영에만 넣은 입금은 원장을 다시 가져와야 보여서, 그전에는 「원장 확인 전」으로 보여요.
      </p>

      <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
        <Segmented<Show> label="약속 거르기" value={show} onChange={setShow}
          options={[{ value: "all", label: "이달 전체" }, { value: "todo", label: "아직 못 받음" }, { value: "missed", label: "약속 어김" }]} />
      </div>

      {isLoading ? <Skeleton className="h-48 rounded-3xl" /> : (
        <ul className="rounded-3xl border border-border/70 bg-card card-shadow divide-y overflow-hidden">
          {inMonth.map((v) => <PromiseRowItem key={v.id} v={v} />)}
          {inMonth.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">{y}년 {m}월에 받기로 한 약속이 없어요</li>}
        </ul>
      )}

      {behind.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-semibold">지난달까지 다 못 받은 약속 {behind.length}건 · {won(behind.reduce((s, v) => s + v.amount - v.received, 0))}</h3>
          <ul className="rounded-3xl border border-destructive/30 bg-card divide-y overflow-hidden">
            {behind.slice(0, 50).map((v) => <PromiseRowItem key={v.id} v={v} />)}
          </ul>
        </section>
      )}
      <PromiseDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
