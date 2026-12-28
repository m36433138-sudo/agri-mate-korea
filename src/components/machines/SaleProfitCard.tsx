import { useState } from "react";
import { isOtherMachine } from "@/lib/otherMachine";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Calculator, Pencil, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  activeSales, costFormFrom, groupStockRepairs, pct, purchaseHintFor, sumRepairs, type HistoryEvent, type RepairSums, type StockRepair,
} from "@/lib/saleProfit";
import { signedWon } from "@/lib/ledgerSlip";
import { SaleProfitDialog, type ProfitTarget } from "@/components/machines/SaleProfitFields";
import { SaleDateDialog, type SaleDateTarget } from "@/components/machines/SaleDateDialog";
import { cn } from "@/lib/utils";

type CostRow = { id: string; history_id: string | null; purchase_cost: number | null; parts_cost: number; labor_cost: number; transport_cost: number; other_cost: number; memo: string | null };
type Hist = HistoryEvent & { to_customer?: { name: string } | null; notes?: string | null };
type Machine = {
  id: string; model_name: string | null; purchase_price: number | null; machine_type: string | null;
  status?: string | null; sale_date?: string | null; sale_price?: number | null; customers?: { name: string } | null;
};
type RepairLike = StockRepair & { stock_repair?: boolean | null };

const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(Number(n)).toLocaleString("ko-KR")}원`);
const num = (v: unknown) => Number(v) || 0;
const toneOf = (v: number | null) => (v == null ? "text-amber-700 dark:text-amber-300" : v < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300");

/**
 * 기계 상세 「손익」: 재고면 지금까지 든 원가(매입가 + 수리이력 부품·공임 + 운송비 + 기타)와 희망가 대비 예상 손익,
 * 판매마다 판매가 − 원가 = 손익. 재고일 때 적은 수리이력(재고 수리)은 저절로 들어간다. 앱 이전 판매도 손익을 넣을 수 있다.
 */
export function SaleProfitCard({ machine, history, repairs, canEdit, canFixDate }: {
  machine: Machine; history: Hist[]; repairs?: RepairLike[] | null; canEdit: boolean; canFixDate: boolean;
}) {
  const sales = activeSales(history);
  const isOther = isOtherMachine(machine.machine_type);
  const inStock = machine.status === "재고중";
  const imported = !inStock && sales.length === 0 && !!machine.sale_date && !history.some((h) => h.event_type === "sale");
  const show = !isOther && (inStock || sales.length > 0 || imported);
  const { data: costs = [] } = useQuery({
    queryKey: ["sale-costs", machine.id],
    enabled: show,
    queryFn: async () => {
      const { data, error } = await supabase.from("machine_sale_costs" as never)
        .select("id, history_id, purchase_cost, parts_cost, labor_cost, transport_cost, other_cost, memo").eq("machine_id", machine.id);
      if (error) throw error;
      return (data ?? []) as unknown as CostRow[];
    },
  });
  const { data: asking = null } = useQuery({
    queryKey: ["used-listings", "asking", machine.id],
    enabled: show && inStock && machine.machine_type === "중고기계",
    queryFn: async () => {
      const { data } = await supabase.from("used_listings").select("asking_price").eq("machine_id", machine.id).maybeSingle();
      return num((data as { asking_price?: number | null } | null)?.asking_price) || null;
    },
  });
  const [edit, setEdit] = useState<ProfitTarget | null>(null);
  const [dateFix, setDateFix] = useState<SaleDateTarget | null>(null);
  if (!show) return null;

  const stockRepairs = (repairs ?? []).filter((r) => r.stock_repair);
  const bySale = groupStockRepairs(history, stockRepairs);
  const name = machine.model_name ?? "기계";

  const block = (o: {
    key: string; title: string; sub?: string; price: number | null; priceLabel: string; c: CostRow | null; hint: number | null; repairs: StockRepair[];
    target: Omit<ProfitTarget, "initial" | "hint" | "repair" | "repairs" | "price">; dateFix?: SaleDateTarget;
  }) => {
    const rep: RepairSums = sumRepairs(o.repairs);
    const purchase = o.c?.purchase_cost != null ? num(o.c.purchase_cost) : o.hint;
    const estimated = o.c?.purchase_cost == null && o.hint != null;
    const parts = rep.parts + num(o.c?.parts_cost), labor = rep.labor + num(o.c?.labor_cost);
    const transport = num(o.c?.transport_cost), other = num(o.c?.other_cost);
    const cost = (purchase ?? 0) + parts + labor + transport + other;
    const profit = purchase == null || !o.price ? null : o.price - cost;
    const stock = !!o.target.stock;
    return (
      <div key={o.key} className="rounded-2xl border p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold tabular-nums">{o.title}</span>
          {o.sub && <span className="text-muted-foreground">{o.sub}</span>}
          <span className="ml-auto flex gap-1.5">
            {o.dateFix && canFixDate && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setDateFix(o.dateFix!)}><CalendarClock className="h-3.5 w-3.5" />판매일 고치기</Button>}
            {canEdit && (
              <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setEdit({
                ...o.target, price: o.price, initial: costFormFrom(o.c, o.hint), repair: rep, repairs: o.repairs,
                hint: o.hint ? { amount: o.hint, label: "중고 인수가·기계 매입가" } : null,
              })}><Pencil className="h-3.5 w-3.5" />{o.c ? "고치기" : stock ? "원가 넣기" : "넣기"}</Button>
            )}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <Cell label={estimated ? "매입가 (추정)" : "매입가"} value={purchase == null ? "모름" : won(purchase)} muted={estimated} />
          <Cell label={`부품대금${rep.count ? ` · 수리 ${rep.count}건` : ""}`} value={won(parts)} />
          <Cell label="공임" value={won(labor)} />
          <Cell label="운송비 · 기타" value={won(transport + other)} />
          <Cell label="원가 합계" value={purchase == null ? `${won(cost)} + 매입가` : won(cost)} />
          <Cell label={o.priceLabel} value={o.price ? won(o.price) : stock ? "안 정함" : "모름"} />
          <Cell className="col-span-2" label={stock ? "예상 손익 (희망가 기준)" : "손익"}
            value={purchase == null ? "매입가를 넣어 주세요" : !o.price ? (stock ? `${won(cost)}보다 비싸게 팔아야 남아요` : "판매가를 몰라요") : `${signedWon(profit!)} (${pct(o.price > 0 ? profit! / o.price : null)})`}
            tone={purchase == null || !o.price ? (purchase == null ? toneOf(null) : "") : toneOf(profit)} />
        </div>
        {o.repairs.length > 0 && (
          <p className="text-xs text-muted-foreground flex items-start gap-1"><Wrench className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>수리이력 {o.repairs.map((r) => `${r.repair_date.slice(5)} ${r.repair_content?.slice(0, 14) || "수리"}`).join(" · ")}</span></p>
        )}
        {o.c?.memo && <p className="text-xs text-muted-foreground">메모: {o.c.memo}</p>}
      </div>
    );
  };

  const open = costs.find((x) => x.history_id == null) ?? null;
  return (
    <Card className="mb-4 print:hidden">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="flex items-center gap-2 whitespace-nowrap"><Calculator className="h-4 w-4 text-muted-foreground" /> 원가 · 손익</span> <span className="text-xs font-normal text-muted-foreground">손익 = 판매가 − (매입가 + 부품 + 공임 + 운송 + 기타)</span></CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {inStock && block({
          key: "stock", title: "재고 원가", sub: "아직 안 판 기계", price: asking, priceLabel: "판매 희망가", c: open,
          hint: num(machine.purchase_price) || null, repairs: bySale.get(null) ?? [],
          target: { machineId: machine.id, stock: true, label: name },
        })}
        {inStock && (
          <p className="text-[11px] text-muted-foreground">
            재고일 때 「수리 이력 추가」로 적은 수리이력은 손님 청구 없이 여기 부품·공임으로 들어가요. 판매 처리하면 이 원가가 그 판매로 넘어가요.
          </p>
        )}
        {sales.map((s) => {
          const label = `${name}${s.to_customer?.name ? ` → ${s.to_customer.name}` : ""}`;
          const price = num(s.price) || null;
          return block({
            key: s.id, title: `${s.event_date} 판매`, sub: s.to_customer?.name ?? undefined, price, priceLabel: "판매가",
            c: costs.find((x) => x.history_id === s.id) ?? null, hint: purchaseHintFor(history, s.id, machine.purchase_price),
            repairs: bySale.get(s.id) ?? [], target: { historyId: s.id, label, saleDate: s.event_date },
            dateFix: { historyId: s.id, date: s.event_date, label, price: price ?? 0 },
          });
        })}
        {imported && block({
          key: "imported", title: `${machine.sale_date} 판매`, sub: `${machine.customers?.name ?? ""} · 앱 이전 판매`.replace(/^ · /, ""),
          price: num(machine.sale_price) || null, priceLabel: "판매가", c: null, hint: num(machine.purchase_price) || null,
          repairs: stockRepairs.filter((r) => r.repair_date <= machine.sale_date!),
          target: { machineId: machine.id, label: `${name}${machine.customers?.name ? ` → ${machine.customers.name}` : ""}`, saleDate: machine.sale_date },
        })}
      </CardContent>
      <SaleProfitDialog target={edit} onOpenChange={(v) => !v && setEdit(null)} />
      <SaleDateDialog target={dateFix} onOpenChange={(v) => !v && setDateFix(null)} />
    </Card>
  );
}

function Cell({ label, value, tone, muted, className }: { label: string; value: string; tone?: string; muted?: boolean; className?: string }) {
  return (
    <div className={cn("rounded-xl bg-muted/60 px-3 py-2 min-w-0", className)}>
      <p className="text-[11px] text-muted-foreground truncate">{label}</p>
      <p className={cn("font-semibold tabular-nums truncate", tone, muted && "text-muted-foreground")}>{value}</p>
    </div>
  );
}
