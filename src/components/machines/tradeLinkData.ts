import { useQuery, type QueryClient } from "@tanstack/react-query";
import { invalidateLedgerMoves } from "@/components/customers/ledgerData";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateUsed } from "@/components/used/usedData";
import type { LinkOptions } from "@/lib/tradeLink";

/** 그 손님에게 판 기계 · 그 손님에게서 받아 두고 아직 판매에 안 이은 중고 (최근 2년) */
export const useTradeLinkOptions = (customerId: string | null | undefined, enabled = true) => useQuery({
  queryKey: ["trade-link-options", customerId],
  enabled: enabled && !!customerId,
  staleTime: 0,
  queryFn: async (): Promise<LinkOptions> => {
    const { data, error } = await db.rpc("trade_link_options", { p_customer: customerId });
    if (error) throw new Error(error.message);
    return data as LinkOptions;
  },
});

export type ReceivedTrade = { id: string; machine_id: string; model: string; price: number | null; event_date: string; sale_history_id: string | null; from_customer_id: string | null };
/** 판매 이력 줄 옆에 보일 짝: 이 중고를 받고 판 기계, 이 기계를 팔면서 받은 중고 */
export const useTradePartners = (machineId: string | undefined, relatedIds: string[]) => useQuery({
  queryKey: ["machine-sales-history", machineId, "partners", relatedIds.join(",")],
  enabled: !!machineId,
  queryFn: async () => {
    const [rel, got] = await Promise.all([
      relatedIds.length ? db.from("machines").select("id, model_name").in("id", relatedIds) : Promise.resolve({ data: [], error: null }),
      db.from("machine_sales_history").select("id, machine_id, price, event_date, sale_history_id, from_customer_id, machines!machine_sales_history_machine_id_fkey(model_name)")
        .eq("event_type", "trade_in").eq("related_machine_id", machineId).neq("machine_id", machineId),
    ]);
    if (rel.error) throw new Error(rel.error.message);
    if (got.error) throw new Error(got.error.message);
    const names: Record<string, string> = Object.fromEntries((rel.data as { id: string; model_name: string }[]).map((m) => [m.id, m.model_name]));
    const received = (got.data as (Omit<ReceivedTrade, "model"> & { machines: { model_name: string } | null })[]).map(({ machines, ...t }): ReceivedTrade => ({ ...t, model: machines?.model_name ?? "중고" }));
    return { names, received };
  },
});

/** 중고 인수·잇기·떼기 뒤 다시 읽을 것 */
export function invalidateTradeLinks(qc: QueryClient) {
  invalidateLedgerMoves(qc);
  for (const k of ["trade-link-options", "customers", "sale-costs", "sale-profits"]) void qc.invalidateQueries({ queryKey: [k] });
  invalidateUsed(qc);
}
