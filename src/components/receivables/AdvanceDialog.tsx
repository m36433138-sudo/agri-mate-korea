import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { Note, Warn } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { invalidateAdvances, useOutstanding, usableOn, type Advance } from "@/components/receivables/advanceData";
import { kstToday, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { callRpc, isHint } from "@/lib/callRpc";
import { cn } from "@/lib/utils";

export type AdvanceMode = "add" | "use" | "refund";
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const digits = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;
const text = (n: number) => (n > 0 ? n.toLocaleString("ko-KR") : "");
const TITLE: Record<AdvanceMode, string> = { add: "계약금 받기", use: "계약금 쓰기", refund: "계약금 돌려주기" };
const SAVE: Record<AdvanceMode, string> = { add: "맡아 두기", use: "미수금 갚기", refund: "돌려줬어요" };
const METHODS = ["현금", "계좌이체", "카드", "기타"];
const PURPOSES = ["트랙터 계약금", "콤바인 계약금", "이앙기 계약금", "작업기 계약금", "부품 예약금"];

/**
 * 계약금 받기 · 쓰기 · 돌려주기 한 창.
 * 받기: 미수금과 따로 맡아 둔다. 쓰기: 이 고객의 미수금을 갚는다(입금전표에 「계약금」으로 남는다). 돌려주기: 손님에게 준 돈.
 */
export function AdvanceDialog({ mode, customer, advances = [], due, on, onClose, onDone }: {
  mode: AdvanceMode;
  /** 정해지지 않았으면 창에서 고른다 (받기만) */
  customer?: { id: string; name: string } | null;
  /** 쓰거나 돌려줄 계약금 (돌려주기는 하나) */
  advances?: Advance[];
  /** 지금 미수금을 아는 화면이면 알려 준다 */
  due?: number;
  on?: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const [cust, setCust] = useState(customer ?? null);
  const [custText, setCustText] = useState(customer?.name ?? "");
  const [date, setDate] = useState(on ?? kstToday());
  const [typed, setTyped] = useState<string | null>(null);
  const [method, setMethod] = useState("현금");
  const [purpose, setPurpose] = useState("");
  const [note, setNote] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: switchDate } = useLedgerSwitchDate();
  const { data: owed, isLoading: owedLoading } = useOutstanding(cust?.id, mode === "use" && due == null);
  const debt = due ?? owed?.total ?? 0;
  const left = mode === "add" ? 0 : usableOn(advances, date);
  // 쓸 돈·돌려줄 돈은 채워 두고, 고치면 고친 값
  const amount = typed ?? text(mode === "use" ? Math.min(left, debt) : mode === "refund" ? left : 0);
  const amt = digits(amount);

  const problems = [
    ...(cust ? [] : ["누구의 계약금인지 골라 주세요"]),
    ...(date > kstToday() ? ["날짜가 오늘보다 뒤예요"] : []),
    ...(mode === "add" && switchDate && date < switchDate ? [`장부 전환일(${switchDate}) 전에 받은 돈은 천년경영 기록을 따라요`] : []),
    ...(mode !== "add" && advances.length && left <= 0 ? ["고른 날에는 쓸 수 있는 계약금이 없어요 (받은 날보다 앞선 날이에요)"] : []),
    ...(amt <= 0 ? [mode === "use" && debt <= 0 && !owedLoading ? "갚을 미수금이 없어요" : "금액을 적어 주세요"] : []),
    ...(mode !== "add" && amt > left && left > 0 ? [`맡아 둔 돈(${won(left)})보다 많아요`] : []),
    ...(mode === "use" && amt > debt && debt > 0 ? [`미수금(${won(debt)})보다 많아요`] : []),
    ...(mode === "add" && !purpose.trim() ? ["무엇을 위한 계약금인지 적어 주세요"] : []),
    ...(dup && !force ? ["같은 돈인지 확인해 주세요"] : []),
  ];

  const save = async () => {
    if (busy || !cust) return;
    setBusy(true); setError(null);
    try {
      if (mode === "add") {
        await callRpc("add_customer_advance", { p: { customer_id: cust.id, amount: amt, received_on: date, method, purpose: purpose.trim(), note, force } });
        toast.success(`${cust.name}님 계약금 ${won(amt)}을 맡아 뒀어요`, { description: "미수금과는 따로 있어요. 기계를 팔거나 입금전표를 적을 때 「계약금 쓰기」로 써요." });
      } else if (mode === "use") {
        const r = await callRpc<{ left: number; remaining: number | null }>("use_customer_advance", { p: { customer_id: cust.id, ...(advances.length === 1 ? { advance_id: advances[0].id } : {}), amount: amt, on: date, expect_left: left, note } });
        toast.success(`계약금 ${won(amt)}으로 미수금을 갚았어요`, { description: `남은 미수 ${won(Number(r.remaining ?? 0))} · 남은 계약금 ${won(Number(r.left))}` });
      } else {
        await callRpc("refund_customer_advance", { p: { advance_id: advances[0].id, amount: amt, on: date, method, note, force } });
        toast.success(`계약금 ${won(amt)}을 돌려준 것으로 적었어요`, { description: `남은 계약금 ${won(left - amt)}` });
      }
      invalidateAdvances(qc);
      onClose(); onDone?.();
    } catch (e) {
      if (isHint(e, "bank_duplicate")) { setDup((e as Error).message); setForce(false); }
      else { setError((e as Error).message); if (isHint(e, "advance_changed")) invalidateAdvances(qc); }
    } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={TITLE[mode]} onClose={onClose} onSave={() => void save()} saving={busy} saveLabel={SAVE[mode]} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <DialogDescription className="sr-only">손님에게 미리 받아 맡아 둔 돈을 적어요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          {customer ? <p className="rounded-2xl bg-muted/50 px-3.5 py-3 font-semibold break-words">{customer.name}</p> : (
            <div className="space-y-1.5">
              <Label>누구 계약금이에요?</Label>
              <CustomerSearchInput value={custText} onChange={(v) => { setCustText(v); if (cust && v !== cust.name) setCust(null); }} onSelect={(c) => { setCust({ id: c.id, name: c.name }); setCustText(c.name); }} placeholder="이름·전화로 찾기" />
            </div>
          )}
          {mode !== "add" && (
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl border px-3 py-2"><dt className="text-xs text-muted-foreground">맡아 둔 돈</dt><dd className="font-bold tabular-nums">{won(left)}</dd></div>
              {mode === "use" && <div className="rounded-xl border px-3 py-2"><dt className="text-xs text-muted-foreground">지금 미수금</dt><dd className="font-bold tabular-nums">{owedLoading ? "…" : won(debt)}</dd></div>}
            </dl>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>{mode === "add" ? "받은 금액" : mode === "use" ? "쓸 금액" : "돌려준 금액"}</Label><MoneyInput label={mode === "add" ? "받은 금액" : mode === "use" ? "쓸 금액" : "돌려준 금액"} value={amount} onChange={setTyped} className="h-11 font-semibold" /></div>
            <div className="space-y-1.5"><Label htmlFor="adv-date">{mode === "add" ? "받은 날" : mode === "use" ? "쓴 날" : "돌려준 날"}</Label><Input id="adv-date" type="date" value={date} max={kstToday()} onChange={(e) => setDate(e.target.value)} className="h-11" /></div>
          </div>
          {mode === "add" && (
            <div className="space-y-1.5">
              <Label htmlFor="adv-purpose">무엇을 위한 돈이에요?</Label>
              <Input id="adv-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={100} placeholder="예: 이앙기 계약금" className="h-11" />
              <div className="flex flex-wrap gap-1.5">{PURPOSES.map((p) => <Chip key={p} on={purpose === p} onClick={() => setPurpose(p)}>{p}</Chip>)}</div>
            </div>
          )}
          {mode !== "use" && (
            <div className="space-y-1.5">
              <Label>{mode === "add" ? "어떻게 받았어요?" : "어떻게 돌려줬어요?"}</Label>
              <div className="flex flex-wrap gap-1.5">{METHODS.map((m) => <Chip key={m} on={method === m} onClick={() => setMethod(m)}>{m === "계좌이체" ? "통장" : m}</Chip>)}</div>
              {method === "계좌이체" && <Note>{mode === "add" ? "통장 문자로 들어온 돈이면 미수금 관리 「입금 확인」에서 「계약금」으로 정리하는 게 더 빨라요. 여기 적어 두면 거기서 이 기록과 이을 수 있어요." : "통장·자금 「출금 정리」에서 「계약금 돌려줌」으로 정리해도 돼요. 여기 적어 두면 거기서 이 기록과 이을 수 있어요."}</Note>}
            </div>
          )}
          <div className="space-y-1.5"><Label htmlFor="adv-note">메모 (안 적어도 돼요)</Label><Input id="adv-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className="h-11" /></div>
          {mode === "use" && <Note>미수금이 그만큼 줄고 입금 내역에 「계약금」으로 남아요.</Note>}
          {dup && (
            <div className="space-y-2">
              <Warn>{dup}</Warn>
              <label className="flex items-center gap-2 text-sm min-h-11"><Checkbox checked={force} onCheckedChange={(c) => setForce(c === true)} />다른 돈이에요. 새로 적을게요</label>
            </div>
          )}
          {error && <div role="alert"><Warn>저장하지 못했어요. {error}</Warn></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
