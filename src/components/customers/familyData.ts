import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidateReceivables } from "@/components/receivables/receivableData";
import { normalizeFamily, type Billing, type FamilyInfo } from "@/lib/customerFamily";

const db = supabase as any;

/** 고객 한 명의 가족·관계와 미수 함께/따로 (customer_family RPC, 보는 사람 권한대로) */
export function useCustomerFamily(customerId: string | null | undefined) {
  return useQuery({
    queryKey: ["customer-family", customerId],
    enabled: !!customerId,
    staleTime: 30_000,
    queryFn: async (): Promise<FamilyInfo> => {
      const { data, error } = await db.rpc("customer_family", { p_customer: customerId });
      if (error) throw new Error(error.message);
      return normalizeFamily(data);
    },
  });
}

export type FamilyMember = { id: string; name: string; bill_to: string };

/** 미수 함께로 다른 분(대표) 장부에 적히는 고객 전부 — 미수금 관리·입금 확인에서 가족 이름으로 찾기 */
export function useFamilyMembers(enabled = true) {
  return useQuery({
    queryKey: ["family-members"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("customers").select("id, name, bill_to").not("bill_to", "is", null).limit(5000);
      if (error) return [] as FamilyMember[];
      return (data ?? []) as FamilyMember[];
    },
  });
}

/** 대표 고객 id → 그 장부에 함께 적는 가족 */
export function membersByHead(rows: FamilyMember[]): Map<string, { id: string; name: string }[]> {
  const m = new Map<string, { id: string; name: string }[]>();
  for (const r of rows) m.set(r.bill_to, [...(m.get(r.bill_to) ?? []), { id: r.id, name: r.name }]);
  return m;
}

/** 가족·장부가 바뀌면 다시 읽을 것들 */
export function invalidateFamily(qc: QueryClient) {
  for (const k of ["customer-family", "family-members", "customer", "customers", "customers-search", "customer-relations-all", "audit-row", "related-machines", "machine-owner"]) {
    qc.invalidateQueries({ queryKey: [k] });
  }
  invalidateReceivables(qc);
}

export type RelationInput = {
  a: string; b: string; a_role: string; b_role: string; note?: string | null;
  /** A 이름 정리 (비우면 그대로) */
  a_name?: string | null;
  /** 비우면 미수 함께/따로는 그대로 */
  billing?: Billing | null;
};

export async function saveRelation(p: RelationInput) {
  const { data, error } = await db.rpc("save_customer_relation", { p: { ...p, billing: p.billing ?? null } });
  if (error) throw new Error(error.message);
  return data as { id: string; billing: unknown };
}

export async function deleteRelation(id: string, separate: boolean) {
  const { error } = await db.rpc("delete_customer_relation", { p_id: id, p_separate: separate });
  if (error) throw new Error(error.message);
}

/** 미수 함께(대표 장부 고객 id) / 따로(null) */
export async function setBillTo(customerId: string, billTo: string | null) {
  const { data, error } = await db.rpc("set_customer_bill_to", { p_customer: customerId, p_bill_to: billTo });
  if (error) throw new Error(error.message);
  return data as { changed: boolean; bill_to: string | null };
}

export type MergePreview = {
  id: string; name: string; phone: string | null; phone2: string | null; address: string | null; created_at: string;
  has_account: boolean; bill_to: string | null;
  machines: number; repairs: number; part_sales: number; ledger_mj: number; ledger_app: number; codes: string | null;
  outstanding: number | null; onsite: number; quotes: number; members: number; relations: number;
};

export function useMergePreview(ids: string[], enabled = true) {
  return useQuery({
    queryKey: ["customer-merge-preview", ...ids],
    enabled: enabled && ids.length === 2 && ids[0] !== ids[1],
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("customer_merge_preview", { p_ids: ids });
      if (error) throw new Error(error.message);
      return (data ?? []) as MergePreview[];
    },
  });
}

/** 관리자: src를 dst에 합친다 (이름·대표 연락처는 고른 대로, 다른 번호는 두 번째 연락처로) */
export async function mergeCustomers(p: { src: string; dst: string; name: string; phone: string | null; reason: string }) {
  const { data, error } = await db.rpc("merge_customers_named", { p });
  if (error) throw new Error(error.message);
  return data as Record<string, number>;
}

/** 이미 이어진 두 고객 사이 (이름 정리 도우미에서 빼기) */
export function useAllRelationPairs(enabled = true) {
  return useQuery({
    queryKey: ["customer-relations-all"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.from("customer_relations").select("customer_a, customer_b").limit(10000);
      if (error) return [] as { customer_a: string; customer_b: string }[];
      return (data ?? []) as { customer_a: string; customer_b: string }[];
    },
  });
}

/** 천년경영 신천년 계정이 있는 고객 (미수 함께 기본값: 계정 있는 쪽 장부로) */
export function useNewBookAccounts(ids: string[], enabled = true) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["new-book-accounts", sorted],
    enabled: enabled && sorted.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const out = new Set<string>();
      for (let i = 0; i < sorted.length; i += 200) {
        const { data } = await db.from("customer_legacy_codes").select("customer_id").eq("book", "new").in("customer_id", sorted.slice(i, i + 200));
        for (const r of (data ?? []) as { customer_id: string }[]) out.add(r.customer_id);
      }
      return out;
    },
  });
}
