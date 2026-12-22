import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { buildLocIndex, type LocRow } from "@/lib/partLocation";

export type Branch = "장흥" | "강진";

export type InventoryItem = {
  id: string;
  branch: string;
  part_code: string;
  part_name: string;
  part_name_en: string | null;
  alt_part_code: string | null;
  quantity: number | null;
  purchase_price: number | null;
  sales_price: number | null;
  location_main: string | null;
  location_sub: string | null;
  min_stock: number | null;
};

type StockRow = LocRow & { min_stock: number | null };
const PAGE = 1000;

/** 한 창고의 모든 줄에서 수량·위치만 (이름·값은 보일 때 따로). 첫 쪽에서 전체 수를 알아내 나머지를 한꺼번에 받는다. */
async function fetchBranchStock(branch: Branch): Promise<StockRow[]> {
  const page = async (from: number, count?: "exact") => {
    const res = await supabase.from("inventory").select("part_code, quantity, min_stock, location_main, location_sub", { count })
      .eq("branch", branch).order("id").range(from, from + PAGE - 1);
    if (res.error) throw res.error;
    return res;
  };
  const first = await page(0, "exact");
  const starts: number[] = [];
  for (let from = PAGE; from < (first.count ?? 0); from += PAGE) starts.push(from);
  const rest = await Promise.all(starts.map((from) => page(from)));
  return [first, ...rest].flatMap((r) => r.data ?? []);
}

/** 재고 현황 숫자와 위치 정리표 (같은 자료로 둘 다 만든다) */
export function useBranchStock(branch: Branch, enabled = true) {
  const query = useQuery({ queryKey: ["inventory-stats", branch], enabled, staleTime: 3 * 60_000, queryFn: () => fetchBranchStock(branch) });
  const rows = query.data;
  const index = useMemo(() => (rows ? buildLocIndex(rows) : null), [rows]);
  const stats = useMemo(() => rows && {
    totalItems: rows.length,
    totalQty: rows.reduce((s, i) => s + (i.quantity ?? 0), 0),
    lowStockCount: rows.filter((i) => (i.quantity ?? 0) < (i.min_stock ?? 1)).length,
  }, [rows]);
  return { index, stats, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch };
}

/** 화면에 보이는 부품들의 이름·값 (품번 → 줄). 키가 inventory-search로 시작해서 재고를 고치면 같이 새로 읽는다. */
export function useLocationParts(branch: Branch, codes: string[]) {
  return useQuery({
    queryKey: ["inventory-search", branch, "위치", codes],
    enabled: codes.length > 0,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < codes.length; i += 100) chunks.push(codes.slice(i, i + 100));
      const pages = await Promise.all(chunks.map(async (c) => {
        const { data, error } = await supabase.from("inventory").select("*").eq("branch", branch).in("part_code", c);
        if (error) throw error;
        return data as InventoryItem[];
      }));
      return new Map(pages.flat().map((r) => [r.part_code, r]));
    },
  });
}
