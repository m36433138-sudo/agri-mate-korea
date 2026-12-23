import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables, kstToday, useLedgerSwitchDate, useMjSyncState } from "@/components/receivables/receivableData";
import { fixCall, fixReasons, mjAhead, type FixReason } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { CUSTOMER_PAYMENT_METHODS } from "@/types/workspace";
import { cn } from "@/lib/utils";

const digits = (v: string) => v.replace(/[^\d]/g, "");
const chip = (on: boolean) => cn("h-9 rounded-full border px-3.5 text-sm", on ? "border-primary bg-primary text-primary-foreground font-semibold" : "hover:bg-muted");

/**
 * 미수 정정: 맞는 잔액을 적으면 차이를 계산하고, 까닭을 고르면 그에 맞는 전표(입금·할인·빼기·더하기)로 적는다.
 * 숫자만 고치지 않고 거래로 남겨서 원장과 잔액이 늘 같다. 「다른 분 거래예요」는 옮기기 창으로 넘긴다.
 */
export function ReceivableFixDialog({ open, onOpenChange, customer, balance, onMove, onDelete }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string }; balance: number;
  /** 「다른 분 거래예요」 → 옮기기 */
  onMove: () => void;
  /** 「잘못·두 번 올렸어요」 → 그 거래를 찾아 지우기 */
  onDelete: () => void;
}) {
  const qc = useQueryClient();
  const { data: switchDate } = useLedgerSwitchDate();
  const { data: sync } = useMjSyncState();
  const [right, setRight] = useState("");
  const [reason, setReason] = useState<FixReason | null>(null);
  const [date, setDate] = useState(kstToday());
  const [method, setMethod] = useState("통장");
  const [item, setItem] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setRight(""); setReason(null); setDate(kstToday()); setMethod("통장"); setItem(""); setMemo(""); } }, [open, customer.id]);

  const diff = right === "" ? 0 : Number(right) - balance;
  const reasons = fixReasons(diff);
  const picked = reasons.find((r) => r.id === reason) ?? null;
  const call = picked && picked.id !== "other" ? fixCall({ customerId: customer.id, diff, reason: picked.id, date, method, item, memo: memo.trim() }) : null;
  const before = !!switchDate && date < switchDate;
  const missing = right === "" ? "맞는 잔액을 적어 주세요" : !diff ? "지금 잔액과 같아요" : !picked ? "왜 다른지 골라 주세요"
    : before ? `장부 전환일(${switchDate}) 전 날짜는 천년경영에 적어 주세요` : typeof call === "string" ? call : null;

  const save = async () => {
    if (missing) return toast.error(missing);
    if (!call || typeof call === "string") return;
    setBusy(true);
    const { error } = await db.rpc(call.rpc, { p: call.p });
    setBusy(false);
    if (error) return toast.error("정정하지 못했어요", { description: error.message });
    invalidateReceivables(qc);
    toast.success(`${customer.name}님 잔액을 ${signedWon(Number(right))}으로 맞췄어요`, { description: "거래 원장에 줄로 남았어요. 그 줄을 누르면 고치거나 지울 수 있어요." });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>미수 정정 · {customer.name}</DialogTitle>
          <DialogDescription>맞는 잔액을 적고 왜 다른지 고르면 원장에 거래로 남겨요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {mjAhead(switchDate, sync?.asOf) && (
            <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
              {switchDate}부터 올린 천년경영 거래가 아직 미수금에 안 들어가 있어요. 천년경영에는 맞게 적혀 있으면 정정하지 말고, 미수금 관리에서 「천년경영에 맞추기」를 먼저 눌러 주세요. 안 그러면 두 번 고쳐져요.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-muted/50 px-3 py-2"><p className="text-xs text-muted-foreground">지금 잔액</p><p className="font-bold tabular-nums">{signedWon(balance)}</p></div>
            <div className="space-y-1"><Label htmlFor="fix-right" className="text-xs">맞는 잔액</Label>
              <Input id="fix-right" inputMode="numeric" className="h-10 tabular-nums font-semibold" value={right === "" ? "" : Number(right).toLocaleString("ko-KR")} placeholder="0"
                onChange={(e) => { setRight(digits(e.target.value)); setReason(null); }} /></div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(right === "0")} onClick={() => { setRight("0"); setReason(null); }}>0원 (다 받음)</button>
          </div>
          {diff !== 0 && (
            <div className="space-y-2">
              <p className="text-sm">지금보다 <b className={cn("tabular-nums", diff < 0 ? "text-sky-700 dark:text-sky-300" : "text-rose-600 dark:text-rose-400")}>{signedWon(Math.abs(diff))}</b> {diff < 0 ? "줄어요" : "늘어요"}. 왜 다른가요?</p>
              <div className="grid grid-cols-2 gap-2">
                {reasons.map((r) => (
                  <button key={r.id} type="button" aria-pressed={reason === r.id}
                    onClick={() => { if (r.id === "other") { onOpenChange(false); onMove(); } else setReason(r.id); }}
                    className={cn("rounded-2xl border px-3 py-2.5 text-left", reason === r.id ? "border-primary bg-primary/[0.06] ring-1 ring-primary" : "hover:bg-muted/50")}>
                    <span className="block text-sm font-semibold">{r.label}</span><span className="block text-xs text-muted-foreground">{r.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {picked && (
            <div className="space-y-3">
              {picked.id === "wrong" && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-muted/50 p-3 text-sm">
                  <span className="min-w-0 flex-1">잘못 올린 거래가 원장에 보이면 그 거래를 지우는 게 깔끔해요.</span>
                  <Button type="button" size="sm" variant="outline" className="bg-background" onClick={() => { onOpenChange(false); onDelete(); }}>거래 골라 지우기</Button>
                </div>
              )}
              {(picked.id === "missing" || picked.id === "wrong") && (
                <div className="space-y-1.5"><Label htmlFor="fix-item">{picked.id === "missing" ? "무슨 거래예요?" : "무슨 거래를 잘못 올렸어요? (안 적어도 돼요)"}</Label>
                  <Input id="fix-item" value={item} maxLength={100} onChange={(e) => setItem(e.target.value)} placeholder={picked.id === "missing" ? "예: 엔진오일 교환" : "예: 12/8 로우더 두 번 적음"} /></div>
              )}
              {(picked.id === "paid" || picked.id === "refund") && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="결제 방법">
                  {CUSTOMER_PAYMENT_METHODS.map((m) => <button key={m} type="button" aria-pressed={method === m} className={chip(method === m)} onClick={() => setMethod(m)}>{m}</button>)}
                </div>
              )}
              <div className="grid grid-cols-[auto_1fr] gap-3">
                <div className="space-y-1.5"><Label htmlFor="fix-date">날짜</Label><Input id="fix-date" type="date" className="w-40" value={date} min={switchDate ?? undefined} onChange={(e) => setDate(e.target.value)} /></div>
                <div className="space-y-1.5 min-w-0"><Label htmlFor="fix-memo">메모</Label><Input id="fix-memo" value={memo} maxLength={150} onChange={(e) => setMemo(e.target.value)} placeholder="안 적어도 돼요" /></div>
              </div>
              {before && <p className="text-xs text-destructive">장부 전환일({switchDate}) 전 날짜예요. 그 전 거래는 천년경영에 넣어 주세요.</p>}
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={() => void save()} aria-disabled={!!missing} disabled={busy} className={cn("gap-1.5", missing && "opacity-60")}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}정정하기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
