import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Warn } from "@/components/accounting/AccParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { invalidateAdvances, type Advance, type AdvanceMove } from "@/components/receivables/advanceData";
import { kstToday } from "@/components/receivables/receivableData";
import { callRpc } from "@/lib/callRpc";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(Number(n)).toLocaleString("ko-KR")}원`;
const day = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const daysSince = (d: string) => Math.round((Date.parse(kstToday()) - Date.parse(d)) / 86_400_000);
export const OLD_DAYS = 90;
export const isOldAdvance = (a: Advance) => Number(a.left) > 0 && daysSince(a.received_on) >= OLD_DAYS;

type Undo = { kind: "use" | "refund" | "delete"; move?: AdvanceMove };

/** 맡아 둔 계약금 한 건: 받은 것·남은 것, 쓰거나 돌려준 기록(되돌리기), 쓰기·돌려주기 */
export function AdvanceItem({ a, canManage, showCustomer, onUse, onRefund }: {
  a: Advance; canManage: boolean; showCustomer?: boolean; onUse: () => void; onRefund: () => void;
}) {
  const qc = useQueryClient();
  const [undo, setUndo] = useState<Undo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = Number(a.left);

  const run = async () => {
    if (!undo || busy) return;
    setBusy(true); setError(null);
    try {
      if (undo.kind === "use") await callRpc("delete_customer_payment", { p_payment: undo.move!.id });
      else if (undo.kind === "refund") await callRpc("undo_advance_refund", { p_id: undo.move!.id });
      else await callRpc("delete_customer_advance", { p_id: a.id });
      toast.success(undo.kind === "delete" ? "계약금 기록을 지웠어요" : `되돌렸어요 · ${won(undo.move!.amount)}이 다시 맡아 둔 돈이 됐어요`);
      invalidateAdvances(qc);
      setUndo(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <li className="rounded-2xl border p-3 space-y-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {showCustomer && <Link to={`/customers/${a.customer_id}`} className="font-semibold break-words hover:underline">{a.customer}</Link>}
          <p className={cn("break-words", showCustomer ? "text-sm" : "font-semibold")}>{a.purpose}{a.machine ? ` · ${a.machine}` : ""}</p>
          <p className="text-xs text-muted-foreground tabular-nums break-words">
            {day(a.received_on)}에 {won(a.amount)} 받음 · {a.bank ? "통장 입금" : a.method === "계좌이체" ? "통장" : a.method}{a.by ? ` · ${a.by}` : ""}
          </p>
          {a.note && <p className="text-xs text-muted-foreground break-words">{a.note}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className={cn("font-extrabold tabular-nums", left > 0 ? "text-violet-700 dark:text-violet-300" : "text-muted-foreground")}>{left > 0 ? won(left) : "다 씀"}</p>
          {isOldAdvance(a) && <Badge variant="outline" className="mt-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">{daysSince(a.received_on)}일째</Badge>}
        </div>
      </div>
      {a.moves.length > 0 && (
        <ul className="space-y-1 rounded-xl bg-muted/40 px-3 py-2 text-xs">
          {a.moves.map((m) => (
            <li key={`${m.type}:${m.id}`} className="flex flex-wrap items-center gap-x-2">
              <span className="min-w-0 flex-1 break-words tabular-nums">{day(m.on)} · {m.type === "use" ? "미수금 갚는 데 씀" : `돌려줌${m.bank ? " (통장 출금)" : ""}`}{m.note ? ` · ${m.note}` : ""}</span>
              <b className="tabular-nums">−{won(m.amount)}</b>
              {canManage && (m.bank
                ? <Link to="/bank?tab=tx" className="inline-flex min-h-9 items-center px-1.5 text-primary">통장에서</Link>
                : <button type="button" className="min-h-9 px-1.5 text-primary" onClick={() => { setError(null); setUndo({ kind: m.type, move: m }); }}>되돌리기</button>)}
            </li>
          ))}
        </ul>
      )}
      {canManage && (left > 0 || (!a.moves.length && !a.bank)) && (
        <div className="flex items-center gap-2">
          {left > 0 && <Button size="sm" className="h-10 flex-1 sm:flex-none" onClick={onUse}>계약금 쓰기</Button>}
          {left > 0 && <Button size="sm" variant="outline" className="h-10 flex-1 sm:flex-none" onClick={onRefund}>돌려주기</Button>}
          {!a.moves.length && !a.bank && <MoreMenu className="ml-auto h-10 w-10" actions={[{ label: "잘못 적었어요 (지우기)", icon: Trash2, onSelect: () => { setError(null); setUndo({ kind: "delete" }); } }]} />}
        </div>
      )}
      <AlertDialog open={!!undo} onOpenChange={(o) => { if (!o && !busy) setUndo(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{undo?.kind === "delete" ? "이 계약금 기록을 지울까요?" : undo?.kind === "use" ? "계약금 쓴 것을 되돌릴까요?" : "돌려준 기록을 지울까요?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {undo?.kind === "delete" ? `${a.customer}님에게 ${won(a.amount)}을 받은 기록이 없어져요. 정말 받은 돈이면 지우지 마세요.`
                : undo?.kind === "use" ? `미수금이 다시 ${won(undo.move!.amount)} 늘고, 그 돈은 맡아 둔 계약금으로 돌아와요.`
                : undo ? `${won(undo.move!.amount)}이 다시 맡아 둔 돈이 돼요.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <div role="alert"><Warn>하지 못했어요. {error}</Warn></div>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>그대로 두기</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void run(); }}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{undo?.kind === "delete" ? "지우기" : "되돌리기"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
