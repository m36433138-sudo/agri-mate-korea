import { useQuery, type QueryClient } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";
import { evaluatePromises, payEvents, type PaymentPromise, type PromiseView } from "@/lib/promises";

export type MjSyncRow = {
  id: string; as_of: string; synced_at: string; synced_by_name: string | null;
  summary: { created?: number; updated?: number; merged?: number; moved_payments?: number; customers?: number; outstanding?: number };
};

export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 신천년 원장 기준일(가져온 마지막 날짜)과 마지막으로 맞춘 기록 */
export function useMjSyncState() {
  return useQuery({
    queryKey: ["mj-sync"],
    staleTime: 60_000,
    queryFn: async () => {
      const [{ data: last }, { data: led }] = await Promise.all([
        db.from("mj_receivable_syncs").select("*").order("synced_at", { ascending: false }).limit(1),
        db.from("ledger_entries").select("entry_date").eq("book", "new").order("entry_date", { ascending: false }).limit(1),
      ]);
      return { last: ((last ?? [])[0] ?? null) as MjSyncRow | null, asOf: ((led ?? [])[0]?.entry_date ?? null) as string | null };
    },
  });
}

/** 맞춘 뒤·약속 바꾼 뒤 같이 새로 읽을 것 */
export function invalidateReceivables(qc: QueryClient) {
  for (const k of ["finance", "mj-sync", "mj-receivables", "customer-receivables", "promises", "customer-ledger", "mj-reconcile"]) qc.invalidateQueries({ queryKey: [k] });
}

export type PromiseRow = PaymentPromise & { customers?: { id: string; name: string; phone: string | null } | null };

/** 입금 약속 + 지켰는지 (천년경영 원장 입금 + 기준일 뒤 앱 입금) */
export function usePromises(customerId?: string) {
  const { data: sync } = useMjSyncState();
  const asOf = sync?.asOf ?? null;
  return useQuery({
    queryKey: ["promises", customerId ?? "all", asOf],
    enabled: !!sync,
    staleTime: 30_000,
    queryFn: async () => {
      let q = db.from("receivable_promises").select("*, customers(id, name, phone)").order("promised_on");
      if (customerId) q = q.eq("customer_id", customerId);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as PromiseRow[];
      const ids = [...new Set(rows.map((r) => r.customer_id))];
      const since = rows.reduce((m, r) => (r.made_on < m ? r.made_on : m), "9999-12-31");
      const ledger: { customer_id: string; entry_date: string; paid_amount: number }[] = [];
      const app: { customer_id: string; paid_date: string; amount: number; created_at: string | null }[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const [{ data: l }, { data: a }] = await Promise.all([
          db.from("ledger_entries").select("customer_id, entry_date, paid_amount").eq("book", "new").eq("kind", "payment").gt("paid_amount", 0).gte("entry_date", since).in("customer_id", chunk),
          db.from("finance_payments").select("amount, paid_date, created_at, finance_records!inner(customer_id)").eq("is_discount", false).gte("paid_date", since).in("finance_records.customer_id", chunk),
        ]);
        ledger.push(...((l ?? []) as typeof ledger));
        for (const p of (a ?? []) as { amount: number; paid_date: string; created_at: string | null; finance_records: { customer_id: string } }[]) app.push({ customer_id: p.finance_records.customer_id, paid_date: p.paid_date, amount: p.amount, created_at: p.created_at });
      }
      const views = evaluatePromises(rows, payEvents(ledger, app, asOf), kstToday(), asOf) as (PromiseView & { customers?: PromiseRow["customers"] })[];
      return { views, asOf };
    },
  });
}
