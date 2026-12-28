import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarClock, CalendarPlus, CheckCheck, ClipboardCheck, History, Loader2, Pencil, RotateCcw, RotateCw, Trash2, Users, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MoreMenu } from "@/components/page/MoreMenu";
import { Segmented } from "@/components/page/PageParts";
import { todayKst } from "@/lib/kstDate";
import type { CountStore } from "@/lib/countStore";
import { columnsText, leftOf, myColumns, periodState, suggestCount, type PlanColumn, type StockCount } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { CloseDialog } from "./CloseDialog";
import { ColumnTiles } from "./ColumnTiles";
import { CountRun } from "./CountRun";
import { PlanDialog } from "./PlanDialog";
import { ResultView } from "./ResultView";
import { YanmarView } from "./YanmarView";
import { day, n, useCountAction, useCountBoard, useCountStore, usePlan } from "./countData";

type Branch = StockCount["branch"];
type View = "count" | "result" | "yanmar";
const KEEP = "stockCount.branch";

/** 부품관리 「재고 실사」: 계획 → 창고에서 세기 → 결과 → 얀마에 올리기 */
export default function StockCountTab() {
  const board = useCountBoard();
  const [params, setParams] = useSearchParams();
  const [planning, setPlanning] = useState<"new" | StockCount | null>(null);
  const [past, setPast] = useState(false);
  const counts = board.data?.counts ?? [], me = board.data?.me ?? null;
  const asked = counts.find((c) => c.id === params.get("count"));
  const [kept, setKept] = useState<Branch | null>(() => { try { const v = localStorage.getItem(KEEP); return v === "장흥" || v === "강진" ? v : null; } catch { return null; } });
  const open = counts.filter((c) => c.status === "open");
  const branch: Branch = asked?.branch ?? kept ?? (open.find((c) => c.people.some((p) => p.user_id === me)) ?? open[0])?.branch ?? "장흥";
  // 그 창고의 진행 중인 실사, 없으면 마지막으로 마친 실사 (마친 뒤에 얀마에 올린다)
  const count = asked ?? counts.find((c) => c.branch === branch && c.status === "open") ?? counts.find((c) => c.branch === branch) ?? null;
  const pick = (b: Branch) => { setKept(b); try { localStorage.setItem(KEEP, b); } catch { /* 이 기기에만 안 남는다 */ } setParams({ tab: "count" }, { replace: true }); };
  const show = (id: string) => { const c = counts.find((x) => x.id === id); if (c) setKept(c.branch); setParams({ tab: "count", count: id }, { replace: true }); };

  if (board.isLoading) return <p className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</p>;
  if (board.error || !board.data) return <div className="rounded-2xl border bg-card p-6 text-center text-sm">재고 실사를 불러오지 못했어요. {(board.error as Error)?.message}<Button variant="outline" className="mt-3 h-11 w-full rounded-xl" onClick={() => void board.refetch()}>다시 불러오기</Button></div>;
  const canRun = board.data.can_run, tip = suggestCount(counts, branch, todayKst()), running = open.some((c) => c.branch === branch);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Segmented<Branch> label="창고" value={branch} onChange={pick} className="flex-1 [&>button]:flex-1 sm:flex-none" options={[{ value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }]} />
        <div className="hidden flex-1 sm:block" />
        <MoreMenu actions={[canRun && !running && { label: "새 실사 시작", icon: CalendarPlus, onSelect: () => setPlanning("new") }, counts.length > 0 && { label: "지난 실사", icon: History, onSelect: () => setPast(true) }]} />
      </div>

      {!running && (tip || !count) && (
        <section className="rounded-2xl border bg-card p-5 text-center">
          <ClipboardCheck className="mx-auto h-9 w-9 text-primary" />
          <h3 className="mt-2 text-lg font-bold">{tip ? "재고 실사할 때가 됐어요" : "지금 하는 재고 실사가 없어요"}</h3>
          <p className="mx-auto mt-1 max-w-sm break-keep text-sm text-muted-foreground">{tip?.last ? `${branch}은 ${tip.last.replace(/-/g, ".")}에 마지막으로 셌어요. 반년에 한 번 맞춰 두면 재고가 어긋나지 않아요.` : `${branch} 창고를 위치대로 돌면서 수량과 위치를 맞춰요. 1년에 두 번이면 충분해요.`}</p>
          {canRun ? <Button className="mt-4 h-14 w-full max-w-sm rounded-2xl text-lg font-bold" onClick={() => setPlanning("new")}>실사 시작</Button> : <p className="mt-3 text-sm text-muted-foreground">시작은 관리자나 「재고 조정」 권한이 있는 사람이 해요.</p>}
        </section>
      )}
      {count && <Running key={count.id} id={count.id} userId={me} brief={count} onEdit={() => setPlanning(count)} />}
      {planning && <PlanDialog count={planning === "new" ? null : planning} branch={branch} busy={open.map((c) => c.branch)} onClose={() => setPlanning(null)} onSaved={(ids) => { const again = planning !== "new"; setPlanning(null); void board.refetch().then(() => { if (!again) setParams({ tab: "count", ...(ids.length === 1 ? { count: ids[0] } : {}) }, { replace: true }); }); }} />}
      {past && <PastDialog counts={counts} onPick={(id) => { setPast(false); show(id); }} onClose={() => setPast(false)} />}
    </div>
  );
}

/** 실사 하나 (진행 중이거나 마친 것) */
function Running({ id, userId, brief, onEdit }: { id: string; userId: string | null; brief: StockCount; onEdit: () => void }) {
  const store = useCountStore(id, userId);
  const { plan, version } = usePlan(store);
  if (!store?.info) return store?.loadError
    ? <div className="rounded-2xl border bg-card p-6 text-center text-sm">부품 목록을 받지 못했어요. {store.loadError}<Button variant="outline" className="mt-3 h-11 w-full rounded-xl" onClick={() => void store.refresh(true)}>다시 받기</Button></div>
    : <p className="flex items-center justify-center gap-2 rounded-2xl border bg-card p-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{brief.branch} 부품을 받는 중…</p>;
  return <Ready store={store} plan={plan} version={version} onEdit={onEdit} />;
}

function Ready({ store, plan, version, onEdit }: { store: CountStore; plan: PlanColumn[]; version: number; onEdit: () => void }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation(), navigate = useNavigate();
  const [closing, setClosing] = useState(false), [jump, setJump] = useState<string | null>(null);
  const act = useCountAction();
  const info = store.info!, count = info.count, closed = count.status === "closed", canRun = info.can_run;
  const order = useMemo(() => plan.map((c) => c.key), [plan]);
  const mine = myColumns(count.people, info.me) ?? null;
  const total = plan.reduce((k, c) => k + c.codes.length, 0), left = plan.reduce((k, c) => k + leftOf(c.codes, store.done), 0), did = total - left;
  const wanted = params.get("view") as View | null;
  const view: View = wanted === "yanmar" && canRun ? "yanmar" : wanted === "result" || wanted === "count" ? wanted : closed ? "result" : "count";
  const period = periodState(count, todayKst());
  const go = (patch: Record<string, string | null>, replace = true) => {
    const next = new URLSearchParams(params);
    next.set("count", count.id);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace, state: replace ? location.state : { inCount: true } });
  };
  const col = plan.find((c) => c.key === params.get("col")) ?? null;
  const openCol = (key: string, code?: string) => { setJump(code ?? null); go({ col: key }, !!col); };
  const closeCol = () => { setJump(null); if ((location.state as { inCount?: boolean } | null)?.inCount) navigate(-1); else go({ col: null }); };
  // 마친 실사를 다시 열거나 계획을 고치면 바로 새로 받는다
  useEffect(() => { void store.refresh(); }, [store, onEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <section className="rounded-2xl border bg-card p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="break-keep text-lg font-bold leading-snug">{count.title}</h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
              <span>{day(count.starts_on)} ~ {day(count.ends_on)}</span>
              {closed ? <b className="text-foreground">마침</b> : <b className={cn(period.tone === "late" ? "text-destructive" : period.tone === "today" ? "text-amber-700 dark:text-amber-300" : "text-foreground")}>{period.text}</b>}
              {count.columns && <span>{columnsText(count.columns, order)}</span>}
            </p>
          </div>
          {canRun && <MoreMenu className="-mr-1 -mt-1" actions={closed ? [{ label: "다시 열기", icon: RotateCcw, onSelect: () => act.mutate({ name: "reopen_stock_count", args: { p_id: count.id }, done: "다시 열었어요. 이어서 셀 수 있어요" }, { onSuccess: () => { go({ view: "count" }); void store.refresh(); } }) }]
            : [{ label: "계획 고치기", icon: Pencil, onSelect: onEdit }, { label: "실사 마치기", icon: CheckCheck, onSelect: () => setClosing(true) }, did === 0 && !info.files.length && { label: "계획 지우기", icon: Trash2, onSelect: () => act.mutate({ name: "delete_stock_count", args: { p_id: count.id }, done: "계획을 지웠어요" }, { onSuccess: () => setParams({ tab: "count" }, { replace: true }) }) }]} />}
        </div>
        <div className="mt-3 flex items-baseline justify-between text-sm"><span><b className="text-2xl tabular-nums">{total ? Math.floor((did / total) * 100) : 100}%</b> <span className="tabular-nums text-muted-foreground">{n(did)} / {n(total)}개</span></span>{left > 0 && <span className="tabular-nums text-muted-foreground">{closed ? "안 셈" : "남음"} <b className="text-foreground">{n(left)}</b>개</span>}</div>
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-foreground/[0.08]" role="progressbar" aria-label="전체 진행" aria-valuemin={0} aria-valuemax={total} aria-valuenow={did}><div className={cn("h-full rounded-full transition-[width]", left ? "bg-primary" : "bg-emerald-500")} style={{ width: `${total ? (did / total) * 100 : 100}%` }} /></div>
        {count.people.length > 0 && !closed && <p className="mt-3 flex items-start gap-1.5 text-sm text-muted-foreground"><Users className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-keep">{count.people.map((p) => (p.columns ? `${p.name} (${columnsText(p.columns, order)})` : p.name)).join(" · ")}</span></p>}
        {closed && <p className="mt-3 break-keep text-sm text-muted-foreground">{count.closed_by_name} 님이 {count.closed_at && day(new Date(Date.parse(count.closed_at) + 9 * 3600_000).toISOString().slice(0, 10))}에 마쳤어요{count.close_note && <> · {count.close_note}</>}</p>}
        {!closed && canRun && period.tone === "late" && <Button variant="outline" className="mt-3 h-11 w-full gap-1.5 rounded-xl" onClick={onEdit}><CalendarClock className="h-4 w-4" />기간 늘리기</Button>}
        {!closed && canRun && left === 0 && total > 0 && <Button className="mt-3 h-12 w-full gap-1.5 rounded-xl font-bold" onClick={() => setClosing(true)}><CheckCheck className="h-5 w-5" />다 셌어요 · 실사 마치기</Button>}
      </section>

      {store.unsent.length > 0 && (
        <div role="status" className="flex items-center gap-2 rounded-2xl bg-amber-500/15 p-3 text-sm"><WifiOff className="h-5 w-5 shrink-0" /><span className="min-w-0 flex-1 leading-snug"><b>{n(store.unsent.reduce((k, s) => k + s.items.length, 0))}개</b>가 아직 저장 안 됐어요. 이 화면을 열어 두면 저절로 다시 보내요.</span><Button size="sm" variant="outline" className="h-10 shrink-0 gap-1 bg-card" onClick={store.retry}><RotateCw className="h-4 w-4" />다시</Button></div>
      )}

      <Segmented<View> label="볼 것" value={view} onChange={(v) => go({ view: v, col: null })} className="w-full [&>button]:flex-1 [&>button]:px-2" options={[{ value: "count", label: closed ? "열마다" : "세기" }, { value: "result", label: "결과" }, ...(canRun ? [{ value: "yanmar" as const, label: "얀마에 올리기" }] : [])]} />
      {view === "count" ? <ColumnTiles store={store} plan={plan} mine={mine} canCount={info.can_count} onOpen={openCol} /> : view === "result" ? <ResultView store={store} plan={plan} /> : <YanmarView store={store} plan={plan} />}
      {col && <CountRun key={col.key} store={store} version={version} plan={plan} column={col} mine={mine} canCount={info.can_count} jump={jump} onColumn={openCol} onClose={closeCol} />}
      {closing && <CloseDialog count={count} plan={plan} store={store} onClose={() => setClosing(false)} />}
    </>
  );
}

function PastDialog({ counts, onPick, onClose }: { counts: StockCount[]; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[85dvh] w-[calc(100vw-1rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader className="text-left"><DialogTitle>지난 실사</DialogTitle><DialogDescription>눌러서 결과와 얀마 파일을 다시 볼 수 있어요</DialogDescription></DialogHeader>
        <ul className="divide-y rounded-2xl border">
          {counts.map((c) => (
            <li key={c.id}><button type="button" onClick={() => onPick(c.id)} className="flex min-h-14 w-full items-center gap-2 px-3 py-2 text-left">
              <span className="min-w-0 flex-1"><b className="block truncate">{c.branch} · {c.title}</b><span className="block text-sm text-muted-foreground">{c.starts_on.replace(/-/g, ".")} ~ {day(c.ends_on)} · {n(c.counted ?? 0)}개 셈</span></span>
              <span className={cn("shrink-0 text-sm font-semibold", c.status === "open" ? "text-primary" : "text-muted-foreground")}>{c.status === "open" ? "진행 중" : "마침"}</span>
            </button></li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
