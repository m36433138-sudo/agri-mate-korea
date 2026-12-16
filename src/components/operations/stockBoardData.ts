import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { prevOwnerMap, type PrevOwner, type PrevOwnerListing } from "@/lib/stockBoard";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 새 칸·함수(출고 준비)는 생성된 타입에 아직 없다
const db = supabase as any;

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

/** 현황판 재고 기계 줄의 지금 기계 상태 (보관 위치·재고중/판매완료·산 사람) — 판매 처리 창에도 넘긴다 */
export type BoardStockInfo = {
  id: string; status: string | null; storage_location: string | null; machine_type: string | null;
  model_name: string | null; serial_number: string | null; manufacturer: string | null;
  entry_date: string | null; purchase_price: number | null; customer_id: string | null;
  customer: { name: string | null } | null;
};

export function useStockBoardMachines(machineIds: string[]) {
  const ids = [...new Set(machineIds)].sort();
  return useQuery<Map<string, BoardStockInfo>>({
    queryKey: ["board-stock-machines", ids.join(",")],
    enabled: ids.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("machines")
        .select("id, status, storage_location, machine_type, model_name, serial_number, manufacturer, entry_date, purchase_price, customer_id, customer:customers!machines_customer_id_fkey(name)")
        .in("id", ids);
      if (error) throw new Error(error.message);
      return new Map(((data ?? []) as unknown as BoardStockInfo[]).map((m) => [m.id, m]));
    },
  });
}

/** 출고 전 할 일 기본 목록 (새 기계 / 중고) */
export function usePrepTemplates(enabled = true) {
  return useQuery<Record<"new" | "used", string[]>>({
    queryKey: ["board-prep-templates"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("board_prep_templates").select("kind, items");
      if (error) throw new Error(error.message);
      const out: Record<"new" | "used", string[]> = { new: [], used: [] };
      for (const r of (data ?? []) as { kind: "new" | "used"; items: string[] | null }[]) out[r.kind] = r.items ?? [];
      return out;
    },
  });
}

export async function savePrepTemplate(kind: "new" | "used", items: string[]) {
  const { error } = await db.from("board_prep_templates")
    .upsert({ kind, items, updated_at: new Date().toISOString() }, { onConflict: "kind" });
  if (error) throw new Error(error.message);
}

/** 할 일 하나 체크/해제 → 바뀐 목록 */
export async function setPrepCheck(rowId: string, key: string, done: boolean): Promise<unknown> {
  const { data, error } = await db.rpc("set_prep_check", { p_row: rowId, p_key: key, p_done: done });
  if (error) throw new Error(error.message);
  return data;
}

/** 할 일 목록 고치기 (키가 같은 항목은 한 사람·시각 유지) → 바뀐 목록 */
export async function savePrepItems(rowId: string, items: { k?: string; label: string }[]): Promise<unknown> {
  const { data, error } = await db.rpc("save_prep_items", { p_row: rowId, p_items: items });
  if (error) throw new Error(error.message);
  return data;
}

/** 출고 손님 정하기/지우기 */
export async function setBoardBuyer(rowId: string, customerId: string | null) {
  const { error } = await db.from("operation_rows").update({ buyer_customer_id: customerId }).eq("id", rowId);
  if (error) throw new Error(error.message);
}
