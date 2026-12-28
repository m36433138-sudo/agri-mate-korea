import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { STOCK_REPAIR_COLUMNS, type StockRepairDetail } from "@/components/machines/costData";
import type { RepairDraft } from "@/hooks/useRepairDrafts";
import { dbToSheetRow } from "@/lib/operationRows";
import { groupStockRepairs, type HistoryEvent } from "@/lib/saleProfit";
import type { SheetRow } from "@/types/operations";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 앱 전용 칸·함수(기계 연결, 확인)는 생성된 타입에 아직 없다
const db = supabase as any;
const NONE = new Map<string, StockRepairDetail[]>();

/**
 * 재고 기계마다 지금 재고 기간에 한 수리 (중고 매물 「정비 · 원가」와 같은 규칙: 이미 판매로 넘어간 수리는 뺀다).
 * 어느 화면에서 적었든 기계로 모은다. 열쇠가 "sale-costs"로 시작해 수리를 저장하면 같이 새로 읽는다.
 */
export function useStockRepairs(machineIds: string[]) {
  const ids = [...new Set(machineIds)].sort();
  const { data = NONE, isLoading } = useQuery<Map<string, StockRepairDetail[]>>({
    queryKey: ["sale-costs", "board", ids.join(",")], enabled: ids.length > 0, staleTime: 30_000,
    queryFn: async () => {
      const [r, h] = await Promise.all([
        db.from("repairs").select(STOCK_REPAIR_COLUMNS).in("machine_id", ids).eq("stock_repair", true),
        db.from("machine_sales_history").select("id, machine_id, event_type, event_date, created_at, price").in("machine_id", ids),
      ]);
      if (r.error) throw new Error(r.error.message);
      if (h.error) throw new Error(h.error.message);
      const repairs = r.data as StockRepairDetail[], history = h.data as (HistoryEvent & { machine_id: string })[];
      return new Map(ids.map((id) => [id, groupStockRepairs(history.filter((e) => e.machine_id === id), repairs.filter((x) => x.machine_id === id)).get(null) ?? []]));
    },
  });
  return { repairs: data, isLoading };
}

/** 이 재고 기계가 올라가 있는(아직 출고 안 한) 작업현황판 줄과, 거기 적어 둔 임시 수리 */
export type MachineBoardWork = { row: SheetRow; draft: RepairDraft | null };
export function useMachineBoardWork(machineId: string | null | undefined, enabled = true) {
  return useQuery<MachineBoardWork | null>({
    queryKey: ["repair-drafts", "machine", machineId], enabled: enabled && !!machineId, staleTime: 15_000,
    queryFn: async () => {
      const { data: row, error } = await db.from("operation_rows").select("*").eq("machine_id", machineId).eq("source_tab", "active").eq("is_completed", false)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      if (!row) return null;
      const { data: draft, error: de } = await db.from("operation_repair_drafts").select("*, parts:operation_repair_draft_parts(*)").eq("branch", row.branch).eq("row_index", row.row_index).maybeSingle();
      if (de) throw new Error(de.message);
      return { row: dbToSheetRow(row), draft: draft as RepairDraft | null };
    },
  });
}

/** 이미 올린 수리를 이 작업의 수리로 확인 (잇기 + 빈 기사·시간 채우기 + 출고 전 할 일 체크를 한 번에) */
export async function confirmBoardRepair(p: { row_id: string; repair_id: string; technician?: string | null; hours?: number | null; prep_key?: string | null }) {
  const { data, error } = await db.rpc("confirm_board_repair", { p });
  if (error) throw new Error(error.message);
  return data as { repair_id: string; filled: boolean; fill_skipped: boolean };
}
/** 확인 풀기: 수리이력과 적어 둔 내용은 그대로 두고 연결만 끊는다 */
export async function releaseBoardRepair(draftId: string) {
  const { error } = await db.from("operation_repair_drafts").update({ repair_id: null, converted_at: null, is_finalized: false, updated_at: new Date().toISOString() }).eq("id", draftId);
  if (error) throw new Error(error.message);
}
