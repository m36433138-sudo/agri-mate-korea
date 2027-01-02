import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowRightLeft, PencilLine, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { NO_BUYER, invalidateLedgerMoves, type LedgerDeleteRow, type LedgerMoveRow } from "@/components/customers/ledgerData";
import { editChanges } from "@/lib/ledgerEdit";
import { dayRange } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

/** 옮긴 거래 되돌리기 (알림의 「되돌리기」와 기록 창이 같이 쓴다) */
export async function undoMove(id: string, after: () => void) {
  const { data, error } = await db.rpc("undo_ledger_move", { p_move: id });
  if (error) { toast.error("되돌리지 못했어요", { description: error.message }); return; }
  after();
  const skipped = Number(data?.skipped ?? 0);
  toast.success("원래 고객 장부로 되돌렸어요", { description: skipped ? `${skipped}건은 그 뒤에 바뀌어서 그대로 뒀어요.` : undefined });
}

/** 지운 거래 되살리기 · 고친 거래 되돌리기 */
export async function undoDelete(id: string, after: () => void, act: "delete" | "edit" = "delete") {
  const { data, error } = await db.rpc("undo_ledger_delete", { p_id: id });
  if (error) { toast.error(act === "edit" ? "되돌리지 못했어요" : "되살리지 못했어요", { description: error.message }); return; }
  after();
  const skipped = Number(data?.skipped ?? 0);
  toast.success(act === "edit" ? "고치기 전으로 되돌렸어요" : "지운 거래를 되살렸어요", {
    description: [data?.after != null ? `잔액 ${signedWon(Number(data.after))}` : "", skipped ? `${skipped}줄은 그사이 천년경영에서 새로 가져와서 그대로 뒀어요.` : ""].filter(Boolean).join(" · ") || undefined,
  });
}

/** 이 고객 장부의 「고치고 옮기고 지운 기록」 + 되돌리기·되살리기 */
export function LedgerHistoryDialog({ open, onOpenChange, customer, moves, deletes, canManage, title = "고치고 옮기고 지운 기록", hint = "이 장부에서 고친 거래, 다른 고객에게 보냈거나 받아 온 거래, 지운 거래예요." }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string }; title?: string; hint?: string; moves: LedgerMoveRow[]; deletes: LedgerDeleteRow[]; canManage: boolean;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (id: string, ask: string, go: (id: string, after: () => void) => Promise<void>) => {
    if (!(await confirmAction(ask))) return;
    setBusy(id);
    await go(id, () => invalidateLedgerMoves(qc));
    setBusy(null);
  };
  const rows = [
    ...moves.map((m) => ({ id: m.id, at: m.moved_at, undone: m.undone_at, move: m, del: null })),
    ...deletes.map((d) => ({ id: d.id, at: d.deleted_at, undone: d.undone_at, move: null, del: d })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle>{title} · {customer.name}</DialogTitle>
          <DialogDescription>{hint}</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-2xl border">
          {rows.map(({ id, undone, move: m, del: d }) => m ? (
            <li key={id} className={cn("p-3 space-y-1 text-sm", undone && "opacity-60")}>
              <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
                <ArrowRightLeft className="h-3.5 w-3.5 text-muted-foreground" aria-label="옮김" /><span>{m.from_name}</span><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" /><span>{m.to_name}</span>
                <span className="ml-auto tabular-nums">{signedWon(m.amount)}</span>
              </p>
              <p className="text-xs text-muted-foreground">{dayRange(m.first_date, m.last_date)} 거래 {m.line_count}건{m.keep_tag ? " · 이름표 남김" : ""} · {m.moved_by_name ?? "시스템"} {kst(m.moved_at)}</p>
              {m.note && <p className="text-xs">{m.note}</p>}
              <p className="line-clamp-2 break-words text-xs text-muted-foreground">{m.lines.filter((l) => l.kind !== "carry").map((l) => l.label).filter(Boolean).join(", ")}</p>
              {m.undone_at ? <p className="text-xs font-medium">되돌렸어요 · {m.undone_by_name ?? ""} {kst(m.undone_at)}</p>
                : canManage && <Button size="sm" variant="outline" className="gap-1" disabled={busy === id} onClick={() => void run(id, `${m.to_name}님 장부로 옮긴 거래 ${m.line_count}건을 ${m.from_name === NO_BUYER ? "잇기 전으로" : `${m.from_name}님 장부로`} 되돌릴까요?`, undoMove)}><Undo2 className="h-4 w-4" />되돌리기</Button>}
            </li>
          ) : d && d.action === "edit" ? (
            <li key={id} className={cn("p-3 space-y-1 text-sm", undone && "opacity-60")}>
              <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
                <PencilLine className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /><span className="min-w-0 break-words">고친 거래 · {d.items[0]?.label}</span>
                {d.amount !== 0 && <span className="ml-auto tabular-nums">{d.amount > 0 ? "+" : ""}{signedWon(d.amount)}</span>}
              </p>
              <p className="text-xs text-muted-foreground">{dayRange(d.items[0]?.date ?? d.first_date, null)} 거래 · {d.deleted_by_name ?? "시스템"} {kst(d.deleted_at)}</p>
              {d.note && <p className="text-xs">{d.note}</p>}
              <p className="break-words text-xs text-muted-foreground">{editChanges(d.items[0]?.before, d.items[0]?.after).join(", ")}</p>
              {d.undone_at ? <p className="text-xs font-medium">되돌렸어요 · {d.undone_by_name ?? ""} {kst(d.undone_at)}</p>
                : canManage && <Button size="sm" variant="outline" className="gap-1" disabled={busy === id} onClick={() => void run(id, "고치기 전으로 되돌릴까요?", (x, after) => undoDelete(x, after, "edit"))}><Undo2 className="h-4 w-4" />되돌리기</Button>}
            </li>
          ) : d && (
            <li key={id} className={cn("p-3 space-y-1 text-sm", undone && "opacity-60")}>
              <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /><span>지운 거래</span>
                <span className="ml-auto tabular-nums">{signedWon(d.amount)}</span>
              </p>
              <p className="text-xs text-muted-foreground">{dayRange(d.first_date, d.last_date)} 거래 {d.line_count}건 · {d.deleted_by_name ?? "시스템"} {kst(d.deleted_at)}</p>
              {d.note && <p className="text-xs">{d.note}</p>}
              <p className="line-clamp-3 break-words text-xs text-muted-foreground">{d.items.map((i) => i.label).filter(Boolean).join(", ")}</p>
              {d.undone_at ? <p className="text-xs font-medium">되살렸어요 · {d.undone_by_name ?? ""} {kst(d.undone_at)}</p>
                : canManage && <Button size="sm" variant="outline" className="gap-1" disabled={busy === id} onClick={() => void run(id, `지운 거래 ${d.line_count}건을 되살릴까요?`, undoDelete)}><Undo2 className="h-4 w-4" />되살리기</Button>}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
