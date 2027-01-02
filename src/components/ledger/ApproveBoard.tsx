import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { FilterChips } from "@/components/page/PageParts";
import type { ManualVoucher } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { actionsOf, approvePlan, summaryOf } from "@/lib/voucherEntry";
import { useManualDecide, useManualList } from "./frame/bookData";
import { useBookKeys } from "./frame/shortcuts";
import { useBookPick } from "./frame/useBookPick";
import { useChart } from "./frame/useChart";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GL_KEY } from "@/components/books/booksData";
import { vatTypeText } from "@/lib/vatTypes";
import { bulkManual, errorText, handEdit, isStale, WAITING_ARGS } from "./entry/entryData";
import { noText, num, StatusBadge, VoucherDialog } from "./entry/VoucherParts";

type View = "waiting" | "rejected" | "approved";
const EMPTY: Record<View, string> = { waiting: "승인을 기다리는 전표가 없어요.", rejected: "돌려보낸 전표가 없어요.", approved: "이 기간에 승인한 전표가 없어요." };

/**
 * 승인: 올라온 전표를 보고 한 장씩 또는 여러 장을 한꺼번에 승인하고, 까닭을 적어 돌려보낸다. 승인돼야 장부에 들어간다.
 * 승인과 돌려보내기, 승인 풀기는 관리자만 한다 (gl_manual_decide). 다른 사람은 자기가 올린 것이 어떻게 됐는지 본다.
 */
export function ApproveBoard() {
  const pick = useBookPick(), { chart } = useChart();
  const [view, setView] = useState<View>("waiting"), [picked, setPicked] = useState<Set<string>>(new Set()), [open, setOpen] = useState<ManualVoucher | null>(null);
  // 기다리는 것과 돌려보낸 것은 기간과 상관없이 모두, 승인한 것은 고른 기간만
  const args = view === "waiting" ? WAITING_ARGS : view === "rejected" ? { ...WAITING_ARGS, status: "rejected" as const } : { from: pick.from, to: pick.to, status: "approved" as const, limit: 200 };
  const qc = useQueryClient();
  // 여러 장 승인은 한 거래로 (gl_manual_bulk). 못 한 전표는 까닭과 함께 돌려받는다
  const list = useManualList(args), decide = useManualDecide(), many = useMutation({ mutationFn: (vs: ManualVoucher[]) => bulkManual("approve", vs), onSettled: () => void qc.invalidateQueries({ queryKey: GL_KEY }) });
  const rows = useMemo(() => list.data?.rows ?? [], [list.data]);
  const can = { write: !!list.data?.can_write, approve: !!list.data?.can_approve }, busy = decide.isPending || many.isPending;
  const waiting = view === "waiting" && can.approve;
  const plan = useMemo(() => approvePlan(rows, picked), [rows, picked]);
  const able = useMemo(() => rows.filter((v) => actionsOf(v, can).approve).map((v) => v.id), [rows, can.approve]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = able.length > 0 && able.every((id) => picked.has(id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const company = (id: string) => pick.companies.find((c) => c.id === id)?.name ?? "사업자";

  const approveAll = async () => {
    if (!plan.ok.length || busy) return;
    if (!(await confirmAction(`고른 ${plan.ok.length}장(${num(plan.total)}원)을 승인할까요? 승인하면 장부와 재무제표에 들어가요.`))) return;
    many.mutate(plan.ok, {
      onSuccess: (r) => {
        setPicked(new Set());
        if (r.skipped.length) toast.error(`${r.done}장을 승인했고 ${r.skipped.length}장은 못 했어요`, { description: r.skipped.slice(0, 3).map((f) => { const v = rows.find((x) => x.id === f.id); return `${v ? noText(v) : ""}번: ${f.why}`; }).join("\n"), duration: 10_000 });
        else toast.success(`${r.done}장을 승인했어요`, { description: "장부와 재무제표에 들어갔어요." });
      },
      onError: (e) => toast.error("승인하지 못했어요", { description: errorText(e) }),
    });
  };
  const act = {
    decide: (v: ManualVoucher, a: "approve" | "reject" | "reopen", reason?: string) => decide.mutate({ p: { id: v.id, rev: v.rev, act: a, reason: reason ?? null } }, {
      onSuccess: () => { toast.success(a === "approve" ? `${noText(v)}번 전표를 승인했어요` : a === "reject" ? `${noText(v)}번 전표를 돌려보냈어요` : `${noText(v)}번 전표의 승인을 풀었어요`, { description: a === "reopen" ? "장부에서 빠졌고 다시 승인을 기다려요." : undefined }); setOpen(null); setPicked((s) => { const n = new Set(s); n.delete(v.id); return n; }); },
      onError: (e) => { toast.error(a === "approve" ? "승인하지 못했어요" : a === "reject" ? "돌려보내지 못했어요" : "승인을 풀지 못했어요", { description: isStale(e) ? "그사이 다른 사람이 이 전표를 바꿨어요. 목록을 다시 읽었으니 다시 열어 주세요." : errorText(e) }); if (isStale(e)) setOpen(null); },
    }),
  };
  useBookKeys({ "Ctrl+Enter": () => { if (waiting) approveAll(); else return false; } });

  return (
    <div className="space-y-3">
      <Note>직접 친 전표는 관리자가 승인해야 장부와 재무제표에 들어가요. 전산이 저절로 만든 전표는 승인이 필요 없어요.</Note>
      <FilterChips<View> label="보기" value={view} onChange={(v) => { setView(v); setPicked(new Set()); }}
        options={[{ value: "waiting", label: "승인 기다림", count: list.data?.waiting }, { value: "rejected", label: "돌려보냄" }, { value: "approved", label: "승인됨" }]} />
      {view === "approved" && <p className="text-xs text-muted-foreground">{pick.periodText}에 적힌 전표예요. 다른 달은 <Link className="text-primary underline-offset-2 hover:underline" to={pick.link("entry")}>전표 입력</Link>의 목록에서 달을 바꿔 볼 수 있어요.</p>}
      {list.data && view === "waiting" && !can.approve && rows.length > 0 && <Note>승인은 관리자만 할 수 있어요. 여기서는 올라간 전표를 볼 수 있어요.</Note>}
      {list.error ? <Retry busy={list.isFetching} onRetry={() => void list.refetch()}>{(list.error as Error).message}</Retry> : list.isLoading || !list.data ? <Skeleton className="h-64 rounded-3xl" /> : !rows.length ? (
        <p className="rounded-3xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">{EMPTY[view]}{view === "waiting" && can.write && <> 전표는 <Link className="text-primary underline-offset-2 hover:underline" to={pick.link("entry")}>전표 입력</Link>에서 올려요.</>}</p>
      ) : (
        <div className={cn("overflow-hidden rounded-3xl border bg-card", list.isFetching && "opacity-70")}>
          {waiting && <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-3 py-1.5 text-sm">
            <label className="flex min-h-11 items-center gap-2"><Checkbox checked={all} disabled={!able.length || busy} onCheckedChange={(v) => setPicked(v === true ? new Set(able) : new Set())} aria-label="모두 고르기" />모두 고르기</label>
            <span className="flex-1 text-xs text-muted-foreground" aria-live="polite">{picked.size ? `${plan.ok.length}장 ${num(plan.total)}원을 골랐어요` : `${rows.length}장이 기다려요`}</span>
            <Button className="h-10 gap-1.5 rounded-xl" disabled={!plan.ok.length || busy} onClick={approveAll}><CheckCheck className="h-4 w-4" />{many.isPending ? "승인하는 중..." : `고른 ${plan.ok.length}장 승인`}</Button>
          </div>}
          <ul className="divide-y">{rows.map((v) => { const a = actionsOf(v, can); return (
            <li key={v.id} className="flex items-stretch">
              {waiting && <label className="flex w-12 shrink-0 cursor-pointer items-center justify-center"><Checkbox checked={picked.has(v.id)} disabled={!a.approve || busy} onCheckedChange={() => toggle(v.id)} aria-label={`전표 ${noText(v)} 고르기`} /></label>}
              <button type="button" onClick={() => setOpen(v)} className={cn("flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 pr-4 text-left hover:bg-muted/40", !waiting && "pl-4")}>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-muted-foreground">{noText(v)} · {v.d.slice(5).replace("-", ".")} · {company(v.company_id)}{v.branch ? ` ${v.branch}` : ""} · {v.created_by_name ?? "모르는 사람"}{view !== "waiting" && <StatusBadge status={v.status} />}</span>
                  <span className="block truncate font-medium">{v.memo || (chart ? summaryOf(v.lines, chart) : "")}</span>
                  <span className="block truncate text-xs text-muted-foreground">{v.status === "rejected" ? `까닭: ${v.reason || "적지 않음"}` : chart ? summaryOf(v.lines, chart) : ""}{v.vat ? ` · ${vatTypeText(v.vat.type)} ${v.partner ?? ""} 공급 ${num(v.vat.supply)} 세액 ${num(v.vat.vat)}` : ""}{v.closed ? " · 마감한 달" : ""}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{num(v.total)}</span>
              </button>
            </li>); })}</ul>
        </div>
      )}
      {plan.skip.length > 0 && <Warn>고른 것 가운데 {plan.skip.length}장은 승인할 수 없어 빼요: {plan.skip.slice(0, 3).map((s) => `${noText(s.v)} ${s.why}`).join(", ")}</Warn>}
      {list.data && list.data.n > rows.length && <Note>가까운 {rows.length}장만 보여 드려요. 모두 {list.data.n}장이에요.</Note>}
      {chart && <VoucherDialog v={open} chart={chart} company={open ? company(open.company_id) : undefined} can={can} busy={busy} act={act} onClose={() => setOpen(null)}
        extra={open && <>
          {open.vat && <p className="rounded-xl border bg-muted/40 px-3 py-2 text-sm">부가세 칸: <b>{vatTypeText(open.vat.type)}</b> · {open.partner ?? "거래처 없음"}{open.vat.item ? ` · ${open.vat.item}` : ""} · 공급가액 <b className="tabular-nums">{num(open.vat.supply)}</b> · 부가세 <b className="tabular-nums">{num(open.vat.vat)}</b>{open.vat.e ? " · 전자" : ""}. 승인하면 매입매출장과 부가세 자료에도 들어가요.</p>}
          {actionsOf(open, can).edit && <p className="text-xs text-muted-foreground">줄을 고치려면 <Link className="text-primary underline-offset-2 hover:underline" to={pick.link(open.vat ? "trade" : "entry")} onClick={() => handEdit(open)}>{open.vat ? "매입매출전표입력" : "일반전표입력"}에서 열기</Link></p>}
        </>} />}
    </div>
  );
}
