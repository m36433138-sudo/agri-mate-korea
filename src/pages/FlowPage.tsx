import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, ChevronRight, Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { Panel } from "@/components/dashboard/Panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FlowDots, FlowSteps } from "@/components/flow/FlowSteps";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { useFlowActions, useFlowBoard, useFlowRun } from "@/hooks/useFlow";
import { dueText, flowOf, runPath, type FlowBoardKind, type FlowSuggest } from "@/lib/flows";
import { openGuide } from "@/lib/guideBus";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";

/** 「순서대로 하기」: /flow 목록, /flow/<업무> 그 업무가 맨 위, /flow/run/<id> 순서 하나 */
export default function FlowPage() {
  const { key, id } = useParams();
  return id ? <Run id={id} /> : <Board first={key} />;
}

function Due({ on }: { on: string | null | undefined }) {
  const t = dueText(on, todayKst());
  if (!t) return null;
  return <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", t.endsWith("지남") ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-muted text-muted-foreground")}>{t}</span>;
}

function Board({ first }: { first?: string }) {
  const navigate = useNavigate();
  const { data, isLoading, error } = useFlowBoard();
  const { open } = useFlowActions();
  const start = (k: FlowBoardKind, s: FlowSuggest) => open.mutate({ flow: k.key, subject: s.subject, title: s.title, company: s.company, due: s.due_on },
    { onSuccess: (run) => navigate(runPath(run)), onError: (e) => toast.error((e as Error).message) });
  const kinds = [...(data ?? [])].filter((k) => flowOf(k.key)).sort((a, b) => Number(b.key === first) - Number(a.key === first));
  return (
    <div className="space-y-4">
      <PageHeader title="순서대로 하기" sub="위에서부터 하나씩 누르면 끝나요. 하다가 나가도 멈춘 데서 이어져요" />
      {error ? <p className="text-sm text-destructive">{(error as Error).message}</p>
        : isLoading ? <Skeleton className="h-48 rounded-3xl" />
        : !kinds.length ? <p className="py-10 text-center text-sm text-muted-foreground">맡은 순서가 아직 없어요. 필요한 권한은 관리자에게 물어봐 주세요.</p> : (
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
          {kinds.map((k) => (
            <Panel key={k.key} title={k.title}>
              <p className="px-3 pb-2 text-[13px] text-muted-foreground">{flowOf(k.key)!.hint}</p>
              {k.runs.map((r) => (
                <button key={r.id} type="button" onClick={() => navigate(runPath(r.id))} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]">
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{r.title}</span><span className="block text-[13px] text-muted-foreground">{r.total}개 중 {r.done}개 끝</span></span>
                  <Due on={r.due_on} /><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
              {k.can && k.suggest.map((s) => (
                <button key={`${s.subject}|${s.company ?? ""}`} type="button" disabled={open.isPending} onClick={() => start(k, s)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]">
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{s.title}</span></span>
                  <Due on={s.due_on} />
                  <span className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground">{open.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}시작</span>
                </button>
              ))}
              {!k.runs.length && !(k.can && k.suggest.length) && <p className="px-3 py-4 text-sm text-muted-foreground">지금 할 것이 없어요.{k.last ? ` 마지막으로 끝낸 것: ${k.last.title}` : ""}</p>}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}

function Run({ id }: { id: string }) {
  const navigate = useNavigate();
  const { data: run, isLoading, error } = useFlowRun(id);
  const { cancel } = useFlowActions(id);
  const [stopping, setStopping] = useState(false);
  const flow = flowOf(run?.flow);
  if (error) return <div className="space-y-4"><PageHeader title="순서대로 하기" /><p className="text-sm text-destructive">{(error as Error).message}</p><Button variant="outline" className="h-11 rounded-xl" onClick={() => navigate("/flow")}>목록으로</Button></div>;
  if (isLoading || !run) return <Skeleton className="h-72 rounded-3xl" />;
  if (!flow) return <p className="text-sm text-muted-foreground">새로 생긴 순서예요. 화면을 새로고침해 주세요.</p>;
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-help-private={flow.private || undefined}>
      <PageHeader title={run.title} sub={flow.hint} actions={
        <MoreMenu className="w-11" actions={[
          flow.guide && { label: "처음이면 설명 보기", onSelect: () => openGuide(flow.guide!) },
          { label: "다른 순서 보기", to: "/flow" },
          run.can && run.status === "doing" && { label: "잘못 열었어요 (그만두기)", onSelect: () => setStopping(true) },
        ]} />} />
      <div className="flex flex-wrap items-center gap-3"><FlowDots run={run} /><Due on={run.status === "doing" ? run.due_on : null} /></div>
      {run.status === "done" && (
        <div className="flex items-center gap-3 rounded-3xl border border-emerald-500/30 bg-emerald-500/5 p-5">
          <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1"><p className="text-lg font-bold">다 끝났어요</p><p className="text-sm text-muted-foreground">고칠 것이 생기면 아래에서 그 단계를 눌러 풀어 주세요.</p></div>
        </div>
      )}
      <FlowSteps flow={flow} run={run} />
      {stopping && <ReasonDialog title="이 순서를 그만둘까요?" hint="기록은 남고, 같은 일을 다시 시작할 수 있어요. 이미 저장한 자료는 그대로예요." label="그만두는 이유" button="그만두기" busy={cancel.isPending} onClose={() => setStopping(false)}
        onSubmit={(r) => cancel.mutate(r, { onSuccess: () => { toast.success("그만뒀어요"); navigate("/flow"); }, onError: (e) => toast.error((e as Error).message) })} />}
    </div>
  );
}
