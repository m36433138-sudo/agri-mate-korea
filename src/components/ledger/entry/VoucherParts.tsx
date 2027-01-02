import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Note, Warn } from "@/components/accounting/AccParts";
import { whenText } from "@/components/books/booksData";
import type { Chart } from "@/lib/chart";
import { MANUAL_STATUS, type BookLine, type ManualStatus, type ManualVoucher } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { actionsOf, reasonProblem, SIDE_NAME, totals, type Can } from "@/lib/voucherEntry";

export const num = (n: number) => n.toLocaleString("ko-KR");
export const dayText = (d: string) => `${Number(d.slice(5, 7))}.${d.slice(8, 10)}`;
export const noText = (v: Pick<ManualVoucher, "no" | "d">) => `${v.d.slice(2, 4)}-${String(v.no).padStart(4, "0")}`;
const TONE: Record<ManualStatus, string> = {
  draft: "bg-slate-500/15 text-slate-700 dark:text-slate-300", waiting: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  approved: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", rejected: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};
export const StatusBadge = ({ status, className }: { status: ManualStatus; className?: string }) => <span className={cn("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium", TONE[status], className)}>{MANUAL_STATUS[status]}</span>;
export const sideTone = (s: "D" | "C") => (s === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-700 dark:text-rose-300");

/** 전표의 줄을 읽기만 하는 표. 휴대폰에서도 옆으로 밀리지 않게 두 줄로 접는다 */
export function LinesView({ lines, chart }: { lines: BookLine[]; chart: Chart }) {
  const t = totals(lines.map((l) => ({ s: l.s, amount: l.a })));
  return (
    <div className="overflow-hidden rounded-2xl border text-sm">
      <div className="hidden grid-cols-[2.5rem_minmax(0,1.2fr)_minmax(0,1fr)_6.5rem_6.5rem] gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:grid"><span>구분</span><span>계정</span><span>거래처, 적요</span><span className="text-right">차변</span><span className="text-right">대변</span></div>
      <ul className="divide-y">{lines.map((l, i) => { const a = l.k ? chart.accountOf(l.k) : null, sub = [l.p, l.m].filter(Boolean).join(" · "); return (
        <li key={i} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-x-2 px-3 py-2 sm:grid-cols-[2.5rem_minmax(0,1.2fr)_minmax(0,1fr)_6.5rem_6.5rem]">
          <span className={cn("text-xs font-bold leading-5", sideTone(l.s))}>{SIDE_NAME[l.s]}</span>
          <span className="min-w-0 break-words">{a ? <><span className="tabular-nums text-muted-foreground">{a.code}</span> {a.name}</> : <span className="text-amber-700 dark:text-amber-300">계정 안 고름</span>}{sub && <span className="block text-xs text-muted-foreground sm:hidden">{sub}</span>}</span>
          <span className="hidden min-w-0 break-words text-muted-foreground sm:block">{sub}</span>
          <span className={cn("text-right tabular-nums sm:hidden", !l.a && "text-muted-foreground")}>{l.a ? num(l.a) : "금액 없음"}</span>
          <span className="hidden text-right tabular-nums sm:block">{l.s === "D" ? (l.a ? num(l.a) : "") : ""}</span>
          <span className="hidden text-right tabular-nums sm:block">{l.s === "C" ? (l.a ? num(l.a) : "") : ""}</span>
        </li>); })}</ul>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t bg-muted/50 px-3 py-2 text-xs"><span>차변 합계 <b className="tabular-nums">{num(t.dr)}</b></span><span>대변 합계 <b className="tabular-nums">{num(t.cr)}</b></span>
        {t.diff !== 0 && <span className="font-medium text-rose-700 dark:text-rose-300">차액 {num(Math.abs(t.diff))}</span>}</div>
    </div>
  );
}

export type VoucherDo = { edit: (v: ManualVoucher) => void; copy: (v: ManualVoucher) => void; remove: (v: ManualVoucher) => void; decide: (v: ManualVoucher, act: "approve" | "reject" | "reopen", reason?: string) => void };
/** 전표 한 장 보기: 줄, 누가 언제, 할 수 있는 일. 돌려보내기는 까닭을 적어야 한다 */
export function VoucherDialog({ v, chart, company, can, busy, act, onClose, extra }: { v: ManualVoucher | null; chart: Chart; company?: string; can: Can; busy?: boolean; act: Partial<VoucherDo>; onClose: () => void; extra?: ReactNode }) {
  const [rejecting, setRejecting] = useState(false), [reason, setReason] = useState("");
  const id = v?.id;
  useEffect(() => { setRejecting(false); setReason(""); }, [id]); // 다른 전표를 열면 적던 까닭을 비운다
  const close = onClose;
  const a = v ? actionsOf(v, can) : null, bad = reasonProblem(reason);
  return (
    <Dialog open={!!v} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] overflow-y-auto overflow-x-hidden sm:max-w-2xl">
        {v && a && <>
          <DialogHeader className="pr-6 text-left"><DialogTitle className="flex flex-wrap items-center gap-2">전표 {noText(v)} <StatusBadge status={v.status} /></DialogTitle>
            <DialogDescription>{v.d.replace(/-/g, ".")} · {company ?? "사업자"}{v.branch ? ` · ${v.branch}` : ""} · {v.created_by_name ?? "모르는 사람"}이 {whenText(v.created_at)}에 적음</DialogDescription></DialogHeader>
          {v.memo && <p className="break-words text-sm">{v.memo}</p>}
          {v.status === "rejected" && <Warn>돌려보낸 까닭: {v.reason || "적지 않음"}{v.decided_by_name ? ` (${v.decided_by_name})` : ""}</Warn>}
          {v.status === "approved" && <Note>{v.decided_by_name ?? "관리자"}가 {whenText(v.decided_at)}에 승인했어요. 장부와 재무제표에 들어가 있어요.</Note>}
          {v.status === "waiting" && !can.approve && <Note>관리자가 승인하면 장부에 들어가요.</Note>}
          {v.status === "draft" && <Note>아직 쓰는 중이라 장부에 들어가지 않아요.</Note>}
          <LinesView lines={v.lines} chart={chart} />
          {extra}
          {a.why && <p className="text-xs text-muted-foreground">{a.why}</p>}
          {rejecting ? (
            <div className="space-y-2">
              <label className="block text-sm font-medium" htmlFor="reject-reason">돌려보내는 까닭</label>
              <Textarea id="reject-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} rows={2} placeholder="예: 계정이 달라요. 지급수수료가 아니라 보험료예요" className="rounded-xl" />
              <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => setRejecting(false)}>취소</Button>
                <Button variant="destructive" className="h-11 flex-1 rounded-xl" disabled={!!bad || busy} onClick={() => act.decide?.(v, "reject", reason.trim())}>{bad && reason ? bad : "돌려보내기"}</Button></div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {a.approve && act.decide && <Button className="h-11 min-w-24 flex-1 rounded-xl" disabled={busy} onClick={() => act.decide!(v, "approve")}>승인</Button>}
              {a.reject && act.decide && <Button variant="outline" className="h-11 min-w-24 flex-1 rounded-xl" disabled={busy} onClick={() => setRejecting(true)}>돌려보내기</Button>}
              {a.reopen && act.decide && <Button variant="outline" className="h-11 min-w-24 flex-1 rounded-xl" disabled={busy} onClick={async () => { if (await confirmAction("승인을 풀까요? 장부와 재무제표에서 이 전표가 빠지고, 다시 고칠 수 있게 돼요.")) act.decide!(v, "reopen"); }}>승인 풀기</Button>}
              {a.edit && act.edit && <Button variant={a.approve ? "outline" : "default"} className="h-11 min-w-24 flex-1 rounded-xl" disabled={busy} onClick={() => act.edit!(v)}>고치기</Button>}
              {a.copy && act.copy && <Button variant="outline" className="h-11 min-w-24 flex-1 rounded-xl" disabled={busy} onClick={() => act.copy!(v)}>복사해서 새로</Button>}
              {a.remove && act.remove && <Button variant="ghost" className="h-11 rounded-xl text-destructive hover:text-destructive" disabled={busy} onClick={async () => { if (await confirmAction(`${noText(v)}번 전표를 지울까요? 지우면 되살릴 수 없어요.`, "delete")) act.remove!(v); }}>지우기</Button>}
            </div>
          )}
        </>}
      </DialogContent>
    </Dialog>
  );
}
