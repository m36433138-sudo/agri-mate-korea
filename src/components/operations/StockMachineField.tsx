import { useEffect, useState } from "react";
import { isOtherMachine } from "@/lib/otherMachine";
import { useQuery } from "@tanstack/react-query";
import { Search, Warehouse, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { StorageLocationBadge } from "@/components/machines/StorageLocation";
import { sortStockMachines, stockMachineLine, type BoardStockMachine } from "@/lib/stockBoard";
import { cn } from "@/lib/utils";

const db = supabase as any;
const COLS = "id, model_name, serial_number, machine_type, classification, manufacturer, storage_location, key_number, status";
/** 검색 글자를 PostgREST or 필터에 넣을 수 있게 (쉼표·괄호 빼기) */
const clean = (q: string) => q.trim().replace(/[,()%*\\]/g, " ").replace(/\s+/g, " ");

/** 줄에 이어 둔 기계 하나 (수정 창을 열 때) */
export function useBoardMachine(id: string | null | undefined) {
  return useQuery({
    queryKey: ["board-machine", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await db.from("machines").select(COLS).eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return (data ?? null) as BoardStockMachine | null;
    },
  });
}

/**
 * 작업현황판 「재고 기계」: 재고중인 기계(중고 먼저)를 모델·제조번호·키 번호·보관 위치로 찾아 고른다.
 */
export function StockMachineField({ value, onPick, onClear }: {
  value: BoardStockMachine | null; onPick: (m: BoardStockMachine) => void; onClear: () => void;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(clean(q)), 250); return () => clearTimeout(t); }, [q]);

  const { data: list = [], isLoading } = useQuery({
    queryKey: ["stock-machines-board", debounced],
    enabled: !value,
    staleTime: 30_000,
    queryFn: async () => {
      let query = db.from("machines").select(COLS).eq("status", "재고중")
        .order("entry_date", { ascending: false, nullsFirst: false }).limit(60);
      if (debounced) {
        const like = `%${debounced}%`;
        query = query.or(["model_name", "serial_number", "key_number", "storage_location", "manufacturer"].map((c) => `${c}.ilike.${like}`).join(","));
      }
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      // 타사기계는 손님 기계 기록이라 재고 수리 대상이 아니다
      return sortStockMachines(((data ?? []) as BoardStockMachine[]).filter((m) => !isOtherMachine(m.machine_type)));
    },
  });

  if (value) {
    const notStock = value.status && value.status !== "재고중";
    return (
      <div className={cn("rounded-xl border px-3 py-2.5 flex items-center gap-3", notStock ? "border-amber-500/50 bg-amber-500/10" : "border-primary/40 bg-primary/5")}>
        <Warehouse className="h-5 w-5 text-primary shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate flex items-center gap-1.5">
            {value.model_name || "모델 없음"}
            <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">{value.machine_type === "중고기계" ? "중고" : "새 기계"}</span>
            <StorageLocationBadge value={value.storage_location} className="shrink-0" />
          </p>
          <p className="text-xs text-muted-foreground truncate">{stockMachineLine(value) || "제조번호 없음"}</p>
          {notStock && <p className="text-xs font-medium text-amber-800 dark:text-amber-300 mt-0.5">이 기계는 이제 「{value.status}」 상태예요. 수리이력으로 넘기면 재고 수리가 아니라 그 기계 주인 수리로 들어가요.</p>}
        </div>
        <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onClear}>바꾸기</Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="모델명, 제조번호, 키 번호, 보관 위치" className="pl-9 pr-9" aria-label="재고 기계 찾기" />
        {q && <button type="button" aria-label="검색어 지우기" onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><X className="h-4 w-4" /></button>}
      </div>
      <div className="max-h-56 overflow-y-auto space-y-1.5 rounded-xl">
        {isLoading ? [1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)
          : list.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{debounced ? `재고중인 「${debounced}」 기계가 없어요.` : "재고중인 기계가 없어요. 중고기계 「중고 입고」나 기계관리에서 먼저 등록해 주세요."}</p>
          ) : list.map((m) => (
            <button key={m.id} type="button" onClick={() => onPick(m)}
              className="w-full text-left rounded-xl border px-3 py-2 hover:bg-muted/50 flex items-center gap-2">
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5 min-w-0"><span className="font-semibold truncate">{m.model_name || "모델 없음"}</span><StorageLocationBadge value={m.storage_location} className="shrink-0" /></span>
                <span className="block text-xs text-muted-foreground truncate">{stockMachineLine(m) || "제조번호 없음"}</span>
              </span>
              <span className={cn("shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full",
                m.machine_type === "중고기계" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}>
                {m.machine_type === "중고기계" ? "중고" : "새 기계"}
              </span>
            </button>
          ))}
      </div>
    </div>
  );
}
