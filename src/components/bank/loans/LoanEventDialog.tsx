import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { won } from "@/components/purchases/purchaseData";
import {
  EVENT_KINDS, emptyEventForm, eventPayload, eventProblems, formRate, loanTitle, pct, suggestExtension, suggestRateDate,
  type EventForm, type LoanEventKind, type LoanRow,
} from "@/lib/loans";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { Chip, MoneyInput } from "../BankParts";
import { invalidateLoans, loanRpc } from "./loanData";

function startForm(kind: LoanEventKind, loan: LoanRow, today: string): EventForm {
  if (kind === "금리변경") return emptyEventForm(kind, suggestRateDate(loan, today));
  if (kind === "만기연장") return { ...emptyEventForm(kind, today < loan.maturity_date ? today : loan.maturity_date), new_maturity: suggestExtension(loan.maturity_date) };
  return emptyEventForm(kind, today);
}

/** 대출 기록 하나: 이자 냄 · 원금 갚음 · 더 빌림 · 금리 바뀜 · 만기 연장 */
export function LoanEventDialog({ loan, initialKind, onClose }: { loan: LoanRow; initialKind: LoanEventKind; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayKst();
  const [f, setF] = useState<EventForm>(() => startForm(initialKind, loan, today));
  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const problems = eventProblems(f, loan);
  const rate = formRate(f);
  const kindMeta = EVENT_KINDS.find((k) => k.value === f.kind)!;

  const save = useMutation({
    mutationFn: () => loanRpc<string>("add_loan_event", { p: eventPayload(f, loan.id) }),
    onSuccess: () => { invalidateLoans(qc); toast.success(`${kindMeta.label} 기록을 남겼어요`); onClose(); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-md max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="대출 기록" onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-6")}>
          <p className="text-sm text-muted-foreground break-words">{loanTitle(loan)}{loan.account_tail ? ` (…${loan.account_tail})` : ""} · 남은 대출 <b className="text-foreground tabular-nums">{won(loan.balance)}</b></p>
          <div className="space-y-1.5">
            <Label>무슨 기록인가요</Label>
            <div className="flex flex-wrap gap-2">
              {EVENT_KINDS.map((k) => <Chip key={k.value} on={f.kind === k.value} onClick={() => setF(startForm(k.value, loan, today))}>{k.label}</Chip>)}
            </div>
            <p className="text-xs text-muted-foreground">{kindMeta.hint}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="le-date">{f.kind === "금리변경" ? "새 금리가 적용되는 날" : f.kind === "만기연장" ? "연장한 날" : "날짜"}</Label>
            <Input id="le-date" type="date" value={f.event_date} onChange={(e) => set("event_date", e.target.value)} />
          </div>
          {(f.kind === "이자" || f.kind === "상환" || f.kind === "추가대출") && (
            <div className="space-y-1">
              <Label>{f.kind === "이자" ? "낸 이자" : f.kind === "상환" ? "갚은 원금" : "더 빌린 돈"}</Label>
              <MoneyInput label="금액" value={f.amount} onChange={(v) => set("amount", v)} />
              {f.kind === "상환" && <button type="button" className="text-xs text-primary underline underline-offset-2" onClick={() => set("amount", loan.balance.toLocaleString("ko-KR"))}>남은 대출 전부 갚음</button>}
            </div>
          )}
          {f.kind === "금리변경" && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="min-w-0 space-y-1"><Label htmlFor="le-base">기준 금리</Label><Input id="le-base" value={f.base_rate} inputMode="decimal" maxLength={7} onChange={(e) => set("base_rate", e.target.value.replace(/[^0-9.]/g, ""))} placeholder="%" /></div>
                <div className="min-w-0 space-y-1"><Label htmlFor="le-spread">가산 금리</Label><Input id="le-spread" value={f.spread} inputMode="decimal" maxLength={7} onChange={(e) => set("spread", e.target.value.replace(/[^0-9.]/g, ""))} placeholder="%" /></div>
                <div className="min-w-0 space-y-1"><Label htmlFor="le-rate">적용 금리</Label><Input id="le-rate" value={f.applied_rate} inputMode="decimal" maxLength={7} onChange={(e) => set("applied_rate", e.target.value.replace(/[^0-9.]/g, ""))} placeholder={rate != null && !f.applied_rate ? String(rate) : "%"} /></div>
              </div>
              <p className="text-xs text-muted-foreground">{rate != null ? `${pct(rate)}로 적어요. ` : ""}은행 「금리 변동 안내」에 적힌 기준·가산 금리를 그대로 옮기면 돼요.</p>
            </>
          )}
          {f.kind === "만기연장" && (
            <div className="space-y-1">
              <Label htmlFor="le-new">새 만기일</Label>
              <Input id="le-new" type="date" value={f.new_maturity} onChange={(e) => set("new_maturity", e.target.value)} />
              <p className="text-xs text-muted-foreground">지금 만기 {loan.maturity_date} · 알림도 새 만기일로 다시 맞춰요</p>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="le-memo">메모 (선택)</Label>
            <Input id="le-memo" value={f.memo} maxLength={200} onChange={(e) => set("memo", e.target.value)} placeholder={f.kind === "금리변경" ? "예: 은행 문자로 안내받음" : ""} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
