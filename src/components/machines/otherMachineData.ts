import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { OTHER_MACHINE_TYPES, type OtherMachine } from "@/lib/otherMachine";

export const OTHER_MACHINES_KEY = ["other-machines"] as const;

/** 등록된 타사기계(다른 곳에서 산 손님 기계) — 몇 대 안 돼서 한 번에 읽어 작업현황판 줄과 맞춰 본다 */
export function useOtherMachines(enabled = true) {
  return useQuery({
    queryKey: OTHER_MACHINES_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("machines")
        .select("id, model_name, serial_number, manufacturer, customer_id, customers(name, phone, phone2)")
        .in("machine_type", [...OTHER_MACHINE_TYPES])
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as unknown as OtherMachine[];
    },
  });
}
