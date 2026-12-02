import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { dayBefore, invalidateReceivables, useLedgerSwitchDate } from "@/components/receivables/receivableData";

/**
 * 장부 전환일 안내: 이 날 전은 천년경영 잔액(고객마다 이월), 이 날부터는 CSGM 거래 원장이 장부.
 * 관리자는 날짜를 바꿀 수 있다 (바꾸면 원장 줄·잔액을 다시 만든다).
 */
export function LedgerSwitchChip({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const { data: switchDate } = useLedgerSwitchDate();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  if (!switchDate) return null;
  const [, m, d] = switchDate.split("-").map(Number);

  const save = async () => {
    if (!date || date === switchDate) { setOpen(false); return; }
    if (!confirm(`장부 전환일을 ${date}로 바꿀까요?\n그 전날까지는 천년경영 잔액을 이월로 쓰고, 그날부터의 CSGM 거래로 원장과 미수금을 다시 만들어요.`)) return;
    setBusy(true);
    const { data, error } = await db.rpc("set_ledger_switch_date", { p_date: date });
    setBusy(false);
    if (error) { toast.error("바꾸지 못했어요", { description: error.message }); return; }
    toast.success("장부 전환일을 바꿨어요", { description: `미수 ${Number(data?.customers ?? 0)}명 · ${Number(data?.outstanding ?? 0).toLocaleString("ko-KR")}원` });
    invalidateReceivables(qc);
    setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground">
      <CalendarClock className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <b className="text-foreground">장부 전환일 {m}월 {d}일</b> · {dayBefore(switchDate).slice(5).replace("-", "/")}까지는 천년경영 잔액이 이월이고, 그날부터는 수리·부품 판매·기계 판매·거래 입력·입금이 저장되는 순간 고객 거래 원장에 적혀 여기 잔액이 돼요.
      </span>
      {isAdmin && <Button size="sm" variant="ghost" className="h-7" onClick={() => { setDate(switchDate); setOpen(true); }}>바꾸기</Button>}
      <Dialog open={open} onOpenChange={(v) => !busy && setOpen(v)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>장부 전환일</DialogTitle>
            <DialogDescription>이 날 전 거래는 천년경영 기록을 따르고, 이 날부터는 CSGM 기록이 장부예요. 보통 한 번 정하면 바꾸지 않아요.</DialogDescription>
          </DialogHeader>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>취소</Button>
            <Button onClick={save} disabled={busy || !date}>{busy ? "다시 만드는 중…" : "바꾸기"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
