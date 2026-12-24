import { useEffect, useState } from "react";
import { isOtherMachine } from "@/lib/otherMachine";
import { useQuery } from "@tanstack/react-query";
import { HandCoins, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import MachineSaleDialog, { type SaleMachine } from "@/components/machines/MachineSaleDialog";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { StorageLocationBadge } from "@/components/machines/StorageLocation";
import { useBoardReservations } from "@/components/operations/stockBoardData";

const db = supabase as any;
const COLUMNS = "id, model_name, serial_number, manufacturer, machine_type, classification, entry_date, purchase_price, storage_location";
type StockMachine = SaleMachine & { classification: string | null; storage_location: string | null };

/** 검색 글자를 PostgREST or 필터에 넣을 수 있게 (쉼표·괄호 빼기) */
const clean = (q: string) => q.trim().replace(/[,()%*\\]/g, " ").replace(/\s+/g, " ");

/**
 * 「기계 판매」: 어느 화면에서든 재고 기계를 찾아 바로 판매 처리 창을 연다.
 * 재고중인 기계만 (팔린 기계는 기계 상세의 「판매 취소」로).
 */
export function SellMachinePicker({ open, onOpenChange, buyer = null, tradeIn = null }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  /** 이미 정해진 손님과 그 손님에게서 같이 받을 기계 (중고 인수 창에서 왔을 때) */
  buyer?: { id: string; name: string; phone?: string | null } | null; tradeIn?: { machineId: string; model: string; price: string } | null;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [pick, setPick] = useState<StockMachine | null>(null);
  useEffect(() => { if (open) { setQ(""); setDebounced(""); setPick(null); } }, [open]);
  useEffect(() => { const t = setTimeout(() => setDebounced(clean(q)), 250); return () => clearTimeout(t); }, [q]);

  const { data: list = [], isLoading } = useQuery({
    queryKey: ["sell-picker", debounced],
    enabled: open,
    staleTime: 30_000,
    queryFn: async () => {
      let query = db.from("machines")
        .select(COLUMNS)
        .eq("status", "재고중")
        // 본기계에 달린 작업기는 그 본기계를 팔 때 같이 고른다
        .is("mounted_on", null)
        .order("entry_date", { ascending: false, nullsFirst: false }).limit(40);
      if (debounced) query = query.or(`model_name.ilike.%${debounced}%,serial_number.ilike.%${debounced}%,manufacturer.ilike.%${debounced}%`);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      // 타사기계는 손님 기계 기록이라 팔 일이 없다 (machine_type이 빈 기계는 남긴다)
      return ((data ?? []) as StockMachine[]).filter((m) => !isOtherMachine(m.machine_type));
    },
  });

  // 작업현황판에서 출고 준비 중인 기계는 누구에게 나갈지 같이 보여 준다 (판매는 출고할 때)
  const { data: reservations = [] } = useBoardReservations(open);
  const resOf = (id: string) => reservations.find((r) => r.machineId === id);
  // 이 손님께 나가기로 한 기계는 맨 위에
  const reservedIds = buyer ? reservations.filter((r) => r.buyerId === buyer.id).map((r) => r.machineId) : [];
  const { data: reserved = [] } = useQuery({
    queryKey: ["sell-picker", "reserved", reservedIds.join(",")],
    enabled: open && reservedIds.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("machines").select(COLUMNS).eq("status", "재고중").is("mounted_on", null).in("id", reservedIds);
      if (error) throw new Error(error.message);
      return (data ?? []) as StockMachine[];
    },
  });
  const rows = debounced || !reserved.length ? list : [...reserved, ...list.filter((m) => !reservedIds.includes(m.id))];

  return (
    <>
      <Dialog open={open && !pick} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[90vh] flex flex-col">
          <DialogHeader className="text-left">
            <DialogTitle className="flex items-center gap-2"><HandCoins className="h-5 w-5" />{buyer ? `${buyer.name}님에게 팔 기계` : "기계 판매"}</DialogTitle>
            <DialogDescription>{tradeIn ? `팔 기계를 고르면 판매 처리 창이 열려요. ${tradeIn.model}은(는) 보상 중고로 넣어 둘게요.` : <>판 기계를 고르면 판매 처리 창이 열려요. 구매자·판매가·보상 중고를 한 번에 넣고, 거래 원장에도 바로 적혀요.</>}</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="재고 기계 모델명·제조번호" className="pl-9 pr-9 h-11" />
            {q && <button type="button" aria-label="검색어 지우기" onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><X className="h-4 w-4" /></button>}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 space-y-1.5">
            {isLoading ? [1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)
              : rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{debounced ? `재고중인 「${debounced}」 기계가 없어요. 기계관리에서 먼저 입고(등록)해 주세요.` : "재고중인 기계가 없어요."}</p>
              ) : rows.map((m) => (
                <button key={m.id} type="button" onClick={() => setPick(m)}
                  className="w-full text-left rounded-xl border px-3 py-2.5 hover:bg-muted/50 flex items-center gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 min-w-0"><span className="font-semibold truncate">{m.model_name || "모델 없음"}</span><StorageLocationBadge value={m.storage_location} className="shrink-0" /></span>
                    <span className="block text-xs text-muted-foreground truncate">
                      {[m.manufacturer, m.classification, m.serial_number && !m.serial_number.startsWith("미확인-") ? m.serial_number : null, m.entry_date && `${m.entry_date} 입고`].filter(Boolean).join(" · ")}
                    </span>
                    {resOf(m.id) && (
                      <span className="block text-xs font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                        작업현황판 출고 준비 중{resOf(m.id)!.buyerId ? ` · ${resOf(m.id)!.buyerName ?? "(이름 없음)"} 님께 출고 예정` : ""}
                      </span>
                    )}
                  </span>
                  <span className={cn("shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full",
                    m.machine_type === "중고기계" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}>
                    {m.machine_type === "중고기계" ? "중고" : m.machine_type === "새기계" ? "새 기계" : m.machine_type ?? "-"}
                  </span>
                </button>
              ))}
          </div>
        </DialogContent>
      </Dialog>

      {pick && (
        <MachineSaleDialog open={!!pick} machine={pick} initialBuyer={buyer} initialTradeIn={tradeIn}
          onOpenChange={(v) => { if (!v) setPick(null); }}
          onSold={() => { setPick(null); onOpenChange(false); }} />
      )}
    </>
  );
}
