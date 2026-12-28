import { useQuery, type QueryClient } from "@tanstack/react-query";
import { callRpc } from "@/lib/callRpc";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables } from "@/components/receivables/receivableData";

/** 맡아 둔 계약금 한 건 (customer_advance_list) */
export type AdvanceMove = { type: "use" | "refund"; id: string; on: string; amount: number; note: string | null; method?: string; bank?: boolean };
export type Advance = {
  id: string; customer_id: string; customer: string; received_on: string; amount: number; left: number; method: string; purpose: string;
  machine_id: string | null; machine: string | null; note: string | null; bank: boolean; by: string | null; moves: AdvanceMove[];
};
export const ADVANCES_KEY = "customer-advances";

/** 한 고객의 계약금 모두. all 이면 아직 남아 있는 것 모두 (미수금 관리) */
export function useAdvances(customer: string | null | undefined, opt: { all?: boolean; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [ADVANCES_KEY, customer ?? "all"], staleTime: 15_000, enabled: (opt.enabled ?? true) && (!!customer || !!opt.all),
    queryFn: async () => (await callRpc<Advance[]>("customer_advance_list", { p_customer: customer ?? null })) ?? [],
  });
}
export const leftOf = (rows: Advance[] | undefined): number => (rows ?? []).reduce((s, a) => s + Number(a.left), 0);
/** 그날까지 받은 것만 쓸 수 있다 */
export const usableOn = (rows: Advance[] | undefined, on: string): number => (rows ?? []).reduce((s, a) => s + (a.received_on <= on ? Number(a.left) : 0), 0);

export function invalidateAdvances(qc: QueryClient) {
  invalidateReceivables(qc);
  for (const k of [ADVANCES_KEY, "payment-slips", "bank-deposits", "flow"]) void qc.invalidateQueries({ queryKey: [k] });
}

export type FamilyHead = { id: string; name: string };
/**
 * 이 고객의 남은 미수 = 거래 원장 잔액 (고객 계정 한 건, 합쳐진 옛 미수금은 빼고).
 * 미수 함께(가족 대표 장부)면 대표 장부 잔액까지 더한다: 입금은 자기 장부 먼저, 남으면 대표 장부로 들어간다.
 */
export async function outstandingOf(customerId: string): Promise<{ total: number; head: FamilyHead | null }> {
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
export function useOutstanding(customerId: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: ["customer-outstanding", customerId], enabled: enabled && !!customerId, staleTime: 0, queryFn: () => outstandingOf(customerId!) });
}
