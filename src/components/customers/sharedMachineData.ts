import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCustomerFamily } from "./familyData";
import { billOptions, sharedMachineGroups, type BillOption } from "@/lib/billCustomer";


export type RelatedMachine = {
  id: string; model_name: string | null; serial_number: string | null; machine_type: string | null;
  classification: string | null; customer_id: string | null; key_number: string | null; status: string | null;
};

/**
 * 관계 고객(법인·가족)의 기계 — 기계는 한 고객에게만 등록하고, 이어진 고객 화면·수리 등록에서 같이 본다.
 */
export function useRelatedMachines(customerId: string | null | undefined) {
  const { data: family } = useCustomerFamily(customerId);
  const relations = family?.relations ?? [];
  const relatedIds = [...new Set(relations.map((r) => r.other_id).filter(Boolean))].sort();
  const q = useQuery({
    queryKey: ["related-machines", customerId, relatedIds],
    enabled: !!customerId && relatedIds.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("machines")
        .select("id, model_name, serial_number, machine_type, classification, customer_id, key_number, status")
        .in("customer_id", relatedIds).order("model_name");
      if (error) throw new Error(error.message);
      return (data ?? []) as RelatedMachine[];
    },
  });
  const machines = relatedIds.length ? q.data ?? [] : [];
  return { relations, relatedIds, machines, groups: sharedMachineGroups(machines, relations), loading: q.isLoading };
}

/** 수리 청구 후보: 기계 주인 + 주인과 이어진 고객 (재고 기계는 청구가 없어 후보 없음) */
export function useBillOptions(machineId: string | null | undefined, enabled = true) {
  const ownerQ = useQuery({
    queryKey: ["machine-owner", machineId],
    enabled: enabled && !!machineId,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await supabase.from("machines").select("customer_id, status, customers(id, name)").eq("id", machineId!).maybeSingle();
      const c = data?.customers as { id: string; name: string } | null;
      return { owner: data?.status === "재고중" ? null : c ?? null };
    },
  });
  const owner = ownerQ.data?.owner ?? null;
  const { data: family } = useCustomerFamily(owner?.id);
  const options: BillOption[] = billOptions(owner, family?.relations ?? []);
  return { owner, options };
}
