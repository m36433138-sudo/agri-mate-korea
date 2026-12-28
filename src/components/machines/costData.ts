import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { groupStockRepairs, sumRepairs, type HistoryEvent, type StockRepair, type StockRow } from "@/lib/saleProfit";

/** 재고 수리 한 건 (부품 이름까지, 수리 수정 창에 그대로 넘길 수 있게 줄 전체) */
export type StockRepairDetail = Omit<StockRepair, "repair_parts"> & {
  technician?: string | null; operating_hours?: number | null; notes?: string | null; machine_id?: string | null; machines?: { model_name: string | null; serial_number: string | null } | null;
  repair_parts: { quantity: number; unit_price: number; parts?: { part_name: string | null; part_number: string | null } | null }[];
};

export type OpenSheet = { purchase_cost: number | null; parts_cost: number; labor_cost: number; transport_cost: number; other_cost: number; memo: string | null };

/** 재고 수리 목록이 읽는 칸 (수리 수정 창에 그대로 넘긴다) */
export const STOCK_REPAIR_COLUMNS = "*, machines(model_name, serial_number), repair_parts(quantity, unit_price, parts(part_name, part_number))";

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
        supabase.from("repairs").select(STOCK_REPAIR_COLUMNS)
          .eq("machine_id", machineId!).eq("stock_repair" as never, true as never),
        supabase.from("machine_sales_history").select("id, event_type, event_date, created_at, price").eq("machine_id", machineId!),
      ]);
      if (r.error) throw r.error;
      if (h.error) throw h.error;
      const repairs = groupStockRepairs((h.data ?? []) as HistoryEvent[], (r.data ?? []) as unknown as StockRepairDetail[]).get(null) ?? [];
      return { sheet: (c.data ?? null) as OpenSheet | null, repairs, repair: sumRepairs(repairs) };
    },
  });
}

/** 아직 안 판 기계 전체의 재고 원가 (손익·매출 「재고 원가」, 중고기계 매물 카드) */
export function useStockCosts(enabled = true) {
  return useQuery({
    queryKey: ["stock-costs"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("machine_stock_costs" as never);
      if (error) throw error;
      return (data ?? []) as unknown as StockRow[];
    },
  });
}
