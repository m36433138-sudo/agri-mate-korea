import { showAfterSave } from "@/lib/guideBus";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables, kstToday } from "@/components/receivables/receivableData";
import { roundingDiscount, slipSummary } from "@/lib/paymentSlips";
import { CUSTOMER_PAYMENT_METHODS } from "@/types/workspace";
import { isYanmarDirect } from "@/lib/yanmarEarlyPay";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const digits = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;
const BANK_KEY = "payment-slip.bank";
const remember = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 무시 */ } };
const recall = (k: string) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } };

/** 이름 칸 + 입력 칸 한 줄 (컴포넌트 밖에 둬야 입력하는 동안 칸이 다시 만들어지지 않는다) */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2"><Label className="text-sm">{label}</Label><div className="min-w-0">{children}</div></div>;
}

type FamilyHead = { id: string; name: string };

/**
 * 이 고객의 남은 미수 = 거래 원장 잔액 (고객 계정 한 건, 합쳐진 옛 미수금은 빼고).
 * 미수 함께(가족 대표 장부)면 대표 장부 잔액까지 더한다: 입금은 자기 장부 먼저, 남으면 대표 장부로 들어간다.
 */
async function outstandingOf(customerId: string): Promise<{ total: number; head: FamilyHead | null }> {
  const { data: me } = await db.from("customers").select("bill_to").eq("id", customerId).maybeSingle();
  const headId = ((me as { bill_to: string | null } | null)?.bill_to) ?? null;
  const ids = headId && headId !== customerId ? [customerId, headId] : [customerId];
  const { data: recs } = await db.from("finance_records").select("amount, paid_amount, is_paid, merged_into").in("customer_id", ids).eq("record_type", "receivable");
  const rows = (recs ?? []) as { amount: number; paid_amount: number; is_paid: boolean; merged_into: string | null }[];
  const total = rows.reduce((t, r) => t + (r.is_paid || r.merged_into ? 0 : Math.max(0, Number(r.amount) - Number(r.paid_amount))), 0);
  let head: FamilyHead | null = null;
  if (ids.length > 1) {
    const { data: h } = await db.from("customers").select("id, name").eq("id", headId).maybeSingle();
    head = (h as FamilyHead | null) ?? { id: headId!, name: "가족 대표" };
  }
  return { total, head };
}

/**
 * 입금전표 (천년경영 「입금전표」처럼): 입금일자·결제방법·통장, 전미수 → 입금액 + 할인금액 → 현미수.
 * 고객이 정해져 있지 않으면 고객을 찾아 고르고, 「계속 등록하기」로 여러 사람 입금을 이어서 넣는다.
 */
export function PaymentSlipDialog({ open, onOpenChange, customer, balance, familyHead }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  /** 고객 상세에서 열면 정해져 있다 */
  customer?: { id: string; name: string } | null;
  /** 그 고객의 지금 잔액 (모르면 비워 두면 읽어 온다; 미수 함께면 대표 장부 몫까지) */
  balance?: number;
  /** 미수 함께: 이 고객 거래를 적는 가족 대표 (balance를 줄 때 같이 준다) */
  familyHead?: FamilyHead | null;
}) {
  const qc = useQueryClient();
  const [cust, setCust] = useState<{ id: string; name: string } | null>(customer ?? null);
  const [custText, setCustText] = useState(customer?.name ?? "");
  const [date, setDate] = useState(kstToday());
  const [method, setMethod] = useState("계좌이체");
  const [bank, setBank] = useState(recall(BANK_KEY));
  const [amount, setAmount] = useState("");
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("");
  const [keepGoing, setKeepGoing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCust(customer ?? null); setCustText(customer?.name ?? "");
    setDate(kstToday()); setAmount(""); setDiscount(""); setNote("");
  }, [open, customer]);

  const { data: fetched, isFetching } = useQuery({
    queryKey: ["customer-outstanding", cust?.id],
    enabled: open && !!cust && balance == null,
    staleTime: 0,
    queryFn: () => outstandingOf(cust!.id),
  });
  const before = balance ?? fetched?.total ?? 0;
  const head = balance != null ? familyHead ?? null : fetched?.head ?? null;
  const { data: banks = [] } = useQuery({
    queryKey: ["payment-banks"],
    enabled: open,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data } = await db.from("finance_payments").select("bank_account").not("bank_account", "is", null).order("created_at", { ascending: false }).limit(300);
      return [...new Set(((data ?? []) as { bank_account: string }[]).map((r) => r.bank_account))].slice(0, 10);
    },
  });

  const amt = digits(amount);
  const disc = digits(discount);
  const sum = slipSummary(before, amt, disc);

  const save = async () => {
    if (!cust) return toast.error("거래처(고객)를 골라 주세요");
    setBusy(true);
    try {
      const { data, error } = await db.rpc("record_customer_payment", { p: {
        customer_id: cust.id, amount: amt, discount: disc, paid_date: date, method, bank_account: method === "계좌이체" ? bank : "", note,
      } });
      if (error) throw new Error(error.message);
      if (method === "계좌이체" && bank.trim()) remember(BANK_KEY, bank.trim());
      const rest = Number((data as { remaining: number }).remaining);
      const more = keepGoing && !customer;
      if (more || !showAfterSave({ kind: "payment", customerId: cust.id, customerName: cust.name, amount: amt, discount: disc })) toast.success(`${cust.name}님 입금 ${won(amt)}${disc ? ` · 할인 ${won(disc)}` : ""} 처리했어요`, { description: `현미수 ${won(rest)} · 천년경영에도 입금전표를 넣어 주세요.` });
      invalidateReceivables(qc);
      qc.invalidateQueries({ queryKey: ["payment-slips"] });
      qc.invalidateQueries({ queryKey: ["customer-outstanding"] });
      if (more) {
        setCust(null); setCustText(""); setAmount(""); setDiscount(""); setNote("");
      } else onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>입금전표{cust ? ` · ${cust.name}` : ""}</DialogTitle>
          <DialogDescription>받은 돈과 깎아 준 돈(할인)을 미수금에서 빼요. 천년경영 입금전표처럼 적어요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 min-w-0">
          <Row label="입금일자"><Input type="date" value={date} max={kstToday()} onChange={(e) => setDate(e.target.value)} className="h-9 w-44" /></Row>
          {!customer && (
            <Row label="거래처">
              <CustomerSearchInput value={custText} onChange={(v) => { setCustText(v); if (cust && v !== cust.name) setCust(null); }}
                onSelect={(c) => { setCust({ id: c.id, name: c.name }); setCustText(c.name); }} placeholder="이름·전화로 찾기" />
            </Row>
          )}
          <Row label="결제방법">
            <div className="flex flex-wrap gap-1.5">
              {CUSTOMER_PAYMENT_METHODS.map((m) => (
                <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
                  className={cn("h-8 px-3 rounded-full border text-sm", method === m ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{m === "계좌이체" ? "통장" : m}</button>
              ))}
            </div>
          </Row>
          {isYanmarDirect(method) && (
            <p className="rounded-xl bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
              {method}은 우리 통장이 아니라 얀마로 바로 들어간 돈이에요. 고객 미수는 줄어들고, 얀마 정산 「판매금융·융자금」에서 얀마가 받았다고 한 돈과 견줘 봐요.
            </p>
          )}
          {method === "계좌이체" && (
            <Row label="받은 통장">
              <Input list="payment-banks" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="예: 농협 (주)광문지점 301-0151-1052-31" className="h-9" />
              <datalist id="payment-banks">{banks.map((b) => <option key={b} value={b} />)}</datalist>
            </Row>
          )}

          {cust && head && (
            <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              미수 함께: 전미수에 <b>{head.name}</b>님 장부(대표) 잔액까지 들어 있어요. {cust.name}님 자기 장부가 먼저 채워지고, 남는 돈은 대표 장부에 「{cust.name} 님이 냄」으로 들어가요.
            </p>
          )}
          <div className="rounded-2xl border p-3 space-y-3">
            <p className="flex items-baseline justify-between text-sm"><span className="text-muted-foreground">전미수</span>
              <b className="tabular-nums text-base">{cust ? (isFetching && balance == null ? "…" : won(before)) : "–"}</b></p>
            <Row label="입금액">
              <Input inputMode="numeric" value={amt ? amt.toLocaleString("ko-KR") : ""} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="h-9 tabular-nums" />
            </Row>
            {before > 0 && <div className="flex flex-wrap gap-1.5 pl-[6rem]"><button type="button" onClick={() => { setAmount(String(before)); setDiscount(""); }} className="h-7 px-2.5 rounded-full border text-xs">전미수 전부</button></div>}
            <Row label="할인금액">
              <Input inputMode="numeric" value={disc ? disc.toLocaleString("ko-KR") : ""} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className="h-9 tabular-nums" />
            </Row>
            {before > amt && amt > 0 && (
              <div className="flex flex-wrap gap-1.5 pl-[6rem]">
                {roundingDiscount(before, amt) > 0 && <button type="button" onClick={() => setDiscount(String(roundingDiscount(before, amt)))} className="h-7 px-2.5 rounded-full border text-xs">끝전 할인 {won(roundingDiscount(before, amt))}</button>}
                <button type="button" onClick={() => setDiscount(String(before - amt))} className="h-7 px-2.5 rounded-full border text-xs">남은 돈 전부 할인 {won(before - amt)}</button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 border-t pt-3 text-sm">
              <p className="flex items-baseline justify-between gap-2"><span className="text-muted-foreground">입금합계</span><b className="tabular-nums">{won(sum.total)}</b></p>
              <p className="flex items-baseline justify-between gap-2"><span className="text-muted-foreground">현미수</span>
                <b className={cn("tabular-nums", sum.over ? "text-destructive" : sum.after > 0 ? "text-rose-600 dark:text-rose-400" : "")}>{won(sum.after)}</b></p>
            </div>
            {sum.over && cust && <p className="text-xs text-destructive">입금+할인이 전미수보다 많아요.</p>}
          </div>
          <Row label="비고"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 아들 이름으로 입금" className="h-9" /></Row>
          {!customer && (
            <label className="flex items-center gap-2 text-sm cursor-pointer"><Checkbox checked={keepGoing} onCheckedChange={(v) => setKeepGoing(!!v)} />계속 등록하기 (저장 뒤 다음 손님)</label>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>닫기</Button>
          <Button onClick={save} disabled={busy || !cust || sum.total <= 0 || sum.over} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
