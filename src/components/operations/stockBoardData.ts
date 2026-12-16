import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { prevOwnerMap, type PrevOwner, type PrevOwnerListing } from "@/lib/stockBoard";

/** 작업현황판의 재고 기계 줄 → 중고 매물에 적힌 전 주인 (기계 id별) */
export function useStockPrevOwners(machineIds: string[]) {
  const ids = [...new Set(machineIds)].sort();
  return useQuery<Map<string, PrevOwner>>({
    queryKey: ["board-prev-owners", ids.join(",")],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("used_listings")
        .select("machine_id, prev_owner_name, prev_owner_phone, prev_owner:customers!used_listings_prev_owner_customer_id_fkey(name, phone)")
        .in("machine_id", ids);
      if (error) throw new Error(error.message);
      return prevOwnerMap((data ?? []) as unknown as PrevOwnerListing[]);
    },
  });
}
