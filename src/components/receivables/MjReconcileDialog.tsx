import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, Scale } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables } from "@/components/receivables/receivableData";
import {
  kstDate, mergeDefault, paymentsMissingInLedger, previewSync,
  type AppPayment, type LedgerRecord, type OpenAppReceivable,
} from "@/lib/mjReconcile";
import { SOURCE_TYPE_LABELS } from "@/types/workspace";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const eok = (n: number) => (Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(1)}억원` : won(n));

type Loaded = {
  asOf: string;
  lastAsOf: string | null;
  balances: Map<string, number>;
  names: Map<string, string>;
  ledgerRecs: LedgerRecord[];
  candidates: OpenAppReceivable[];
  missing: AppPayment[];
};

async function load(): Promise<Loaded> {
  const [{ data: led }, { data: last }, { data: bal, error: be }] = await Promise.all([
    db.from("ledger_entries").select("entry_date").eq("book", "new").order("entry_date", { ascending: false }).limit(1),
    db.from("mj_receivable_syncs").select("as_of").order("synced_at", { ascending: false }).limit(1),
    db.rpc("mj_receivables"),
  ]);
  if (be) throw new Error(be.message);
  const asOf = (led ?? [])[0]?.entry_date as string | undefined;
  if (!asOf) throw new Error("가져온 신천년 원장이 없어요. 고객관리 ⋯ → 천년경영 거래 원장 가져오기부터 해 주세요.");
  const lastAsOf = ((last ?? [])[0]?.as_of ?? null) as string | null;
  const balances = new Map<string, number>();
  for (const r of (bal ?? []) as { customer_id: string | null; balance: number }[]) if (r.customer_id) balances.set(r.customer_id, Number(r.balance));

  const [{ data: open, error: oe }, { data: lrecs, error: le }] = await Promise.all([
    db.from("finance_records").select("id, customer_id, source_type, source_id, amount, paid_amount, created_at, notes, customers(name), finance_payments(amount, paid_date)")
      .eq("record_type", "receivable").eq("is_paid", false).neq("source_type", "ledger").not("customer_id", "is", null),
    db.from("finance_records").select("id, customer_id, amount, paid_amount, is_paid, finance_payments(amount, paid_date)").eq("source_type", "ledger"),
  ]);
  if (oe) throw new Error(oe.message);
  if (le) throw new Error(le.message);
  type OpenRow = { id: string; customer_id: string; source_type: string; source_id: string | null; amount: number; paid_amount: number; created_at: string; notes: string | null; customers: { name: string } | null; finance_payments: { amount: number; paid_date: string }[] };
  const openRows = ((open ?? []) as OpenRow[]).filter((r) => balances.has(r.customer_id));
  const repairIds = openRows.filter((r) => r.source_type === "repair" && r.source_id).map((r) => r.source_id as string);
  const posted = new Map<string, boolean>();
  if (repairIds.length) {
    const { data: reps } = await db.from("repairs").select("id, accounting_posted").in("id", repairIds);
    for (const r of (reps ?? []) as { id: string; accounting_posted: boolean | null }[]) posted.set(r.id, !!r.accounting_posted);
  }
  const candidates: OpenAppReceivable[] = openRows.map((r) => ({
    id: r.id, customer_id: r.customer_id, customer_name: r.customers?.name ?? null, source_type: r.source_type, amount: Number(r.amount), paid_amount: Number(r.paid_amount ?? 0),
    created_at: r.created_at, notes: r.notes, posted: r.source_id ? posted.get(r.source_id) ?? null : null,
    payments: (r.finance_payments ?? []).map((p) => ({ amount: Number(p.amount), paid_date: p.paid_date })),
  }));

  // 앱에서 받은 입금 중 천년경영 원장에 안 보이는 것 (지난번 맞춘 기준일 뒤 ~ 이번 기준일)
  const { data: pays } = await db.from("finance_payments").select("id, amount, paid_date, finance_records!inner(customer_id, record_type, customers(name))")
    .lte("paid_date", asOf).gt("paid_date", lastAsOf ?? "1900-01-01").eq("finance_records.record_type", "receivable").eq("is_discount", false);
  type PayRow = { id: string; amount: number; paid_date: string; finance_records: { customer_id: string | null; customers: { name: string } | null } };
  const appPays: AppPayment[] = ((pays ?? []) as PayRow[]).filter((p) => p.finance_records.customer_id && balances.has(p.finance_records.customer_id))
    .map((p) => ({ id: p.id, customer_id: p.finance_records.customer_id as string, customer_name: p.finance_records.customers?.name ?? null, amount: Number(p.amount), paid_date: p.paid_date }));
  let missing: AppPayment[] = [];
  if (appPays.length) {
    const ids = [...new Set(appPays.map((p) => p.customer_id))];
    const from = new Date(Date.parse(appPays.reduce((m, p) => (p.paid_date < m ? p.paid_date : m), asOf)) - 8 * 86400_000).toISOString().slice(0, 10);
    const ledgerPays: { customer_id: string; entry_date: string; paid_amount: number }[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data: l } = await db.from("ledger_entries").select("customer_id, entry_date, paid_amount").eq("book", "new").eq("kind", "payment").gte("entry_date", from).in("customer_id", ids.slice(i, i + 200));
      ledgerPays.push(...((l ?? []) as typeof ledgerPays));
    }
    missing = paymentsMissingInLedger(appPays, ledgerPays, lastAsOf, asOf);
  }

  const ledgerRecs: LedgerRecord[] = ((lrecs ?? []) as (LedgerRecord & { finance_payments: { amount: number; paid_date: string }[] })[])
    .map((r) => ({ id: r.id, customer_id: r.customer_id, amount: Number(r.amount), paid_amount: Number(r.paid_amount), is_paid: r.is_paid, payments: (r.finance_payments ?? []).map((p) => ({ amount: Number(p.amount), paid_date: p.paid_date })) }));
  const ids = [...new Set([...balances.keys(), ...ledgerRecs.map((r) => r.customer_id)])];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: cs } = await db.from("customers").select("id, name").in("id", ids.slice(i, i + 200));
    for (const c of (cs ?? []) as { id: string; name: string }[]) names.set(c.id, c.name);
  }
  return { asOf, lastAsOf, balances, names, ledgerRecs, candidates, missing };
}

/**
 * 천년경영 미수 맞추기: 고객마다 「천년경영 미수」 한 건을 천년경영 잔액에 맞추고,
 * 앱에서 따로 적은 미수금 중 이미 천년경영에 들어간 것은 그 건으로 합친다 (직원이 골라서 넣고 뺀다).
 */
export function MjReconcileDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["mj-reconcile"], queryFn: load, enabled: open, staleTime: 0, gcTime: 0 });

  const choices = useMemo(() => (data ? data.candidates.map((rec) => ({ rec, ...mergeDefault(rec, data.asOf, data.balances.get(rec.customer_id) ?? 0) })) : []), [data]);
  useEffect(() => { setPicked(Object.fromEntries(choices.map((c) => [c.rec.id, c.merge]))); }, [choices]);

  const merging = useMemo(() => choices.filter((c) => picked[c.rec.id]).map((c) => c.rec), [choices, picked]);
  const preview = useMemo(() => (data ? previewSync(data.balances, data.ledgerRecs, merging, data.asOf, data.names) : []), [data, merging]);
  const total = preview.reduce((s, r) => s + r.after, 0);
  const people = preview.filter((r) => r.after > 0).length;
  const changed = preview.filter((r) => r.after !== r.before);
  const mjTotal = data ? [...data.balances.values()].filter((b) => b > 0).reduce((s, b) => s + b, 0) : 0;
  const fresh = data ? data.balances.size > 0 && data.ledgerRecs.length === 0 : false;

  const run = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const { data: res, error: e } = await db.rpc("sync_mj_receivables", { p: { as_of: data.asOf, merge: merging.map((m) => m.id) } });
      if (e) throw new Error(e.message);
      const r = res as { created: number; updated: number; merged: number; moved_payments: number; customers: number; outstanding: number };
      toast.success(`천년경영 미수와 맞췄어요 · ${r.customers.toLocaleString("ko-KR")}명 ${eok(r.outstanding)}`, {
        description: `새로 ${r.created}건 · 금액 바뀜 ${r.updated}건 · 합친 앱 미수금 ${r.merged}건${r.moved_payments ? ` · 옮긴 입금 ${r.moved_payments}건` : ""}`,
      });
      invalidateReceivables(qc);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      void refetch();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Scale className="h-5 w-5 text-primary" />천년경영 미수와 맞추기</DialogTitle>
          <DialogDescription>
            고객마다 앱 미수금을 천년경영(신천년) 잔액에 맞춰요. 남는 돈 = 천년경영 잔액 − 원장 기준일 뒤 앱에서 받은 입금. 돈 기록은 천년경영이 기준이에요.
          </DialogDescription>
        </DialogHeader>

        {error ? <p className="text-sm text-destructive">{(error as Error).message}</p> : isLoading || !data ? <Skeleton className="h-64 rounded-2xl" /> : (
          <div className="space-y-4 text-sm min-w-0">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl border p-3">
                <p className="text-xs text-muted-foreground">천년경영 미수 ({data.asOf} 원장)</p>
                <p className="text-lg font-extrabold tabular-nums">{eok(mjTotal)}</p>
                <p className="text-xs text-muted-foreground">{[...data.balances.values()].filter((b) => b > 0).length.toLocaleString("ko-KR")}명</p>
              </div>
              <div className="rounded-2xl border border-primary/40 bg-primary/5 p-3">
                <p className="text-xs text-muted-foreground">맞춘 뒤 앱 미수금 (천년경영 미수 건)</p>
                <p className="text-lg font-extrabold tabular-nums">{eok(total)}</p>
                <p className="text-xs text-muted-foreground">{people.toLocaleString("ko-KR")}명 · 바뀌는 고객 {changed.length.toLocaleString("ko-KR")}명</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {data.lastAsOf ? `지난번엔 ${data.lastAsOf} 원장으로 맞췄어요.` : "처음 맞추는 거예요."}
              {fresh && " 천년경영에 미수가 있는 고객마다 「천년경영 미수」가 한 건씩 생겨요."}
            </p>

            {choices.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-semibold">앱에서 따로 적은 미수금 {choices.length}건</h3>
                <p className="text-xs text-muted-foreground">체크한 건은 천년경영에 이미 들어간 것으로 보고 「천년경영 미수」로 합쳐요 (원장 기준일 뒤 입금은 같이 옮겨요). 아직 천년경영에 없는 건은 체크를 빼면 따로 남아요.</p>
                <ul className="rounded-2xl border divide-y">
                  {choices.map((c) => (
                    <li key={c.rec.id}>
                      <label className="flex items-start gap-3 p-3 cursor-pointer">
                        <Checkbox className="mt-0.5" checked={!!picked[c.rec.id]} onCheckedChange={(v) => setPicked((p) => ({ ...p, [c.rec.id]: !!v }))} disabled={busy} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline gap-x-2">
                            <b>{c.rec.customer_name ?? "고객"}</b>
                            <span className="text-xs text-muted-foreground">{SOURCE_TYPE_LABELS[c.rec.source_type as keyof typeof SOURCE_TYPE_LABELS] ?? c.rec.source_type} · {kstDate(c.rec.created_at)}{c.rec.notes ? ` · ${c.rec.notes}` : ""}</span>
                          </span>
                          <span className="block text-xs text-muted-foreground">천년경영 잔액 {won(data.balances.get(c.rec.customer_id) ?? 0)} · {c.reason}</span>
                        </span>
                        <span className="text-right shrink-0 tabular-nums">
                          <span className="block font-bold">{won(c.rec.amount - c.rec.paid_amount)}</span>
                          {c.rec.paid_amount > 0 && <span className="block text-[11px] text-muted-foreground">입금 {won(c.rec.paid_amount)}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {data.missing.length > 0 && (
              <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-1.5">
                <h3 className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300"><AlertTriangle className="h-4 w-4" />천년경영 원장에 안 보이는 앱 입금 {data.missing.length}건</h3>
                <p className="text-xs text-muted-foreground">앱에 기록한 입금과 같은 금액이 원장에 없어요. 맞추면 원장 기준으로 잔액이 다시 올라가니, 천년경영에 입금을 넣고 원장을 다시 가져와 주세요.</p>
                <ul className="text-xs space-y-0.5">
                  {data.missing.slice(0, 20).map((p) => <li key={p.id}>· {p.paid_date} {p.customer_name ?? "고객"} {won(p.amount)}</li>)}
                </ul>
              </section>
            )}

            {changed.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-semibold">바뀌는 고객 {changed.length.toLocaleString("ko-KR")}명</h3>
                <ul className="rounded-2xl border divide-y text-xs">
                  {(showAll ? changed : changed.slice(0, 8)).map((r) => (
                    <li key={r.customer_id} className="flex items-center gap-2 px-3 py-2">
                      <span className="flex-1 min-w-0 truncate font-medium">{r.name ?? "고객"}</span>
                      <span className="tabular-nums text-muted-foreground">{won(r.before)}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className={cn("tabular-nums font-bold", r.after > r.before ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>{won(r.after)}</span>
                    </li>
                  ))}
                </ul>
                {!showAll && changed.length > 8 && <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll(true)}>모두 보기</Button>}
              </section>
            )}
            {changed.length === 0 && choices.length === 0 && (
              <p className="rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 p-3 flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />이미 천년경영 미수와 같아요.</p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>닫기</Button>
          <Button onClick={run} disabled={!data || busy} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}맞추기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
