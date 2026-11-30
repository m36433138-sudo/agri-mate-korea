import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables, kstToday, usePromises } from "@/components/receivables/receivableData";
import { PromiseRowItem } from "@/components/receivables/PromiseRowItem";
import { quickDates, splitPromise } from "@/lib/promises";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const digits = (v: string) => Number(v.replace(/\D/g, "")) || 0;

/**
 * 입금 약속 적기: 손님이 「언제까지 얼마」 주기로 했는지. 여러 달에 나눠 주기로 했으면 매달 같은 날로 나눠 적는다.
 * 이 손님의 지난 약속도 같이 보고 미루거나 취소한다.
 */
export function PromiseDialog({ open, onOpenChange, customer, outstanding }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  customer?: { id: string; name: string } | null;
  outstanding?: number;
}) {
  const qc = useQueryClient();
  const today = kstToday();
  const [cust, setCust] = useState<{ id: string; name: string } | null>(customer ?? null);
  const [custText, setCustText] = useState(customer?.name ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [times, setTimes] = useState(1);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { data } = usePromises(cust?.id);
  const mine = (data?.views ?? []).filter((v) => v.customer_id === cust?.id).sort((a, b) => b.promised_on.localeCompare(a.promised_on));

  useEffect(() => {
    if (!open) return;
    setCust(customer ?? null); setCustText(customer?.name ?? "");
    setAmount(""); setDate(""); setTimes(1); setNote("");
  }, [open, customer]);

  const total = digits(amount);
  const plan = useMemo(() => (total > 0 && date ? splitPromise(total, times, date) : []), [total, date, times]);

  const save = async () => {
    if (!cust) return toast.error("고객을 골라 주세요");
    if (!plan.length) return toast.error("금액과 날짜를 적어 주세요");
    setBusy(true);
    try {
      const rows = plan.map((p, i) => ({ customer_id: cust.id, promised_on: p.promised_on, amount: p.amount, note: [note.trim(), plan.length > 1 ? `${i + 1}/${plan.length}회` : ""].filter(Boolean).join(" · ") || null }));
      const { error } = await db.from("receivable_promises").insert(rows);
      if (error) throw new Error(error.message);
      toast.success(plan.length > 1 ? `약속 ${plan.length}번을 적었어요` : "약속을 적었어요");
      invalidateReceivables(qc);
      setAmount(""); setDate(""); setTimes(1); setNote("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-primary" />입금 약속{cust ? ` · ${cust.name}` : ""}</DialogTitle>
          <DialogDescription>손님이 언제까지 얼마를 주기로 했는지 적어요. 들어온 돈(천년경영 원장·앱 입금)으로 지켰는지 저절로 표시돼요.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 min-w-0">
          {!customer && (
            <div className="space-y-1.5">
              <Label>고객</Label>
              <CustomerSearchInput value={custText} onChange={(v) => { setCustText(v); if (cust && v !== cust.name) setCust(null); }} onSelect={(c) => { setCust({ id: c.id, name: c.name }); setCustText(c.name); }} placeholder="고객 이름·전화로 찾기" />
            </div>
          )}
          {outstanding != null && outstanding > 0 && <p className="text-sm">남은 미수 <b className="tabular-nums">{won(outstanding)}</b></p>}

          <div className="space-y-1.5">
            <Label>얼마</Label>
            <Input inputMode="numeric" value={total ? total.toLocaleString("ko-KR") : ""} onChange={(e) => setAmount(e.target.value)} placeholder="예: 3,000,000" />
            {outstanding != null && outstanding > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {[["전액", outstanding], ["절반", Math.round(outstanding / 2 / 1000) * 1000]].map(([l, v]) => (
                  <button key={l} type="button" onClick={() => setAmount(String(v))} className="h-8 px-3 rounded-full border text-xs">{l} {won(Number(v))}</button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>언제까지</Label>
            <Input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
            <div className="flex flex-wrap gap-1.5">
              {quickDates(today).map((q) => (
                <button key={q.label} type="button" onClick={() => setDate(q.date)} aria-pressed={date === q.date}
                  className={cn("h-8 px-3 rounded-full border text-xs", date === q.date && "border-primary bg-primary/10 text-primary font-semibold")}>{q.label}</button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>나눠서</Label>
            <Select value={String(times)} onValueChange={(v) => setTimes(Number(v))}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>{[1, 2, 3, 4, 5, 6, 10, 12].map((n) => <SelectItem key={n} value={String(n)}>{n === 1 ? "한 번에" : `${n}번 (매달)`}</SelectItem>)}</SelectContent>
            </Select>
            {plan.length > 1 && (
              <ul className="rounded-xl bg-muted/50 px-3 py-2 text-xs tabular-nums space-y-0.5">
                {plan.map((p, i) => <li key={i} className="flex justify-between"><span>{i + 1}회 · {p.promised_on}</span><span>{won(p.amount)}</span></li>)}
              </ul>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>메모</Label>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 벼 수매 대금 들어오면 / 아들이 대신 입금" />
          </div>

          {cust && mine.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">이 손님 약속</p>
              <ul className="rounded-2xl border divide-y">
                {mine.map((v) => <PromiseRowItem key={v.id} v={v} showCustomer={false} />)}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>닫기</Button>
          <Button onClick={save} disabled={busy || !cust || !plan.length} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}약속 적기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
