import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { dayBefore, kstToday, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { invalidateLedgerMoves } from "@/components/customers/ledgerData";
import { BalanceLine, CarryAsk, type MjState } from "@/components/customers/LedgerPickList";
import { undoDelete } from "@/components/customers/LedgerHistoryDialog";
import type { LedgerLine } from "@/lib/customerLedger";
import { changeField, editFields, editForm, editNotes, editProblem, editSet, toNum, type EditField, type EditForm, type EditResult } from "@/lib/ledgerEdit";
import { carryNote, mjKeepNote } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { CUSTOMER_PAYMENT_METHODS } from "@/types/workspace";
import { cn } from "@/lib/utils";

const LABEL: Record<EditField, string> = { date: "날짜", name: "품목 · 내용", spec: "규격", quantity: "수량", unit_price: "단가", total: "금액 (부가세 포함)", paid: "입금 금액", discount: "할인 금액", method: "입금 방법", pay_note: "메모" };
const MONEY: ReadonlySet<EditField> = new Set(["unit_price", "total", "paid", "discount"]);
/** 숫자 칸: 쉼표를 붙여 보여 주고, 빼기(−) 줄도 그대로 고칠 수 있게 */
const money = (v: string) => { const t = toNum(v); return t == null ? v.replace(/[^\d-]/g, "") : t.toLocaleString("ko-KR"); };
const onlyNum = (v: string, dot: boolean) => v.replace(/−/g, "-").replace(dot ? /[^\d.-]/g : /[^\d-]/g, "").replace(/(?!^)-/g, "");

/** 원장 줄 하나 고치기: 날짜·수량·금액을 고치면 잔액이 얼마가 되는지 보고 저장한다. 저장한 뒤에도 되돌릴 수 있다 */
export function LedgerEditDialog({ line, onClose, customer }: { line: LedgerLine | null; onClose: () => void; customer: { id: string; name: string } }) {
  const qc = useQueryClient();
  const { data: switchDate } = useLedgerSwitchDate();
  const isPay = line?.source === "app_pay";
  // 입금 방법·메모는 원장 줄에 없다
  const pay = useQuery({
    queryKey: ["ledger-edit-payment", line?.originId], enabled: !!line && isPay, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await db.from("finance_payments").select("method, notes").eq("id", line!.originId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data ?? {}) as { method?: string | null; notes?: string | null };
    },
  });
  const ready = !!line && (!isPay || !!pay.data);
  const from = useMemo(() => (line ? editForm(line, { method: pay.data?.method, note: pay.data?.notes }) : null), [line, pay.data]);
  const [form, setForm] = useState<EditForm | null>(null);
  const [note, setNote] = useState("");
  const [state, setState] = useState<MjState>("auto");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm(from); setNote(""); setState("auto"); }, [from]);

  const fields = line ? editFields(line) : [];
  const mj = line?.source === "mjsoft";
  const range = mj ? { min: null, max: switchDate && switchDate <= kstToday() ? dayBefore(switchDate) : kstToday() } : { min: switchDate ?? null, max: kstToday() };
  const set = line && from && form ? editSet(line, from, form) : {};
  const changed = Object.keys(set).length > 0;
  const problem = !line || !form ? null : !changed ? "고칠 칸을 바꿔 주세요" : editProblem(line, form, range);
  // 치는 동안 매번 묻지 않게 잠깐 기다렸다가 계산한다
  const ask = problem || !line || !form ? "" : JSON.stringify({ customer_id: customer.id, key: line?.key, set, mj_state: state });
  const [settled, setSettled] = useState("");
  useEffect(() => { const t = setTimeout(() => setSettled(ask), 350); return () => clearTimeout(t); }, [ask]);
  const preview = useQuery({
    queryKey: ["ledger-edit-preview", settled], enabled: !!line && !!settled && !busy, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("edit_ledger_line", { p: { ...JSON.parse(settled), dry: true } });
      if (error) throw new Error(error.message);
      return data as EditResult;
    },
  });
  const p = ask && ask === settled ? preview.data : undefined;
  const failed = ask && ask === settled && preview.error ? (preview.error as Error).message : null;
  const missing = problem ?? failed ?? (p?.ask ? "천년경영에서도 고쳤는지 골라 주세요" : null);

  const save = async () => {
    if (missing) return toast.error(missing);
    if (!p || !ask) return;
    setBusy(true);
    const { data, error } = await db.rpc("edit_ledger_line", { p: { ...JSON.parse(ask), note } });
    setBusy(false);
    if (error) return toast.error("고치지 못했어요", { description: error.message });
    const r = data as EditResult;
    invalidateLedgerMoves(qc);
    toast.success("거래를 고쳤어요", {
      description: `${customer.name} 잔액 ${signedWon(r.after)}`,
      duration: 10_000, action: { label: "되돌리기", onClick: () => void undoDelete(r.edit_id!, () => invalidateLedgerMoves(qc), "edit") },
    });
    onClose();
  };
  // 천년경영에서도 고쳤는지 물을 때는 물음이 버튼 뒤로 숨지 않게 그 자리로 내려 준다
  const askRef = useRef<HTMLElement>(null);
  const asking = !!p?.ask;
  useEffect(() => { if (asking) askRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [asking]);
  const put = (k: EditField, v: string) => { setForm((f) => f && changeField(f, k, v)); setState("auto"); };

  return (
    <Dialog open={!!line} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[92vh] flex flex-col gap-3 overflow-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>거래 고치기</DialogTitle>
          <DialogDescription className="break-words">{customer.name}님 · {line?.date} {line?.name}</DialogDescription>
        </DialogHeader>
        {!ready || !form || !line ? <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</p> : (
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden space-y-4 -mx-1 px-1">
            <div className="grid grid-cols-2 gap-3">
              {fields.map((k) => {
                const id = `ledger-edit-${k}`, dirty = k in set;
                if (k === "method") return (
                  <div key={k} className="col-span-2 space-y-1.5">
                    <Label>{LABEL[k]}</Label>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={LABEL[k]}>
                      {[...new Set([...(from?.method ? [from.method] : []), ...CUSTOMER_PAYMENT_METHODS])].map((m) => (
                        <button key={m} type="button" aria-pressed={form.method === m} onClick={() => put("method", m)}
                          className={cn("h-9 rounded-full border px-3.5 text-sm", form.method === m ? "border-primary bg-primary text-primary-foreground font-semibold" : "hover:bg-muted")}>{m}</button>
                      ))}
                    </div>
                  </div>
                );
                return (
                  <div key={k} className={cn("min-w-0 space-y-1.5", ["name", "date", "spec", "total", "pay_note"].includes(k) && "col-span-2")}>
                    <Label htmlFor={id}>{LABEL[k]}</Label>
                    {k === "date" ? <Input id={id} type="date" className={cn("h-11 w-44", dirty && "border-primary")} value={form.date} min={range.min ?? undefined} max={range.max} onChange={(e) => put(k, e.target.value)} />
                      : MONEY.has(k) || k === "quantity" ? <Input id={id} inputMode={k === "quantity" ? "decimal" : "numeric"} autoComplete="off" className={cn("h-11 tabular-nums", (k === "total" || k === "paid") && "font-semibold", dirty && "border-primary")}
                          value={k === "quantity" ? form[k] : money(form[k])} onChange={(e) => put(k, onlyNum(e.target.value, k === "quantity"))} />
                      : <Input id={id} className={cn("h-11", dirty && "border-primary")} maxLength={k === "name" ? 300 : 200} value={form[k]} onChange={(e) => put(k, e.target.value)} />}
                  </div>
                );
              })}
            </div>
            {line.source === "part_sale" && line.kind === "sale" && <p className="text-sm">금액 <b className="tabular-nums">{signedWon(toNum(form.total) ?? 0)}</b></p>}

            <section ref={askRef} className="rounded-2xl bg-muted/50 p-3 space-y-2 text-sm" aria-live="polite">
              {!changed ? <p className="text-muted-foreground">바꾸면 잔액이 얼마가 되는지 여기에 보여 드려요.</p>
                : problem || failed ? <p className="text-destructive">{problem ?? failed}</p>
                : !p ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />잔액을 미리 계산하는 중…</p>
                : (
                  <>
                    <BalanceLine name={`${customer.name} 잔액`} before={p.before} after={p.after} />
                    {carryNote(p, "edit") && <Note>{carryNote(p, "edit")}</Note>}
                    {editNotes(line, set).map((n) => <Note key={n}>{n}</Note>)}
                    <CarryAsk act="edit" ask={p.ask} state={state} onState={setState} />
                  </>
                )}
              {mj && <Note>{mjKeepNote("edit")}</Note>}
            </section>
            <div className="space-y-1.5"><Label htmlFor="ledger-edit-why">왜 고치나요? (안 적어도 돼요)</Label><Input id="ledger-edit-why" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 수량을 잘못 적음" /></div>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>취소</Button>
          <Button onClick={() => void save()} aria-disabled={!!missing} disabled={busy || (!missing && !p)} className={cn("gap-1.5", missing && "opacity-60")}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}고치기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0">{children}</span></p>;
