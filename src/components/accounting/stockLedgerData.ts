import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { normalizeRow, type StockLedgerRow } from "@/lib/stockLedger";

/**
 * 재고 수불부 줄 전부. 지점·품번마다 한 줄이라 7천 줄이 넘어서, Data API 한 번에 1,000줄 제한에
 * 잘리지 않게 품번·지점 순서(함수의 ORDER BY)로 나눠 받는다. 한 쪽마다 처음부터 다시 셈하는 함수라 네 쪽씩 같이 받는다.
 */
export async function fetchInventoryLedger(from: string, to: string, branch?: string | null): Promise<StockLedgerRow[]> {
  const args = { p_from: from, p_to: to, ...(branch ? { p_branch: branch } : {}) };
  const rows = await fetchAllRows((a, b) => supabase.rpc("inventory_ledger", args).range(a, b), 1000, 4);
  return rows.map((r) => normalizeRow(r as Partial<StockLedgerRow>));
}
