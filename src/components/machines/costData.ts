import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { activeSales, groupStockRepairs, sumRepairs, type HistoryEvent, type StockRepair } from "@/lib/saleProfit";

export type OpenSheet = { purchase_cost: number | null; parts_cost: number; labor_cost: number; transport_cost: number; other_cost: number; memo: string | null };

/** 수리이력을 저장·고친 뒤 원가·손익 화면도 새로 읽게 */
export const COST_QUERY_KEYS = ["sale-costs", "sale-profits", "stock-costs"] as const;

/**
 * 아직 안 판 기계의 재고 원가: 넣어 둔 원가(history_id 없는 줄)와, 어느 판매에도 안 들어간 재고 수리(부품·공임).
 * 판매 처리 창이 이 값으로 손익 칸을 채운다.
 */
export function useStockCostSheet(machineId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["sale-costs", "open", machineId],
    enabled: enabled && !!machineId,
    queryFn: async () => {
      const [c, r, h] = await Promise.all([
        supabase.from("machine_sale_costs" as never).select("purchase_cost, parts_cost, labor_cost, transport_cost, other_cost, memo")
          .eq("machine_id", machineId!).is("history_id", null).maybeSingle(),
        supabase.from("repairs").select("id, repair_date, repair_content, labor_cost, repair_parts(quantity, unit_price)")
          .eq("machine_id", machineId!).eq("stock_repair" as never, true as never),
        supabase.from("machine_sales_history").select("id, event_type, event_date, created_at, price").eq("machine_id", machineId!),
      ]);
      if (r.error) throw r.error;
      if (h.error) throw h.error;
      const repairs = groupStockRepairs(activeSales((h.data ?? []) as HistoryEvent[]), (r.data ?? []) as unknown as StockRepair[]).get(null) ?? [];
      return { sheet: (c.data ?? null) as OpenSheet | null, repairs, repair: sumRepairs(repairs) };
    },
  });
}
