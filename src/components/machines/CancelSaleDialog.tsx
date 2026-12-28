import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, MousePointerClick, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { DeletePreview } from "@/components/customers/LedgerDeleteDialog";
import { undoDelete } from "@/components/customers/LedgerHistoryDialog";
import { invalidateTradeLinks } from "@/components/machines/tradeLinkData";
import type { DeleteResult } from "@/lib/ledgerMove";
import { restoredNotes, type SaleRestored } from "@/lib/machineSale";
import { signedWon } from "@/lib/ledgerSlip";

/** 판매를 지워도 이미 받은 돈과 쓴 계약금은 그대로라, 잔액이 (−)가 되면 어디서 되돌리는지 알려 준다 */
const LEFT_OVER = "이미 받은 돈이나 쓴 계약금은 그대로 남아요. 이 판매에 계약금을 썼으면 고객 화면의 「맡아 둔 계약금」에서 「되돌리기」를 눌러 주세요";

type Result = DeleteResult & { restored: SaleRestored; sale: { date: string; price: number | null } };

/**
 * 판매 취소: 왜 취소하는지부터 묻는다.
 * 잘못 눌렀으면 판매 기록을 지우고 팔기 전 그대로(보관 위치·매입가까지) 되돌리고 (cancel_sale_mistake),
 * 손님이 돌려준 거면 환불을 적는 「판매 취소(반납)」 창으로 넘긴다 (onReturned).
 * 팔았다가 같은 날 다시 들여 재고에 있는 기계는 묻지 않고 바로 앞의 것을 보여 준다.
 */
export function CancelSaleDialog({ open, onOpenChange, machine, onReturned }: {
  open: boolean; onOpenChange: (v: boolean) => void; machine: { id: string; model_name: string; status: string | null }; onReturned?: () => void;
}) {
  const qc = useQueryClient();
  const ask = machine.status === "판매완료" && !!onReturned;
  const [mistake, setMistake] = useState(!ask);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setMistake(!ask); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: p, error } = useQuery({
    queryKey: ["cancel-sale-preview", machine.id], enabled: open && mistake && !busy, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("cancel_sale_mistake", { p: { machine_id: machine.id, dry: true } });
      if (error) throw new Error(error.message);
      return data as Result;
    },
  });
  const save = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("cancel_sale_mistake", { p: { machine_id: machine.id, note: "잘못 눌러서 판매 취소" } });
    setBusy(false);
    if (error) return toast.error("판매를 취소하지 못했어요", { description: error.message });
    const after = () => invalidateTradeLinks(qc);
    after();
    toast.success("판매 처리 전으로 되돌렸어요", { description: "잘못 취소했으면 기계 화면 「지운 기록」에서 되살려요", duration: 10_000, action: { label: "되살리기", onClick: () => void undoDelete((data as Result).delete_id!, after) } });
    onOpenChange(false);
  };
  const choice = (icon: typeof RotateCcw, title: string, hint: string, onClick: () => void) => {
    const Icon = icon;
    return (
      <button type="button" onClick={onClick} className="flex min-h-16 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left hover:bg-muted/60">
        <Icon className="h-5 w-5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
    );
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>{mistake ? "판매 처리 전으로 되돌리기" : "판매 취소"}</DialogTitle>
          <DialogDescription>{machine.model_name}{mistake ? (p ? ` · ${p.sale.date} ${p.sale.price ? signedWon(p.sale.price) : "가격 없음"} 판매` : "") : " · 왜 취소하세요?"}</DialogDescription>
        </DialogHeader>
        {!mistake ? (
          <div className="space-y-2">
            {choice(MousePointerClick, "판매 처리를 잘못 눌렀어요", "판매 기록을 지우고 팔기 전 그대로 되돌려요", () => setMistake(true))}
            {choice(RotateCcw, "손님이 기계를 돌려줬어요", "판매 기록은 남기고 돌려줄 돈을 적어요 (반납)", () => { onOpenChange(false); onReturned?.(); })}
          </div>
        ) : (
          <section className="space-y-2 rounded-2xl bg-muted/50 p-4 text-sm" aria-live="polite">
            {error ? <p className="text-destructive">{(error as Error).message}</p>
              : !p ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />어떻게 되는지 보는 중…</p>
              : <DeletePreview name="손님 잔액" p={p} notes={[...restoredNotes(p.restored), ...(p.after != null && p.after < 0 ? [LEFT_OVER] : [])]} />}
          </section>
        )}
        {mistake && (
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => (ask ? setMistake(false) : onOpenChange(false))}>{ask ? "뒤로" : "닫기"}</Button>
            <Button variant="destructive" className="gap-1.5" disabled={busy || !p || !!error} onClick={() => void save()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}판매 기록 지우기
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
