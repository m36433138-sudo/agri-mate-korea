import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, Tractor, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateLedgerMoves, useCustomerLedger } from "@/components/customers/ledgerData";
import { BalanceLine, CarryAsk, LedgerPickList, type MjState } from "@/components/customers/LedgerPickList";
import { undoDelete } from "@/components/customers/LedgerHistoryDialog";
import { newBookView } from "@/lib/customerLedger";
import { carryNote, deleteItems, deleteNotes, machineActText, mjKeepNote, moveKeys, type DeleteResult } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

/** 지우면 어떻게 되는지: 잔액, 같이 지워지는 것, 기계 (원장·기계 화면의 지우기 창이 같이 쓴다) */
export function DeletePreview({ name, p, notes = [] }: { name: string; p: DeleteResult; notes?: string[] }) {
  return (
    <>
      {p.before != null && p.after != null && <BalanceLine name={name} before={p.before} after={p.after} />}
      {p.together.length > 0 && (
        <div className="space-y-0.5">
          <p className="text-xs font-semibold">같이 지워지는 것</p>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {p.together.map((t, i) => <li key={i} className="flex gap-2"><span className="min-w-0 flex-1 break-words">{t.label}</span>{t.amount !== 0 && <span className="shrink-0 tabular-nums">{signedWon(t.amount)}</span>}</li>)}
          </ul>
        </div>
      )}
      {p.machines.map((m) => <p key={m.machine_id} className="flex gap-1.5 text-xs"><Tractor className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />{machineActText(m)}</p>)}
      {notes.map((n) => <p key={n} className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{n}</p>)}
    </>
  );
}

/**
 * 잘못 넣은 거래 지우기: 고른 거래를 처음부터 안 넣은 것처럼 되돌린다 (delete_ledger_lines).
 * 지우기 전에 잔액·같이 지워지는 것·기계가 어떻게 되는지 미리 보여 주고, 지운 뒤에는 「되살리기」로 돌릴 수 있다.
 * dates: 그 날들의 거래만, only: 그 거래만 미리 고른 채로 연다. 여러 건이면 직접 골라야 지워진다.
 */
export function LedgerDeleteDialog({ open, onOpenChange, customer, dates, only }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string }; dates?: string[]; only?: string;
}) {
  const qc = useQueryClient();
  const { data, isLoading } = useCustomerLedger(customer.id, open);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [state, setState] = useState<MjState>("auto");
  const [busy, setBusy] = useState(false);
  const dateKey = dates?.join(",") ?? "";

  const items = useMemo(() => {
    const days = dateKey ? new Set(dateKey.split(",")) : null;
    return deleteItems(newBookView(data?.lines ?? [])).filter((i) => (days ? days.has(i.date) : !i.blocked))
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }, [data, dateKey]);
  const loaded = !!data;
  const ready = useRef(false);
  useEffect(() => {
    if (!open) { ready.current = false; return; }
    if (!loaded || ready.current) return;
    ready.current = true;
    setNote(""); setState("auto");
    const free = items.filter((i) => !i.blocked);
    setPicked(new Set(only ? [only] : dateKey && free.length === 1 ? [free[0].id] : []));
  }, [open, loaded, items, only, dateKey]);

  const chosen = items.filter((i) => picked.has(i.id));
  const keys = moveKeys(chosen);
  const total = chosen.reduce((s, i) => s + i.amount, 0);
  const preview = useQuery({
    queryKey: ["ledger-delete-preview", customer.id, [...keys].sort().join("|"), state],
    enabled: open && keys.length > 0 && !busy,
    retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const { data: r, error } = await db.rpc("delete_ledger_lines", { p: { customer_id: customer.id, keys, mj_state: state, dry: true } });
      if (error) throw new Error(error.message);
      return r as DeleteResult;
    },
  });
  const p = preview.data;
  const missing = !keys.length ? "지울 거래를 골라 주세요" : preview.error ? (preview.error as Error).message : p?.ask ? "천년경영에서도 지웠는지 골라 주세요" : null;

  const save = async () => {
    if (missing) return toast.error(missing);
    if (!p) return;
    setBusy(true);
    const { data: r, error } = await db.rpc("delete_ledger_lines", { p: { customer_id: customer.id, keys, mj_state: state, note } });
    setBusy(false);
    if (error) return toast.error("지우지 못했어요", { description: error.message });
    const res = r as DeleteResult;
    invalidateLedgerMoves(qc);
    toast.success(`거래 ${res.line_count}건을 지웠어요`, {
      description: `${customer.name} 잔액 ${signedWon(res.after ?? 0)} · 「고치고 옮기고 지운 기록」에서도 되살릴 수 있어요`,
      duration: 10_000, action: { label: "되살리기", onClick: () => void undoDelete(res.delete_id!, () => invalidateLedgerMoves(qc)) },
    });
    onOpenChange(false);
  };
  const mj = chosen.some((i) => i.lines[0].source === "mjsoft");
  const flip = (ids: string[], on: boolean) => { setState("auto"); setPicked((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; }); };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[92vh] flex flex-col gap-3 overflow-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>잘못 넣은 거래 지우기</DialogTitle>
          <DialogDescription>{customer.name}님 장부에서 고른 거래를 처음부터 안 넣은 것처럼 지워요. 지운 뒤에도 되살릴 수 있어요.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden space-y-4 -mx-1 px-1">
          <section className="space-y-2">
            <p className="text-sm font-semibold">지울 거래를 골라 주세요</p>
            <LedgerPickList key={`${customer.id}${open}`} items={items} picked={picked} onFlip={flip} loading={isLoading} empty="지울 수 있는 거래가 없어요." />
          </section>
          {keys.length > 0 && (
            <section className="rounded-2xl bg-muted/50 p-3 space-y-2 text-sm" aria-live="polite">
              {preview.isFetching && !p ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />지우면 어떻게 되는지 계산하는 중…</p>
                : preview.error ? <p className="text-destructive">{(preview.error as Error).message}</p>
                : p && (
                  <>
                    <DeletePreview name={`${customer.name} 잔액`} p={p} notes={[...deleteNotes(chosen), ...[carryNote(p, "delete"), mj ? mjKeepNote("delete") : null].filter((v): v is string => !!v)]} />
                    <CarryAsk act="delete" ask={p.ask} state={state} onState={setState} />
                  </>
                )}
            </section>
          )}
          <div className="space-y-1.5"><Label htmlFor="ledger-delete-note">메모 (안 적어도 돼요)</Label><Input id="ledger-delete-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 판매가를 잘못 넣어서 다시 넣음" /></div>
        </div>
        <DialogFooter className="gap-2 sm:items-center">
          <p className="mr-auto text-sm text-muted-foreground">고른 거래 {chosen.length}건 · <b className="tabular-nums text-foreground">{signedWon(total)}</b></p>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button variant="destructive" onClick={() => void save()} aria-disabled={!!missing} disabled={busy || (!missing && !p)} className={cn("gap-1.5", missing && "opacity-60")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}지우기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
