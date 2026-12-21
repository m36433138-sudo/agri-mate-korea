import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { won } from "@/components/purchases/purchaseData";
import { CASH_BRANCHES, type CashBranch } from "@/lib/cashBookSheet";
import { Chip, MoneyInput } from "./BankParts";
import { invalidateCash, saveCashOpening, type CashSummary } from "./cashData";

/** 기초 잔액 (관리자): 시트를 가져오지 않는 지점의 시작 시재를 적거나, 가져온 기초 잔액을 바로잡는다 */
export function CashOpeningDialog({ settings, initialBranch, onClose }: { settings: CashSummary[]; initialBranch: CashBranch; onClose: () => void }) {
  const [branch, setBranch] = useState<CashBranch>(initialBranch);
  const current = settings.find((s) => s.branch === branch);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="text-left">
          <DialogTitle>현금 기초 잔액</DialogTitle>
          <DialogDescription>기초 날짜 첫 거래 전에 있던 현금이에요. 그 전 날짜는 적을 수 없어요.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1.5" role="group" aria-label="지점">{CASH_BRANCHES.map((b) => <Chip key={b} on={branch === b} onClick={() => setBranch(b)}>{b}</Chip>)}</div>
        <OpeningForm key={branch} branch={branch} current={current} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function OpeningForm({ branch, current, onClose }: { branch: CashBranch; current?: CashSummary; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(current?.opening_date ?? "");
  const [amount, setAmount] = useState(current?.opening_date ? current.opening_balance.toLocaleString("ko-KR") : "");
  const value = Number(amount.replace(/,/g, "") || NaN);
  const save = useMutation({
    mutationFn: () => saveCashOpening(branch, !!current?.opening_date, date, value),
    onSuccess: () => { void invalidateCash(qc); toast.success(`${branch} 기초 잔액을 ${won(value)}으로 적었어요`); onClose(); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  return (
    <div className="space-y-3">
      <div className="space-y-1.5"><Label htmlFor="cash-open-date">기초 날짜</Label><Input id="cash-open-date" type="date" className="h-11" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="space-y-1.5"><p className="text-sm font-medium">기초 잔액</p><MoneyInput label="기초 잔액" minus value={amount} onChange={setAmount} className="h-11" /></div>
      <Button className="w-full h-11" disabled={!date || !Number.isFinite(value) || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "저장 중..." : "저장"}</Button>
    </div>
  );
}
