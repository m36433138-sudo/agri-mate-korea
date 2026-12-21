import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizeRow, type OwnMachine, type PriceRow, type ProductRef } from "@/lib/priceBook";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- machine_price_book·can_view_price_book(0112)은 생성된 타입에 아직 없다
const db = supabase as any;

/**
 * 공급가·원가표를 볼 수 있는 계정인지 (price_book_viewers, migration 0112).
 * 관리자라도 목록에 없으면 false 라서 메뉴도 안 보인다. 실제로 막는 것은 DB RLS 다.
 */
export function usePriceBookAccess(userId: string | null | undefined, enabled = true) {
  return useQuery<boolean>({
    queryKey: ["price-book", "access", userId ?? null],
    enabled: !!userId && enabled,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("can_view_price_book");
      if (error) return false;
      return data === true;
    },
  });
}

export function usePriceBook(enabled: boolean) {
  return useQuery<PriceRow[]>({
    queryKey: ["price-book", "rows"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db.from("machine_price_book").select("*")
        .order("sort_order", { ascending: true }).order("model", { ascending: true }).limit(2000);
      if (error) throw error;
      return (data ?? []).map((r: Record<string, unknown>) => normalizeRow(r));
    },
  });
}

/** 줄을 카탈로그 모델에 잇기 위한 제품 목록 (이름·제조사만) */
export function usePriceBookProducts(enabled: boolean) {
  return useQuery<ProductRef[]>({
    queryKey: ["price-book", "products"],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("quote_products").select("id, name, brand, machine_group")
        .order("sort_order", { ascending: true }).order("name", { ascending: true }).limit(2000);
      if (error) throw error;
      return (data ?? []) as ProductRef[];
    },
  });
}

/** 우리 매장 재고: 재고중 새 기계 (제조사·모델·매입가만). 공급가·원가표 화면에서만 쓴다 */
export function usePriceBookOwnStock(enabled: boolean) {
  return useQuery<OwnMachine[]>({
    queryKey: ["price-book", "own-stock"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("machines").select("manufacturer, model_name, machine_type, purchase_price")
        .eq("status", "재고중").eq("machine_type", "새기계").limit(5000);
      if (error) throw error;
      return (data ?? []) as OwnMachine[];
    },
  });
}

export function useSavePriceRow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string | null; payload: Record<string, unknown> }) => {
      const q = id ? db.from("machine_price_book").update(payload).eq("id", id) : db.from("machine_price_book").insert(payload);
      const { error } = await q;
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["price-book", "rows"] }),
  });
}

export function useDeletePriceRow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("machine_price_book").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["price-book", "rows"] }),
  });
}
