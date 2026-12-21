import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Note, Warn } from "@/components/accounting/AccParts";
import { useCloseState } from "@/components/accounting/closeData";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { kstToday, won } from "@/components/purchases/purchaseData";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { CASH_BRANCHES, type CashBranch, type CashDirection, type CashEntry } from "@/lib/cashBookSheet";
import { isClosedDate, krDate } from "@/lib/monthClose";
import { cn } from "@/lib/utils";
import { Chip, MoneyInput } from "./BankParts";
import { deleteCashEntry, invalidateCash, saveCashEntry, type CashSummary } from "./cashData";

type Props = { entry: CashEntry | null; branch: CashBranch | null; settings: CashSummary[]; canManage: boolean; onClose: () => void };

/** 현금 거래 적기·고치기. 조회만 하는 직원에게는 내용만 보여 준다 */
export function CashEntryDialog(p: Props) {
  return p.canManage ? <CashForm {...p} /> : p.entry ? <CashDetail entry={p.entry} onClose={p.onClose} /> : null;
}

const SOURCE = { app: "앱에서 적음", sheet_import: "구글 시트", excel_import: "엑셀 파일" } as const;

function CashDetail({ entry: e, onClose }: { entry: CashEntry; onClose: () => void }) {
  const rows = [["날짜", e.entry_date], ["지점", e.branch], ["구분", e.category], ["거래처", e.counterparty], ["비고", e.memo], ["들어온 길", SOURCE[e.source]], ["적은 사람", e.created_by_name]];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[88vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="text-left">
          <DialogTitle className="break-words pr-6">{e.description}</DialogTitle>
          <DialogDescription className="text-lg font-extrabold tabular-nums text-foreground break-all">{e.direction === "in" ? "+" : "−"}{won(e.amount)}</DialogDescription>
        </DialogHeader>
        <dl className="text-sm space-y-1.5">
          {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="text-right break-words min-w-0">{v}</dd></div>)}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

function CashForm({ entry, branch: startBranch, settings, onClose }: Props) {
  const qc = useQueryClient(), today = kstToday();
  const [branch, setBranch] = useState<CashBranch | null>(entry?.branch ?? startBranch);
  const [date, setDate] = useState(entry?.entry_date ?? today);
  const [direction, setDirection] = useState<CashDirection>(entry?.direction ?? "out");
  const [amount, setAmount] = useState(entry ? entry.amount.toLocaleString("ko-KR") : "");
  const [category, setCategory] = useState(entry?.category ?? "");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [counterparty, setCounterparty] = useState(entry?.counterparty ?? "");
  const [memo, setMemo] = useState(entry?.memo ?? "");
  const [sure, setSure] = useState(false);
  const { data: close } = useCloseState();
  const guard = useUnsavedGuard({ open: true, snapshot: JSON.stringify([branch, date, direction, amount, category, description, counterparty, memo]), onClose });
  // 마감한 날짜의 거래는 적요·거래처·비고만 고칠 수 있다 (0117 이 DB에서도 막는다)
  const locked = !!entry && isClosedDate(entry.entry_date, close);
  const value = Number(amount.replace(/,/g, "")), opening = settings.find((s) => s.branch === branch)?.opening_date;

  const problems: string[] = [];
  if (!branch) problems.push("지점을 골라 주세요");
  if (!date) problems.push("날짜를 넣어 주세요");
  else if (!locked) {
    if (date > today) problems.push("오늘보다 뒤 날짜는 적을 수 없어요");
    if (isClosedDate(date, close)) problems.push(`${krDate(close!.closed_through!)}까지 월마감했어요. 그 뒤 날짜로 적거나 관리자에게 마감을 열어 달라고 해 주세요`);
    if (opening && date < opening) problems.push(`${branch} 현금 출납부는 ${krDate(opening)}부터예요`);
  }
  if (!(value > 0)) problems.push("금액을 넣어 주세요");
  if (!description.trim()) problems.push("적요를 넣어 주세요");

  const done = (msg: string) => { void invalidateCash(qc); toast.success(msg); onClose(); };
  const save = useMutation({
    mutationFn: () => {
      const words = { description: description.trim(), counterparty: counterparty.trim() || null, memo: memo.trim() || null };
      return saveCashEntry(entry?.id ?? null, locked ? words : { ...words, branch: branch!, entry_date: date, direction, amount: value, category: category.trim() || null });
    },
    onSuccess: () => done(entry ? "고쳤어요" : `${branch} 현금 ${direction === "in" ? "입금" : "출금"} ${won(value)}을 적었어요`),
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  const remove = useMutation({
    mutationFn: () => deleteCashEntry(entry!.id),
    onSuccess: () => done("지웠어요"),
    onError: (e: Error) => toast.error("지우지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) guard.requestClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={entry ? "현금 거래 고치기" : "현금 적기"} onClose={guard.requestClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0 || save.isPending || remove.isPending} blockedReasons={problems} />
        <DialogDescription className="sr-only">현금이 들어오거나 나간 것을 적어요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          {locked && <Warn>{krDate(entry!.entry_date)}은 월마감한 기간이라 적요·거래처·비고만 고칠 수 있어요. 금액이나 날짜를 고치거나 지우려면 관리자가 세무·마감 → 월마감에서 그 기간을 다시 열어야 해요.</Warn>}
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">지점</p>
            <div className="flex gap-1.5" role="group" aria-label="지점">{CASH_BRANCHES.map((b) => <Chip key={b} on={branch === b} disabled={locked} onClick={() => setBranch(b)}>{b}</Chip>)}</div>
          </div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="입금 출금">
            {([["in", "들어온 돈 (입금)"], ["out", "나간 돈 (출금)"]] as const).map(([d, label]) => (
              <button key={d} type="button" aria-pressed={direction === d} disabled={locked} onClick={() => setDirection(d)}
                className={cn("min-h-11 rounded-xl border px-2 py-2 text-sm font-semibold disabled:opacity-50", direction === d ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>{label}</button>
            ))}
          </div>
          <div className="space-y-1.5"><Label htmlFor="cash-date">날짜</Label><Input id="cash-date" type="date" className="h-11" value={date} max={today} min={opening ?? undefined} disabled={locked} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="space-y-1.5"><p className="text-sm font-medium">금액</p><MoneyInput label="금액" value={amount} onChange={setAmount} disabled={locked} className="h-12 text-lg font-bold" /></div>
          <div className="space-y-1.5"><Label htmlFor="cash-desc">적요</Label><Input id="cash-desc" className="h-11" maxLength={300} placeholder="무엇 때문에 오간 돈인지" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="cash-party">거래처 (선택)</Label><Input id="cash-party" className="h-11" maxLength={100} value={counterparty} onChange={(e) => setCounterparty(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="cash-cat">구분 (선택)</Label><Input id="cash-cat" className="h-11" maxLength={60} placeholder="예: 식대, 유류비" value={category} disabled={locked} onChange={(e) => setCategory(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="cash-memo">비고 (선택)</Label><Textarea id="cash-memo" rows={2} maxLength={500} value={memo} onChange={(e) => setMemo(e.target.value)} /></div>
          <Note>현금 출납부에만 적혀요. 지출 관리나 미수금에 넣을 것은 그 화면에서 따로 적어 주세요.</Note>
          {entry && <p className="text-xs text-muted-foreground">{SOURCE[entry.source]}{entry.created_by_name ? ` · ${entry.created_by_name}` : ""}{entry.sheet_balance != null ? ` · 시트 잔액 ${won(entry.sheet_balance)}` : ""}</p>}
          {entry && !locked && (sure ? (
            <div className="rounded-xl bg-muted/50 p-3 space-y-2 text-sm">
              <p>이 거래를 지울까요? 잔액이 바로 바뀌고 휴지통에서 되살릴 수 없어요.</p>
              <div className="flex gap-2 justify-end"><Button size="sm" variant="ghost" onClick={() => setSure(false)}>그만두기</Button><Button size="sm" variant="destructive" disabled={remove.isPending || save.isPending} onClick={() => remove.mutate()}>지우기</Button></div>
            </div>
          ) : <Button variant="outline" className="text-destructive" onClick={() => setSure(true)}><Trash2 className="h-4 w-4 mr-1" />이 거래 지우기</Button>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
