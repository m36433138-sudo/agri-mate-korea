import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables as refreshLedger } from "@/components/receivables/receivableData";
import { PAYMENT_METHODS } from "@/types/workspace";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const digits = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);


function MethodChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PAYMENT_METHODS.map((m) => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}
          className={cn("h-9 px-3 rounded-full border text-sm", value === m ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{m}</button>
      ))}
    </div>
  );
}

/**
 * 입금 처리: 받은 돈을 이 고객의 미수금에 넣는다 (천년경영 미수 → 직접·원장 입력 → 나머지 순).
 * 원장에는 「입금」 줄로 보이고 미수금 관리 잔액이 바로 줄어든다.
 */
export function LedgerPaymentDialog({ open, onOpenChange, customer, balance }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string }; balance: number;
}) {
  const qc = useQueryClient();
  const [date, setDate] = useState(kstToday());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("계좌이체");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setDate(kstToday()); setAmount(""); setMethod("계좌이체"); setNote(""); } }, [open]);
  const amt = digits(amount);

  const save = async () => {
    setBusy(true);
    try {
      const { data, error } = await db.rpc("record_customer_payment", { p: { customer_id: customer.id, amount: amt, paid_date: date, method, note } });
      if (error) throw new Error(error.message);
      toast.success(`${customer.name}님 입금 ${won(amt)} 처리했어요`, { description: `남은 미수 ${won(Number((data as { remaining: number }).remaining))} · 천년경영에도 입금을 넣어 주세요.` });
      refreshLedger(qc);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>입금 처리 · {customer.name}</DialogTitle>
          <DialogDescription>받은 돈을 미수금에서 빼요. 지금 잔액 <b className="text-foreground tabular-nums">{won(balance)}</b></DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>받은 금액</Label>
            <Input inputMode="numeric" value={amt ? amt.toLocaleString("ko-KR") : ""} onChange={(e) => setAmount(e.target.value)} placeholder="예: 1,000,000" />
            {balance > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setAmount(String(balance))} className="h-8 px-3 rounded-full border text-xs">잔액 전부 {won(balance)}</button>
              </div>
            )}
          </div>
          <div className="space-y-1.5"><Label>받은 날</Label><Input type="date" value={date} max={kstToday()} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>방법</Label><MethodChips value={method} onChange={setMethod} /></div>
          <div className="space-y-1.5"><Label>메모</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 농협 입금, 아들 이름으로" /></div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={save} disabled={busy || amt <= 0} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}입금 처리</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type SlipLine = { name: string; spec: string; qty: string; price: string };
const emptyLine = (): SlipLine => ({ name: "", spec: "", qty: "1", price: "" });
const QUICK = ["공임", "출장비", "부품", "엔진오일", "기계 잔금", "기타"];

/**
 * 거래 입력: 천년경영 매출 전표처럼 품목·규격·수량·단가를 줄마다 적는다.
 * 그 자리에서 받은 돈은 입금으로, 나머지는 외상(미수금)으로 남는다.
 */
export function LedgerSlipDialog({ open, onOpenChange, customer }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string };
}) {
  const qc = useQueryClient();
  const [date, setDate] = useState(kstToday());
  const [lines, setLines] = useState<SlipLine[]>([emptyLine()]);
  const [memo, setMemo] = useState("");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState("현금");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setDate(kstToday()); setLines([emptyLine()]); setMemo(""); setPaid(""); setMethod("현금"); } }, [open]);

  const amountOf = (l: SlipLine) => Math.round((Number(l.qty) || 0) * digits(l.price));
  const filled = lines.filter((l) => l.name.trim());
  const total = filled.reduce((s, l) => s + amountOf(l), 0);
  const paidAmt = Math.min(digits(paid), total);
  const set = (i: number, patch: Partial<SlipLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const quick = (name: string) => {
    const i = lines.findIndex((l) => !l.name.trim());
    if (i >= 0) set(i, { name }); else setLines((ls) => [...ls, { ...emptyLine(), name }]);
  };

  const save = async () => {
    if (!filled.length) return toast.error("품목을 한 줄 이상 적어 주세요");
    if (filled.some((l) => !(Number(l.qty) > 0))) return toast.error("수량을 확인해 주세요");
    setBusy(true);
    try {
      const { error } = await db.rpc("post_ledger_slip", { p: {
        customer_id: customer.id, entry_date: date, memo, paid: paidAmt, method,
        lines: filled.map((l) => ({ name: l.name.trim(), spec: l.spec.trim(), qty: Number(l.qty), unit_price: digits(l.price) })),
      } });
      if (error) throw new Error(error.message);
      toast.success(`${customer.name}님 거래 ${won(total)}을 넣었어요`, { description: total - paidAmt > 0 ? `외상 ${won(total - paidAmt)}은 미수금에 들어갔어요.` : "모두 받은 거래예요." });
      refreshLedger(qc);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>거래 입력 · {customer.name}</DialogTitle>
          <DialogDescription>천년경영 매출 전표처럼 적어요. 받은 돈은 입금으로, 나머지는 외상(미수금)으로 남아요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 min-w-0">
          <div className="space-y-1.5"><Label>거래일</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" /></div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {QUICK.map((q) => <button key={q} type="button" onClick={() => quick(q)} className="h-8 px-3 rounded-full border text-xs text-muted-foreground hover:text-foreground">+ {q}</button>)}
            </div>
            <div className="hidden sm:grid grid-cols-[1fr_7rem_4.5rem_7rem_6.5rem_2.25rem] gap-2 px-1 text-xs text-muted-foreground">
              <span>품목</span><span>규격</span><span>수량</span><span>단가</span><span className="text-right">금액</span><span />
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_7rem_4.5rem_7rem_6.5rem_2.25rem] gap-2 rounded-xl sm:rounded-none border sm:border-0 p-2 sm:p-0">
                <Input value={l.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="품목 (예: 공임, 엔진오일)" className="h-9 col-span-1" />
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 sm:hidden" aria-label="줄 빼기" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [emptyLine()]))}><Trash2 className="h-4 w-4" /></Button>
                <div className="col-span-2 grid grid-cols-3 gap-2 text-[11px] text-muted-foreground sm:hidden -mb-1"><span>규격</span><span>수량</span><span>단가</span></div>
                <div className="col-span-2 grid grid-cols-3 gap-2 sm:contents">
                  <Input value={l.spec} onChange={(e) => set(i, { spec: e.target.value })} placeholder="규격" className="h-9" />
                  <Input inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value.replace(/[^\d.]/g, "") })} placeholder="수량" className="h-9 tabular-nums" />
                  <Input inputMode="numeric" value={digits(l.price) ? digits(l.price).toLocaleString("ko-KR") : ""} onChange={(e) => set(i, { price: e.target.value })} placeholder="단가" className="h-9 tabular-nums" />
                </div>
                <p className="col-span-2 sm:col-span-1 text-right text-sm font-semibold tabular-nums self-center">{won(amountOf(l))}</p>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 hidden sm:inline-flex" aria-label="줄 빼기" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [emptyLine()]))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="h-4 w-4" />줄 추가</Button>
          </div>

          <div className="rounded-2xl bg-muted/50 p-3 space-y-3">
            <p className="flex items-baseline justify-between"><span className="text-sm text-muted-foreground">합계 (부가세 포함)</span><b className="text-lg tabular-nums">{won(total)}</b></p>
            <div className="space-y-1.5">
              <Label>그 자리에서 받은 돈</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input inputMode="numeric" value={digits(paid) ? digits(paid).toLocaleString("ko-KR") : ""} onChange={(e) => setPaid(e.target.value)} placeholder="0 (외상)" className="h-9 w-40 tabular-nums" />
                <button type="button" onClick={() => setPaid(String(total))} className="h-8 px-3 rounded-full border text-xs">전액 받음</button>
                <button type="button" onClick={() => setPaid("")} className="h-8 px-3 rounded-full border text-xs">외상</button>
              </div>
              {paidAmt > 0 && <MethodChips value={method} onChange={setMethod} />}
            </div>
            <p className="text-sm">외상(미수금) <b className={cn("tabular-nums", total - paidAmt > 0 && "text-rose-600 dark:text-rose-400")}>{won(total - paidAmt)}</b></p>
          </div>

          <div className="space-y-1.5"><Label>메모</Label><Textarea rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: YT5113A 엔진오일 교환, 다음 달 10일에 주기로 함" /></div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={save} disabled={busy || !filled.length} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}거래 넣기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
