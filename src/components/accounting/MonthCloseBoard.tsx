import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ChevronRight, Info, ListChecks, Lock, LockOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { kstToday } from "@/components/used/usedData";
import { useUserRole } from "@/hooks/useUserRole";
import {
  addDays, checkCount, CLOSE_CHECKS, closedLabel, closeMonths, closeProblem, closeRange, krDate, logLine, MONTH_STATUS_LABEL,
  rangeText, readTotals, reopenProblem, reopenTarget, type CloseMonth, type ClosePreview, type CloseSettings, type CloseTotals,
  type MonthStatus,
} from "@/lib/monthClose";
import { callRpc } from "@/lib/callRpc";
import type { ManualList } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { CLOSE_STATE_KEY, useCloseState } from "./closeData";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const ymLabel = (ym: string) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`;

const STATUS_STYLE: Record<MonthStatus, string> = {
  closed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  partial: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  open: "bg-muted text-muted-foreground",
  running: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
};

type LogRow = {
  id: string; action: string; through_before: string | null; through_after: string | null;
  note: string | null; totals: unknown; actor_name: string | null; created_at: string;
};

const LOG_KEY = ["accounting-close-log"] as const;

/**
 * 월마감: 마감일까지의 돈 기록(수리·부품 판매·기계 판매·입금·매입·지출·출금)을 DB가 잠근다.
 * 관리자만 마감/다시 열기, 「세무·마감 조회」 권한은 보기만.
 */
export function MonthCloseBoard() {
  const { isAdmin } = useUserRole();
  const today = kstToday();
  const { data: state, isLoading, error } = useCloseState();
  const { data: logs = [] } = useQuery({
    queryKey: LOG_KEY,
    queryFn: async () => {
      const { data, error: e } = await supabase.from("accounting_close_log")
        .select("id, action, through_before, through_after, note, totals, actor_name, created_at")
        .order("created_at", { ascending: false }).limit(30);
      if (e) throw new Error(e.message);
      return (data ?? []) as LogRow[];
    },
  });
  const [closeTo, setCloseTo] = useState<string | null>(null);
  const [reopen, setReopen] = useState<{ target: string | null; from: string } | null>(null);

  const months = useMemo(() => (state ? closeMonths(state, today) : []), [state, today]);
  const yesterday = addDays(today, -1);

  if (error) return <p className="text-sm text-destructive">마감 상태를 불러오지 못했어요: {(error as Error).message}</p>;
  if (isLoading || !state) return <Skeleton className="h-64 rounded-3xl" />;

  const closed = !!state.closed_through && state.closed_through >= state.switch_date;
  const canCloseYesterday = isAdmin && !closeProblem(state, yesterday, today);

  return (
    <div className="space-y-4">
      <section className={cn("rounded-3xl border p-4 space-y-3", closed ? "bg-emerald-500/5 border-emerald-500/30" : "bg-card")}>
        <div className="flex items-start gap-3">
          <span className={cn("grid place-items-center h-11 w-11 shrink-0 rounded-2xl", closed ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
            {closed ? <Lock className="h-5 w-5" /> : <LockOpen className="h-5 w-5" />}
          </span>
          <div className="min-w-0">
            <p className="text-lg font-extrabold">{closedLabel(state)}</p>
            <p className="text-xs text-muted-foreground">장부 시작일 {krDate(state.switch_date)}부터 셈해요{state.closed_at && closed ? ` · ${new Date(state.closed_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}에 바뀜` : ""}</p>
          </div>
        </div>
        <ul className="text-xs text-muted-foreground space-y-1">
          <li className="flex gap-1.5"><Info className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>마감한 날짜의 수리·부품 판매·기계 판매·입금·매입·지출·거래처 출금은 새로 넣거나 금액·날짜를 고치거나 지울 수 없어요.</span></li>
          <li className="flex gap-1.5"><Info className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>수리 내용·메모·담당 기사·기표 표시, 고객 합치기·미수 함께는 그대로 돼요.</span></li>
          <li className="flex gap-1.5"><Info className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>마감은 어제 날짜까지만 돼요. 꼭 고칠 게 생기면 관리자가 이유를 적고 다시 연 뒤 고치고 다시 마감해요.</span></li>
        </ul>
        <Button asChild className="h-11 rounded-xl gap-1.5"><Link to="/flow/month_close"><ListChecks className="h-4 w-4" />순서대로 마감하기</Link></Button>
        {isAdmin ? (
          canCloseYesterday && (
            <Button variant="outline" className="h-11 rounded-xl gap-1.5" onClick={() => setCloseTo(yesterday)}>
              <Lock className="h-4 w-4" />어제({Number(yesterday.slice(5, 7))}월 {Number(yesterday.slice(8, 10))}일)까지 마감
            </Button>
          )
        ) : <p className="text-xs text-muted-foreground">마감하거나 다시 여는 건 관리자만 할 수 있어요.</p>}
      </section>

      <section className="rounded-3xl border bg-card p-4 space-y-1 min-w-0">
        <h2 className="font-bold">달별 마감</h2>
        {!months.length && <p className="text-sm text-muted-foreground py-4">장부 시작일({krDate(state.switch_date)}) 전이라 마감할 달이 없어요.</p>}
        <div className="divide-y">
          {months.map((m) => (
            <MonthRow key={m.ym} m={m} s={state} isAdmin={isAdmin}
              onClose={() => setCloseTo(m.to)}
              onReopen={() => setReopen({ target: reopenTarget(m, state), from: m.from })} />
          ))}
        </div>
      </section>

      <section className="rounded-3xl border bg-card p-4 space-y-2 min-w-0">
        <h2 className="font-bold">마감 기록</h2>
        {!logs.length ? <p className="text-sm text-muted-foreground">아직 마감한 적이 없어요.</p> : (
          <div className="divide-y">
            {logs.map((l) => <LogItem key={l.id} l={l} />)}
          </div>
        )}
      </section>

      {closeTo && <ClosePreviewDialog s={state} through={closeTo} onClose={() => setCloseTo(null)} />}
      {reopen && <ReopenDialog s={state} target={reopen.target} from={reopen.from} onClose={() => setReopen(null)} />}
    </div>
  );
}

function MonthRow({ m, s, isAdmin, onClose, onReopen }: {
  m: CloseMonth; s: CloseSettings; isAdmin: boolean; onClose: () => void; onReopen: () => void;
}) {
  const label = m.status === "partial" && s.closed_through
    ? `${Number(s.closed_through.slice(8, 10))}일까지 마감`
    : m.status === "running" ? "끝나면 마감할 수 있어요" : MONTH_STATUS_LABEL[m.status];
  return (
    <div className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{ymLabel(m.ym)}</p>
        <p className="text-xs text-muted-foreground tabular-nums">{rangeText(m.from, m.to)}</p>
      </div>
      <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-medium", STATUS_STYLE[m.status])}>{label}</span>
      {isAdmin && (m.canClose || m.canReopen) && (
        <div className="flex gap-1.5 w-full sm:w-auto justify-end">
          {m.canReopen && <Button variant="ghost" size="sm" className="h-9 rounded-lg gap-1 text-muted-foreground" onClick={onReopen}><LockOpen className="h-3.5 w-3.5" />다시 열기</Button>}
          {m.canClose && <Button size="sm" className="h-9 rounded-lg gap-1" onClick={onClose}><Lock className="h-3.5 w-3.5" />이 달까지 마감</Button>}
        </div>
      )}
    </div>
  );
}

function LogItem({ l }: { l: LogRow }) {
  const t = readTotals(l.totals);
  const when = new Date(l.created_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="py-2.5 space-y-0.5">
      <div className="flex items-center gap-2">
        {l.action === "close" ? <Lock className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <LockOpen className="h-3.5 w-3.5 text-amber-600 shrink-0" />}
        <p className="font-medium text-sm min-w-0">{logLine(l)}</p>
      </div>
      <p className="text-xs text-muted-foreground">{l.actor_name || "—"} · {when}</p>
      {l.note && <p className="text-xs">이유: {l.note}</p>}
      {t && t.from && t.to && <p className="text-[11px] text-muted-foreground tabular-nums">{rangeText(t.from, t.to)} · 매출 {won(t.sales.total)} · 입금 {won(t.received)}</p>}
    </div>
  );
}

function useSetClose(onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { through: string | null; note?: string }) => {
      const { data, error } = await supabase.rpc("set_accounting_close", { p_through: v.through, p_note: v.note ?? undefined });
      if (error) throw new Error(error.message);
      return data as { action: string; closed_through: string | null };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: CLOSE_STATE_KEY });
      qc.invalidateQueries({ queryKey: LOG_KEY });
      toast.success(r.action === "close"
        ? `${r.closed_through ? krDate(r.closed_through) : ""}까지 마감했어요`
        : r.closed_through ? `${krDate(addDays(r.closed_through, 1))}부터 다시 열었어요` : "모두 다시 열었어요");
      onDone();
    },
    onError: (e) => toast.error((e as Error).message),
  });
}

/** 마감 전 합계와 확인할 것을 보여 주고 마감한다 (「순서대로 하기」 월말 마감에서도 쓴다: onSaved = 마감한 뒤) */
export function ClosePreviewDialog({ s, through, onClose, onSaved }: { s: CloseSettings; through: string; onClose: () => void; onSaved?: () => void }) {
  const range = closeRange(s, through);
  const { data, isLoading, error } = useQuery({
    queryKey: ["accounting-close-preview", through, s.closed_through],
    queryFn: async () => {
      const { data: d, error: e } = await supabase.rpc("accounting_close_preview", { p_through: through });
      if (e) throw new Error(e.message);
      return d as unknown as ClosePreview;
    },
  });
  const set = useSetClose(() => { onClose(); onSaved?.(); });
  const multi = range.from.slice(0, 7) !== range.to.slice(0, 7);
  const totals = readTotals(data?.totals);
  // 마감하면 그 기간의 손 전표는 승인도 할 수 없다
  const slips = useQuery({
    queryKey: ["accounting-close-slips", range.from, range.to], staleTime: 0,
    queryFn: async () => {
      const [w, d] = await Promise.all((["waiting", "draft"] as const).map((status) => callRpc<ManualList>("gl_manual_list", { p: { from: range.from, to: range.to, status, limit: 1 } })));
      return { waiting: w.n, draft: d.n };
    },
  });
  const left = (slips.data?.waiting ?? 0) + (slips.data?.draft ?? 0);
  const todo = checkCount(data?.checks) + left;
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="text-left">
          <DialogTitle>{krDate(through)}까지 마감할까요?</DialogTitle>
          <DialogDescription>
            {rangeText(range.from, range.to)} 기록이 잠겨요.{multi && " 앞 달도 같이 마감돼요."} 마감한 뒤에는 금액·날짜를 고치거나 지울 수 없어요.
          </DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{(error as Error).message}</p>
          : isLoading || slips.isLoading || !totals ? <Skeleton className="h-48 rounded-2xl" /> : (
          <div className="space-y-3">
            <TotalsGrid t={totals} />
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">마감 전에 확인할 것</p>
              {todo === 0 ? (
                <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" />빠진 것 없어 보여요</p>
              ) : <>
              {left > 0 && (
                <Link to={`/books?tab=approve&from=${range.from}&to=${range.to}`} onClick={onClose} className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm hover:bg-amber-500/15">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">승인하지 않은 전표 {left.toLocaleString("ko-KR")}장</span>
                    <span className="block text-xs text-muted-foreground">승인 기다림 {slips.data!.waiting}장, 쓰는 중 {slips.data!.draft}장이에요. 마감하면 승인할 수 없고 장부에서 빠져요</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground" />
                </Link>
              )}
              {CLOSE_CHECKS.filter((c) => Number(data?.checks?.[c.key]) > 0).map((c) => (
                <Link key={c.key} to={c.to} onClick={onClose}
                  className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm hover:bg-amber-500/15">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{c.label} {Number(data?.checks?.[c.key]).toLocaleString("ko-KR")}건</span>
                    <span className="block text-xs text-muted-foreground">{c.hint}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground" />
                </Link>
              ))}</>}
              {slips.isError && <p className="text-xs text-destructive">승인하지 않은 전표가 있는지 확인하지 못했어요. 창을 닫고 다시 열어 주세요.</p>}
              {todo > 0 && <p className="text-xs text-muted-foreground">확인할 것이 있어도 마감은 돼요. 마감한 뒤에 그 기간 기록을 고치려면 다시 열어야 해요.</p>}
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11 rounded-xl" onClick={onClose}>닫기</Button>
          <Button className="h-11 rounded-xl gap-1.5" disabled={set.isPending || isLoading || slips.isLoading || !!error}
            onClick={() => set.mutate({ through })}><Lock className="h-4 w-4" />{set.isPending ? "마감하는 중…" : "마감하기"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TotalsGrid({ t }: { t: CloseTotals }) {
  const cells: { label: string; value: string; sub?: string }[] = [
    { label: "매출", value: won(t.sales.total), sub: `${t.sales.n.toLocaleString("ko-KR")}줄 · 부가세 ${won(t.sales.vat)}` },
    { label: "입금", value: won(t.received), sub: t.discounts ? `할인 ${won(t.discounts)}` : undefined },
    { label: "매입", value: won(t.purchases.total), sub: `${t.purchases.n.toLocaleString("ko-KR")}건 · 부가세 ${won(t.purchases.vat)}` },
    { label: "지출", value: won(t.expenses.total), sub: `${t.expenses.n.toLocaleString("ko-KR")}건 · 부가세 ${won(t.expenses.vat)}` },
  ];
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {cells.map((c) => (
          <div key={c.label} className="rounded-xl bg-muted/50 px-3 py-2 min-w-0">
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className="font-bold tabular-nums truncate">{c.value}</p>
            {c.sub && <p className="text-[11px] text-muted-foreground break-keep">{c.sub}</p>}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        수리 {t.repairs.toLocaleString("ko-KR")}건 · 부품 판매 {t.part_sales.toLocaleString("ko-KR")}건 · 기계 판매 {t.machine_sales.toLocaleString("ko-KR")}건
        {t.refunds ? ` · 환불 ${won(t.refunds)}` : ""}{t.vendor_paid ? ` · 거래처 출금 ${won(t.vendor_paid)}` : ""}
      </p>
    </div>
  );
}

function ReopenDialog({ s, target, from, onClose }: { s: CloseSettings; target: string | null; from: string; onClose: () => void }) {
  const [note, setNote] = useState("");
  const set = useSetClose(onClose);
  const problem = reopenProblem(note);
  const openFrom = target ? addDays(target, 1) : s.switch_date;
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{krDate(from)}부터 다시 열까요?</DialogTitle>
          <DialogDescription>
            {target ? `${krDate(openFrom)} ~ ${s.closed_through ? krDate(s.closed_through) : ""} 기간이` : "마감한 기간 전체가"} 다시 열려 고칠 수 있게 돼요.
            고친 뒤 다시 마감해 주세요. 누가 왜 열었는지 마감 기록에 남아요.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="reopen-note" className="text-sm font-medium">다시 여는 이유</label>
          <Textarea id="reopen-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3}
            placeholder="예: 12월 입금 날짜를 잘못 넣어서 고쳐야 해요" />
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11 rounded-xl" onClick={onClose}>닫기</Button>
          <Button variant="destructive" className="h-11 rounded-xl gap-1.5" disabled={!!problem || set.isPending}
            onClick={() => set.mutate({ through: target, note })}><LockOpen className="h-4 w-4" />{set.isPending ? "여는 중…" : "다시 열기"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
