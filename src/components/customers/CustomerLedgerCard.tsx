import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { BookOpenText, ChevronLeft, ChevronRight, Gift, Printer, Plus, Wallet, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LedgerSlipDialog } from "@/components/customers/LedgerEntryDialogs";
import { PaymentSlipDialog } from "@/components/receivables/PaymentSlipDialog";
import { invalidateReceivables as refreshLedger } from "@/components/receivables/receivableData";
import { cn } from "@/lib/utils";
import { fetchAllRows } from "@/lib/pagination";
import {
  afterCutoff, appSlipOf, buildLedger, fromAppPayments, fromLedgerEntries, fromPartSale, fromRepair, ledgerToStatement, ledgerYears, monthCounts, periodOf,
  type AppPartSale, type AppPayment, type AppRepair, type LedgerEntryRow, type LedgerLine,
} from "@/lib/customerLedger";
import { StatementPrintDialog } from "@/components/print/StatementPrintDialog";
import { mjBookLabel } from "@/components/customers/MjLedgerImportDialog";

const db = supabase as any;
const won = (v: number) => v.toLocaleString("ko-KR");
const SOURCE_LABEL: Record<LedgerLine["source"], string> = { mjsoft: "천년경영", repair: "수리", part_sale: "부품판매", app: "앱 입력", app_pay: "앱 입금" };
const DAYS_STEP = 60;

/** 고객 한 명의 원장 줄 전부: 천년경영 가져온 줄 + (마지막 가져온 날 이후) 앱 수리·부품 판매 */
function useCustomerLedger(customerId: string, machineIds: string[]) {
  return useQuery({
    queryKey: ["customer-ledger", customerId, machineIds.join(",")],
    queryFn: async () => {
      const [entries, { data: last }] = await Promise.all([
        fetchAllRows<LedgerEntryRow>((from, to) => db.from("ledger_entries")
          .select("id, book, legacy_customer_code, source_key, entry_date, kind, item_code, item_name, spec, quantity, unit, unit_price, supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, recorded_at")
          .eq("customer_id", customerId).order("entry_date").order("source_key").range(from, to)),
        db.from("ledger_entries").select("entry_date").neq("book", "app").order("entry_date", { ascending: false }).limit(1),
      ]);
      // 천년경영을 마지막으로 가져온 날까지는 천년경영 기록이 정본 — 앱 기록은 그 다음 날부터만 더한다
      const cutoff: string | null = last?.[0]?.entry_date ?? null;
      const lines = fromLedgerEntries(entries);
      // 앱에서 처리한 입금 (천년경영 미수·직접 입력·원장 입력 미수금). 수리·부품 판매 입금은 그 줄에 이미 들어 있다
      let pq = db.from("finance_payments").select("id, amount, paid_date, method, notes, created_at, is_discount, bank_account, finance_records!inner(customer_id, source_type)")
        .eq("finance_records.customer_id", customerId).in("finance_records.source_type", ["ledger", "manual", "app_ledger"]);
      if (cutoff) pq = pq.gt("paid_date", cutoff);
      const { data: pays } = await pq;
      lines.push(...fromAppPayments((pays ?? []) as AppPayment[]));

      if (machineIds.length) {
        let q = db.from("repairs")
          .select("id, repair_date, repair_content, technician, labor_cost, total_cost, is_free_service, free_reason, waived_amount, created_at, machines(model_name), repair_parts(quantity, unit_price, parts(part_number, part_name))")
          .in("machine_id", machineIds);
        if (cutoff) q = q.gt("repair_date", cutoff);
        const { data: repairs } = await q;
        const ids = (repairs ?? []).map((r: AppRepair) => r.id);
        const { data: recs } = ids.length
          ? await db.from("finance_records").select("source_id, amount, paid_amount, is_paid").eq("source_type", "repair").in("source_id", ids)
          : { data: [] };
        const owe = new Map<string, number>((recs ?? []).map((f: any) => [f.source_id, f.is_paid ? 0 : Math.max(0, Number(f.amount) - Number(f.paid_amount))]));
        for (const r of (repairs ?? []) as AppRepair[]) lines.push(...fromRepair(r, owe.get(r.id) ?? 0));
      }
      // 부품 판매는 권한이 없으면 RLS가 비워서 준다
      let sq = db.from("part_sales").select("id, sale_date, subtotal, discount, total_amount, paid_amount, payment_method, created_at, part_sale_items(part_code, part_name, quantity, unit_price)").eq("customer_id", customerId);
      if (cutoff) sq = sq.gt("sale_date", cutoff);
      const { data: sales } = await sq;
      for (const s of (sales ?? []) as AppPartSale[]) lines.push(...fromPartSale(s));
      return { lines: afterCutoff(lines, cutoff), cutoff };
    },
  });
}

/**
 * 천년경영 「거래처 원장」처럼 고객의 거래를 해·달로 넘겨 본다.
 * 날짜를 골라 거래명세서를 바로 뽑을 수 있다.
 */
export function CustomerLedgerCard({ customer, machineIds, canManage = false }: {
  customer: { id: string; name: string; phone: string | null; address: string | null };
  machineIds: string[];
  /** 미수금 관리 권한: 거래 입력·입금 처리 */
  canManage?: boolean;
}) {
  const qc = useQueryClient();
  const { data, isLoading } = useCustomerLedger(customer.id, machineIds);
  const [payOpen, setPayOpen] = useState(false);
  const [slipOpen, setSlipOpen] = useState(false);
  const lines = useMemo(() => data?.lines ?? [], [data]);
  const years = useMemo(() => ledgerYears(lines), [lines]);
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [printOpen, setPrintOpen] = useState(false);
  const [shownDays, setShownDays] = useState(DAYS_STEP);

  const y = year ?? years[0] ?? new Date().getFullYear();
  useEffect(() => { setPicked(new Set()); setShownDays(DAYS_STEP); }, [y, month]);

  const counts = useMemo(() => monthCounts(lines, y), [lines, y]);
  const view = useMemo(() => buildLedger(lines, ...periodOf(y, month)), [lines, y, month]);
  const yi = years.indexOf(y);

  const pickedLines = view.days.filter((d) => picked.has(d.date)).flatMap((d) => d.lines);
  const pickedBalance = pickedLines.length ? pickedLines[pickedLines.length - 1].balance : undefined;
  const doc = pickedLines.length ? ledgerToStatement(pickedLines, customer, pickedBalance) : null;
  const toggle = (date: string) => setPicked((p) => { const n = new Set(p); n.has(date) ? n.delete(date) : n.add(date); return n; });

  const nowBalance = useMemo(() => buildLedger(lines, "0000-01-01", "9999-12-31").closing, [lines]);

  /** 앱에서 넣은 거래(전표째)·입금 지우기 */
  const removeLine = async (l: LedgerLine) => {
    const slip = l.source === "app" ? appSlipOf(l.key) : null;
    if (!confirm(slip ? "이 거래(전표 전체)를 지울까요? 외상 미수금도 같이 지워져요." : `이 입금(같이 받은 할인 포함)을 지울까요? 미수금이 다시 늘어나요.`)) return;
    const { error } = slip ? await db.rpc("delete_ledger_slip", { p_slip: slip }) : await db.rpc("delete_customer_payment", { p_payment: l.key.slice(3) });
    if (error) return toast.error(error.message);
    toast.success("지웠어요");
    refreshLedger(qc);
  };

  if (isLoading) return <Skeleton className="h-40 w-full mb-6" />;
  if (!lines.length && !canManage) return null;

  return (
    <Card className="mb-6">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
          <BookOpenText className="h-4 w-4 shrink-0 text-muted-foreground" /> 거래 원장
          <span className={cn("text-xs font-semibold tabular-nums rounded-full px-2 py-0.5", nowBalance > 0 ? "bg-rose-500/15 text-rose-700 dark:text-rose-300" : "bg-muted text-muted-foreground")}>지금 잔액 {won(nowBalance)}</span>
        </CardTitle>
        {canManage && (
          <div className="flex gap-2 w-full sm:w-auto sm:ml-auto">
            <Button size="sm" className="gap-1 flex-1 sm:flex-none" onClick={() => setPayOpen(true)}><Wallet className="h-4 w-4" />입금</Button>
            <Button size="sm" variant="outline" className="gap-1 flex-1 sm:flex-none" onClick={() => setSlipOpen(true)}><Plus className="h-4 w-4" />거래 입력</Button>
          </div>
        )}
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-9 w-9" disabled={yi < 0 || yi >= years.length - 1} onClick={() => { setYear(years[yi + 1]); setMonth(null); }} aria-label="이전 해">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="w-16 text-center font-bold tabular-nums">{y}년</span>
          <Button size="icon" variant="outline" className="h-9 w-9" disabled={yi <= 0} onClick={() => { setYear(years[yi - 1]); setMonth(null); }} aria-label="다음 해">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          <MonthChip on={month === null} onClick={() => setMonth(null)} label="전체" />
          {counts.map((c, i) => (
            <MonthChip key={i} on={month === i + 1} disabled={!c} onClick={() => setMonth(i + 1)} label={`${i + 1}월`} dot={c > 0} />
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
          <Stat label="이월 잔액" value={view.opening} />
          <Stat label="매출" value={view.sum.total} sub={`공급가 ${won(view.sum.supply)} · 부가세 ${won(view.sum.vat)}`} />
          <Stat label="입금" value={view.sum.paid} tone="text-sky-700 dark:text-sky-300" />
          <Stat label="할인" value={view.sum.discount} />
          <Stat label="잔액 (미수)" value={view.closing} tone={view.closing > 0 ? "text-rose-600 dark:text-rose-400" : undefined} />
        </div>
        {view.sum.free > 0 && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
            <Gift className="h-3.5 w-3.5" /> 무상(서비스) {view.sum.free}줄{view.sum.freeAmount ? ` · ${won(view.sum.freeAmount)}원` : ""}
          </p>
        )}

        {view.days.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">이 기간에는 거래가 없어요.</p>
        ) : (
          <ul className="divide-y rounded-2xl border overflow-hidden">
            {view.days.slice(0, shownDays).map((d) => {
              const on = picked.has(d.date);
              const end = d.lines[d.lines.length - 1].balance;
              return (
                <li key={d.date} className={cn("p-3", on && "bg-primary/[0.05]")}>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox checked={on} onCheckedChange={() => toggle(d.date)} aria-label={`${d.date} 고르기`} />
                    <span className="font-semibold tabular-nums">{d.date}</span>
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">잔액 <b className="text-foreground">{won(end)}</b></span>
                  </label>
                  <ul className="mt-2 space-y-1 pl-6">
                    {d.lines.map((l, i) => {
                      const firstOfSlip = l.source === "app" && d.lines.findIndex((x) => x.group === l.group) === i;
                      return <LedgerRow key={l.key} l={l} onRemove={canManage && (firstOfSlip || l.source === "app_pay") ? () => void removeLine(l) : undefined} />;
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
        {view.days.length > shownDays && (
          <Button variant="outline" className="w-full" onClick={() => setShownDays((n) => n + DAYS_STEP)}>
            더 보기 ({shownDays}/{view.days.length}일)
          </Button>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <p className="text-xs text-muted-foreground mr-auto">
            {data?.cutoff ? `${data.cutoff}까지는 천년경영 기록, 그 뒤는 앱에서 넣은 수리·부품 판매·거래·입금이에요. 앱에서 넣은 건 천년경영에도 넣어 주세요.` : "앱 수리·부품 판매·거래·입금 기록이에요."}
          </p>
          {view.days.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setPicked(picked.size === view.days.length ? new Set() : new Set(view.days.map((d) => d.date)))}>
              {picked.size === view.days.length ? "선택 해제" : "기간 전체 선택"}
            </Button>
          )}
          <Button size="sm" className="gap-1.5" disabled={!doc} onClick={() => setPrintOpen(true)}>
            <Printer className="h-4 w-4" /> 거래명세서{picked.size ? ` (${picked.size}일)` : ""}
          </Button>
        </div>
      </CardContent>
      {doc && <StatementPrintDialog doc={doc} open={printOpen} onOpenChange={setPrintOpen} />}
      {canManage && <PaymentSlipDialog open={payOpen} onOpenChange={setPayOpen} customer={customer} balance={Math.max(0, nowBalance)} />}
      {canManage && <LedgerSlipDialog open={slipOpen} onOpenChange={setSlipOpen} customer={customer} />}
    </Card>
  );
}

function MonthChip({ on, onClick, label, disabled, dot }: { on: boolean; onClick: () => void; label: string; disabled?: boolean; dot?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cn("relative shrink-0 h-9 px-3 rounded-full border text-sm font-medium transition-colors disabled:opacity-35",
        on ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted")}>
      {label}
      {dot && !on && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-primary" />}
    </button>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 px-3 py-2 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("font-bold tabular-nums truncate", tone)}>{won(value)}</p>
      {sub && <p className="text-[10px] text-muted-foreground truncate">{sub}</p>}
    </div>
  );
}

function RemoveBtn({ onRemove }: { onRemove?: () => void }) {
  if (!onRemove) return null;
  return (
    <button type="button" onClick={onRemove} aria-label="지우기" title="지우기" className="shrink-0 -my-1 h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10">
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
}

function LedgerRow({ l, onRemove }: { l: LedgerLine; onRemove?: () => void }) {
  if (l.kind === "adjust") {
    return (
      <li className="flex items-baseline gap-2 text-xs text-amber-700 dark:text-amber-400">
        <span className="min-w-0 flex-1 break-words">⚖ {l.name}</span>
        <span className="tabular-nums font-semibold shrink-0">{l.total > 0 ? "+" : ""}{won(l.total)}</span>
      </li>
    );
  }
  if (l.kind === "memo") {
    return <li className={cn("flex items-center gap-2 text-xs italic", l.isFree ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}><span className="min-w-0 flex-1">※ {l.name}</span><RemoveBtn onRemove={onRemove} /></li>;
  }
  if (l.kind === "payment" || l.kind === "discount") {
    return (
      <li className="flex items-baseline gap-2 text-sm">
        <span className={cn("min-w-0 truncate", l.kind === "payment" ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground")}>{l.name}</span>
        {l.source === "app_pay" && <span className="shrink-0 rounded-full bg-primary/10 text-primary px-1.5 text-[10px]">{SOURCE_LABEL[l.source]}</span>}
        <span className="ml-auto tabular-nums font-medium">−{won(l.paid + l.discount)}</span>
        <RemoveBtn onRemove={onRemove} />
      </li>
    );
  }
  return (
    <li className="flex items-baseline gap-2 text-sm">
      <span className="min-w-0 flex-1">
        <span className="break-words">{l.name}</span>
        {l.spec && <span className="text-xs text-muted-foreground"> {l.spec}</span>}
        {l.isFree && <span className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 text-[10px] font-semibold align-middle"><Gift className="h-2.5 w-2.5" />무상</span>}
        {l.source !== "mjsoft" && <span className="ml-1 rounded-full bg-primary/10 text-primary px-1.5 text-[10px] align-middle">{SOURCE_LABEL[l.source]}</span>}
        {l.book && l.book !== "new" && <span className="ml-1 rounded-full bg-muted text-muted-foreground px-1.5 text-[10px] align-middle">{mjBookLabel(l.book)}</span>}
        {l.qty != null && <span className="block text-[11px] text-muted-foreground tabular-nums">{l.code ? `${l.code} · ` : ""}{l.qty}{l.unit ?? ""} × {won(l.unitPrice)}</span>}
      </span>
      <span className="tabular-nums font-semibold shrink-0">
        {l.isFree && l.waived ? <span className="text-xs text-muted-foreground line-through mr-1">{won(l.waived)}</span> : null}
        {won(l.total)}
      </span>
      <RemoveBtn onRemove={onRemove} />
    </li>
  );
}
