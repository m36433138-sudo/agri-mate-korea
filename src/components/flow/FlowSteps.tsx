import { Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Check, ChevronDown, Circle, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useFlowActions } from "@/hooks/useFlow";
import { isHint } from "@/lib/callRpc";
import { canUndo, doneBy, stepOf, withBack, type Flow, type FlowRun, type FlowStep, type FlowStepRow } from "@/lib/flows";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { ReasonDialog } from "./ReasonDialog";
import { FLOW_PARTS, type FlowParts } from "./parts";

/** 위쪽 진행 점: 끝난 것은 채우고 지금 것은 크게 */
export function FlowDots({ run }: { run: FlowRun }) {
  return (
    <div className="flex items-center gap-1.5" role="img" aria-label={`${run.total}개 중 ${run.done}개 끝`}>
      {run.steps.map((s) => (
        <span key={s.key} className={cn("h-2 rounded-full transition-all", s.state === "done" ? "w-2 bg-emerald-500" : s.key === run.now ? "w-6 bg-primary" : "w-2 bg-foreground/15")} />
      ))}
      <span className="ml-1.5 text-[13px] font-medium tabular-nums text-muted-foreground">{run.total}개 중 {run.done}개 끝</span>
    </div>
  );
}

function DoneRow({ n, step, row, run }: { n: number; step: FlowStep; row: FlowStepRow; run: FlowRun }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const { undo } = useFlowActions(run.id);
  return (
    <li className="border-b border-border/60 last:border-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-12 w-full items-center gap-3 py-2.5 text-left">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"><Check className="h-4 w-4" aria-label="끝남" /></span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{n}. {step.title}</span>
        <span className="shrink-0 text-[13px] text-muted-foreground">{doneBy(row)}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="space-y-2 pb-3 pl-10 text-sm text-muted-foreground">
          <p>{step.ready(row.facts)}</p>
          {row.mark?.note && <p>적어 둔 말: {row.mark.note}</p>}
          <p>{step.undo}</p>
          {canUndo(run, row) && <Button variant="outline" size="sm" className="h-10 gap-1.5 rounded-xl" onClick={() => setAsking(true)}><RotateCcw className="h-4 w-4" />확인 풀기</Button>}
        </div>
      )}
      {asking && (
        <ReasonDialog title={`「${step.title}」 확인을 풀까요?`} hint="푼 사람과 이유가 기록에 남아요." label="푸는 이유" button="확인 풀기" busy={undo.isPending}
          onClose={() => setAsking(false)}
          onSubmit={(reason) => undo.mutate({ step: row.key, reason }, { onSuccess: () => { setAsking(false); setOpen(false); toast.success("다시 볼 수 있게 풀었어요"); }, onError: (e) => toast.error((e as Error).message) })} />
      )}
    </li>
  );
}

/** 지금 할 단계 하나: 채워 둔 것 → 볼 것 하나 → 큰 버튼 하나 */
function NowCard({ n, step, row, run, parts }: { n: number; step: FlowStep; row: FlowStepRow; run: FlowRun; parts: FlowParts | null }) {
  const act = useFlowActions(run.id);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [on, setOn] = useState(todayKst());
  const [note, setNote] = useState("");
  const blocked = row.state === "blocked";
  const Action = parts?.action?.[row.key];
  const Detail = parts?.detail?.[row.key];
  const goUrl = step.go ? withBack(step.go.url, run) : null;
  const say = (e: unknown) => toast.error(isHint(e, "flow_changed") ? "보는 사이에 숫자가 바뀌었어요. 다시 보고 눌러 주세요" : (e as Error).message);
  const press = () => {
    if (blocked) { toast.error(row.blocked[0]?.text ?? "아직 할 수 없어요"); return; }
    if (row.kind === "action") { setOpen(true); return; }
    act.mark.mutate({ step: row.key, hash: row.hash, mark: row.kind === "outside" ? "outside" : "confirm", note: note.trim() || undefined, on: row.kind === "outside" ? on : undefined }, { onError: say });
  };
  // 저절로 끝나는 단계는 큰 버튼이 곧 「정리하러 가기」
  const isGo = row.kind === "auto" || (row.kind === "action" && !Action);
  return (
    <li className="py-3">
      <section aria-current="step" className="rounded-3xl border border-primary/40 bg-card p-5 card-shadow">
        <h2 className="flex items-center gap-2.5 text-xl font-bold">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-base text-primary-foreground">{n}</span>{step.title}
        </h2>
        {row.state === "stale" && <p className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">확인한 뒤에 숫자가 바뀌었어요. 다시 봐 주세요.</p>}
        <p className="mt-3 text-[17px] font-semibold leading-relaxed [word-break:keep-all]">{step.ready(row.facts)}</p>
        {step.ask && !blocked && <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">{step.ask}</p>}
        {row.warn.map((w) => <Reason key={w.text} r={w} run={run} />)}
        {blocked && row.blocked.map((b) => <Reason key={b.text} r={b} run={run} strong />)}
        {row.kind === "outside" && !blocked && (
          <div className="mt-4 grid gap-3 sm:grid-cols-[11rem_1fr]">
            <label className="text-sm font-medium">{step.dateLabel ?? "한 날"}<Input type="date" value={on} max={todayKst()} onChange={(e) => setOn(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
            <label className="text-sm font-medium">메모 (안 적어도 돼요)<Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1">
          {goUrl && !isGo && <Link to={goUrl} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary hover:underline">{step.go!.label} <ArrowUpRight className="h-4 w-4" /></Link>}
          {Detail && <button type="button" onClick={() => setDetail((v) => !v)} aria-expanded={detail} className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">자세히 {detail ? "접기" : "보기"} <ChevronDown className={cn("h-4 w-4 transition-transform", detail && "rotate-180")} /></button>}
          {step.canSkip && run.can && !blocked && <button type="button" onClick={() => setSkipping(true)} className="min-h-10 text-sm text-muted-foreground underline-offset-4 hover:underline">이번에는 건너뛰기</button>}
        </div>
        {detail && Detail && <div className="mt-2 min-w-0 border-t pt-3"><Suspense fallback={<Skeleton className="h-24 rounded-xl" />}><Detail run={run} row={row} onDone={act.reload} onClose={() => setDetail(false)} /></Suspense></div>}
        {/* 휴대폰은 엄지 닿는 아래에 붙여 둔다 */}
        <div className="mt-4 max-md:sticky max-md:bottom-[calc(var(--sab)+4.5rem)]">
          {isGo && goUrl ? (
            <Button asChild className="h-[52px] w-full rounded-2xl text-base font-bold"><Link to={goUrl}>{step.button}</Link></Button>
          ) : (
            <Button onClick={press} aria-disabled={blocked || !run.can} disabled={act.mark.isPending || !run.can} className={cn("h-[52px] w-full rounded-2xl text-base font-bold", blocked && "opacity-50")}>
              {act.mark.isPending && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}{step.button}
            </Button>
          )}
          {!run.can && <p className="mt-2 text-center text-sm text-muted-foreground">볼 수만 있어요. 누르는 권한은 관리자에게 켜 달라고 해 주세요.</p>}
        </div>
      </section>
      {open && Action && <Suspense fallback={null}><Action run={run} row={row} onClose={() => setOpen(false)} onDone={() => { setOpen(false); act.reload(); }} /></Suspense>}
      {skipping && (
        <ReasonDialog title={`「${step.title}」 단계를 건너뛸까요?`} hint="나중에 확인을 풀고 다시 할 수 있어요." label="건너뛰는 이유" button="건너뛰기" busy={act.mark.isPending} onClose={() => setSkipping(false)}
          onSubmit={(reason) => act.mark.mutate({ step: row.key, hash: row.hash, mark: "skip", note: reason }, { onSuccess: () => setSkipping(false), onError: say })} />
      )}
    </li>
  );
}

function Reason({ r, run, strong }: { r: { text: string; url?: string | null }; run: FlowRun; strong?: boolean }) {
  return (
    <p className={cn("mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-sm", strong ? "bg-amber-500/10 text-amber-800 dark:text-amber-200" : "bg-muted/60 text-muted-foreground")}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{r.text}{r.url && <> <Link to={withBack(r.url, run)} className="font-semibold underline underline-offset-4">그 화면으로 가기</Link></>}</span>
    </p>
  );
}

export function FlowSteps({ flow, run }: { flow: Flow; run: FlowRun }) {
  const [parts, setParts] = useState<FlowParts | null>(null);
  useEffect(() => {
    let alive = true;
    void FLOW_PARTS[flow.key]?.().then((m) => { if (alive) setParts(m.default); }, () => { /* 다시 열면 또 받는다 */ });
    return () => { alive = false; };
  }, [flow.key]);
  return (
    <ol>
      {run.steps.map((row, i) => {
        const step = stepOf(flow, row.key);
        if (!step) return null;
        if (row.state === "done") return <DoneRow key={row.key} n={i + 1} step={step} row={row} run={run} />;
        if (row.key === run.now) return <NowCard key={row.key} n={i + 1} step={step} row={row} run={run} parts={parts} />;
        return (
          <li key={row.key} className="flex min-h-12 items-center gap-3 border-b border-border/60 py-2.5 text-muted-foreground last:border-0">
            <Circle className="ml-0.5 h-6 w-6 shrink-0 opacity-40" aria-label="차례 기다림" /><span className="text-[15px]">{i + 1}. {step.title}</span>
          </li>
        );
      })}
    </ol>
  );
}
