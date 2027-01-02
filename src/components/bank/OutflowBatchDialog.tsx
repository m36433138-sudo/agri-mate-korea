import { useState } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Note } from "@/components/accounting/AccParts";
import { won } from "@/components/purchases/purchaseData";
import { outflowCall, pieceOf, type OutPiece } from "@/lib/bankOutflow";
import type { BankAccountRow, BankTxRow, OutflowOptions } from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { bankRpc, fmtTxTime } from "./bankData";
import { savedText } from "./OutflowDialog";
import type { TopPick } from "./OutflowInbox";

/** 추천이 뚜렷한 출금 여러 건: 무엇으로 정리되는지 줄마다 보고, 아닌 것은 빼고, 한 번에 누른다. 안 된 것은 이유와 함께 남는다 */
export type BatchRow = { tx: BankTxRow; piece: OutPiece; title: string; reason: string };
export function OutflowBatchDialog({ picks = [], rows: given, note, options, accounts, branchOf, onDone, onClose }: {
  picks?: TopPick[]; /** 이미 몫까지 정한 줄 (AI 경리) */ rows?: BatchRow[]; note?: string; options: OutflowOptions; accounts: BankAccountRow[]; branchOf: (t: BankTxRow) => string | null; onDone: (id: string) => void; onClose: () => void;
}) {
  // 저장하는 동안 추천 목록이 바뀌어도 사람이 본 그대로 넣는다
  const [rows] = useState<BatchRow[]>(() => given ?? picks.map((p) => ({ tx: p.tx, piece: pieceOf(p.top!, p.tx), title: p.top!.title, reason: p.top!.reason })));
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const left = rows.filter((r) => state[r.tx.id] !== "ok"), on = left.filter((r) => !off.has(r.tx.id)), finished = rows.length - left.length;
  const sum = on.reduce((s, r) => s + r.tx.amount, 0);
  const toggle = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const run = async () => {
    if (busy) return;
    setBusy(true);
    let ok = 0, bad = 0;
    for (const r of on) {
      try {
        const c = outflowCall(r.tx, [r.piece], { branch: branchOf(r.tx) });
        await bankRpc(c.rpc, c.args);
        ok++; onDone(r.tx.id);
        setState((s) => ({ ...s, [r.tx.id]: "ok" }));
      } catch (e) {
        bad++;
        const text = (e as Error).message;
        setState((s) => ({ ...s, [r.tx.id]: text }));
        setOff((s) => new Set(s).add(r.tx.id));
      }
    }
    setBusy(false);
    if (ok) toast.success(`출금 ${ok}건을 정리했어요`, { description: bad ? `${bad}건은 남았어요. 이유를 보고 하나씩 정리해 주세요.` : "거래 내역에서 하나씩 되돌릴 수 있어요" });
    if (!bad) onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="한꺼번에 정리" onClose={() => { if (!busy) onClose(); }} onSave={() => void run()} saving={busy} saveDisabled={on.length === 0} blockedReasons={["정리할 출금을 골라 주세요"]} saveLabel={`${on.length}건 정리`} />
        <DialogDescription className="sr-only">추천이 뚜렷한 출금을 확인하고 한 번에 정리해요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-3 pb-4")}>
          <Note>{note ?? "전에 정리한 대로, 또는 이름과 금액이 맞는 것만 모았어요."} 아닌 것은 표시를 빼 주세요. 뺀 것은 그대로 남아 있어요.</Note>
          <p className="text-sm tabular-nums">고른 것 <b>{on.length}건</b> · {won(sum)}{finished > 0 && <span className="text-muted-foreground"> · 정리함 {finished}건</span>}</p>
          <ul className="rounded-2xl border divide-y overflow-hidden">
            {left.map((r) => (
              <li key={r.tx.id}>
                <label className="flex items-start gap-3 px-3 py-3 cursor-pointer hover:bg-muted/50">
                  <Checkbox className="mt-1" checked={!off.has(r.tx.id)} disabled={busy} onCheckedChange={() => toggle(r.tx.id)} />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-medium min-w-0 break-words">{r.tx.counterparty ?? "받는 곳 모름"}</span><span className="ml-auto shrink-0 font-bold tabular-nums">−{won(r.tx.amount)}</span></span>
                    <span className="block text-sm text-primary break-words">→ {savedText([r.piece], options, accounts) || r.title}</span>
                    <span className="block text-xs text-muted-foreground break-words">{fmtTxTime(r.tx)} · {r.reason}</span>
                    {state[r.tx.id] && <span className="block text-xs text-amber-700 dark:text-amber-300 break-words">{state[r.tx.id]}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
