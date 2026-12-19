import { useQuery, type QueryClient } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";
import { evaluatePromises, payEvents, type PaymentPromise, type PromiseView } from "@/lib/promises";
import { nearbyRange, type NearbyLine } from "@/lib/customerLedger";
import { mjWindow, MJ_OVERLAP_DAYS, type MjSaleLine, type OverlapRow } from "@/lib/mjOverlap";
import { fetchAllRows } from "@/lib/pagination";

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
  for (const k of ["finance", "mj-sync", "mj-receivables", "customer-receivables", "customer-family", "promises", "customer-ledger", "mj-reconcile", "customer-outstanding", "ledger-switch", "ledger-overlaps"]) qc.invalidateQueries({ queryKey: [k] });
}

/**
 * 장부 전환일: 이 날 전은 천년경영이 정본(고객마다 이월), 이 날부터는 CSGM 거래 원장이 장부.
 * 아직 장부 설정이 없는 DB면 null (예전처럼 동작).
 */
export function useLedgerSwitchDate() {
  return useQuery({
    queryKey: ["ledger-switch"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("ledger_settings").select("switch_date").eq("id", 1).maybeSingle();
      if (error) return null;
      return (data?.switch_date as string | undefined) ?? null;
    },
  });
}

/** 이 고객 거래가 적히는 장부들: 자기 장부 + 미수 함께면 가족 대표 장부 (두 번 적기 검사는 둘 다 본다) */
async function bookOwners(customerId: string): Promise<string[]> {
  const { data } = await db.from("customers").select("bill_to").eq("id", customerId).maybeSingle();
  const head = (data as { bill_to: string | null } | null)?.bill_to;
  return head && head !== customerId ? [customerId, head] : [customerId];
}

/** 이 고객 CSGM 원장(book app)에서 date 앞뒤 며칠의 매출 줄 — 같은 거래를 두 번 적는지 볼 때 */
export function useNearbyLedgerLines(customerId: string | null | undefined, date: string, enabled = true) {
  return useQuery({
    queryKey: ["customer-ledger", "nearby", customerId, date],
    enabled: enabled && !!customerId && /^\d{4}-\d{2}-\d{2}$/.test(date),
    staleTime: 30_000,
    queryFn: async () => {
      const [from, to] = nearbyRange(date);
      const owners = await bookOwners(customerId!);
      const { data, error } = await db.from("ledger_entries").select("entry_date, item_name, total_amount, origin_type, origin_id, kind")
        .in("customer_id", owners).eq("book", "app").eq("kind", "sale").gte("entry_date", from).lte("entry_date", to).limit(200);
      if (error) return [] as NearbyLine[];
      return (data ?? []).map((r: NearbyLine) => ({ ...r, total_amount: Number(r.total_amount) || 0 })) as NearbyLine[];
    },
  });
}

/**
 * 이 고객 천년경영(신천년) 매출 줄 — 장부 전환일 전 1년.
 * 전환일 전 거래는 천년경영 원장이 장부라, 같은 거래를 앱에서 또 저장하면 두 번 잡힌다 (저장 전에 견준다).
 */
export function useMjWindowLines(customerId: string | null | undefined, enabled = true) {
  const { data: switchDate } = useLedgerSwitchDate();
  return useQuery({
    queryKey: ["customer-ledger", "mj-window", customerId, switchDate ?? null],
    enabled: enabled && !!customerId && !!switchDate,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [from, to] = mjWindow(switchDate!);
      // 미수 함께면 가족 대표 장부(천년경영에서 그분 이름으로 적던 거래)도 같이 본다
      const owners = await bookOwners(customerId!);
      const rows = await fetchAllRows<MjSaleLine & { customer_id: string }>((a, b) => db.from("ledger_entries").select("customer_id, entry_date, item_name, total_amount")
        .in("customer_id", owners).eq("book", "new").eq("kind", "sale").gte("entry_date", from).lt("entry_date", to)
        .order("entry_date").order("source_key").range(a, b));
      return rows.map(({ customer_id, ...r }) => ({ ...r, owner: customer_id, total_amount: Number(r.total_amount) || 0 }));
    },
  });
}

/** 천년경영 겹침 검토: 전환일 뒤 앱 거래 중 전환일 전 1년 안 천년경영 매출과 같은 고객·같은 금액인 것 */
export function useLedgerOverlaps(includeDismissed = false) {
  return useQuery({
    queryKey: ["ledger-overlaps", includeDismissed],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("ledger_mj_overlaps", { p_days: MJ_OVERLAP_DAYS, p_include_dismissed: includeDismissed });
      if (error) throw new Error(error.message);
      return ((data ?? []) as OverlapRow[]).map((r) => ({ ...r, amount: Number(r.amount) || 0 }));
    },
  });
}

/** 하루 전 (YYYY-MM-DD) */
export const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export type PromiseRow = PaymentPromise & { customers?: { id: string; name: string; phone: string | null } | null };

/** 입금 약속 + 지켰는지 (전환일 전은 천년경영 원장 입금, 전환일부터는 CSGM 입금) */
export function usePromises(customerId?: string) {
  const { data: sync } = useMjSyncState();
  const { data: switchDate, isFetched: switchKnown } = useLedgerSwitchDate();
  // 장부 전환 뒤에는 전환일 전날까지만 천년경영 입금을 본다 (그 뒤로 가져온 천년경영 줄은 비교용)
  const asOf = switchDate ? dayBefore(switchDate) : sync?.asOf ?? null;
  return useQuery({
    queryKey: ["promises", customerId ?? "all", asOf],
    enabled: !!sync && switchKnown,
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
