import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Calculator, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { activeSales, costFormFrom, pct, purchaseHintFor, type HistoryEvent } from "@/lib/saleProfit";
import { signedWon } from "@/lib/ledgerSlip";
import { SaleProfitDialog, type ProfitTarget } from "@/components/machines/SaleProfitFields";
import { SaleDateDialog, type SaleDateTarget } from "@/components/machines/SaleDateDialog";
import { cn } from "@/lib/utils";

type CostRow = { id: string; history_id: string; purchase_cost: number | null; parts_cost: number; labor_cost: number; other_cost: number; memo: string | null };
type Hist = HistoryEvent & { to_customer?: { name: string } | null; notes?: string | null };

const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(Number(n)).toLocaleString("ko-KR")}원`);

/**
 * 기계 상세 「판매 손익」: 판매마다 판매가 − (매입가 + 부품대금 + 공임 + 기타) = 남는 돈.
 * 매입가를 안 넣었으면 추정(중고 인수가·기계 매입가)으로 보여 주고, 판매일을 고칠 수 있다.
 */
export function SaleProfitCard({ machine, history, canEdit, canFixDate }: {
  machine: { id: string; model_name: string | null; purchase_price: number | null; machine_type: string | null };
  history: Hist[]; canEdit: boolean; canFixDate: boolean;
}) {
  const sales = activeSales(history);
  const { data: costs = [] } = useQuery({
    queryKey: ["sale-costs", machine.id],
    enabled: sales.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("machine_sale_costs" as never).select("id, history_id, purchase_cost, parts_cost, labor_cost, other_cost, memo").eq("machine_id", machine.id);
      if (error) throw error;
      return (data ?? []) as unknown as CostRow[];
    },
  });
  const [edit, setEdit] = useState<ProfitTarget | null>(null);
  const [dateFix, setDateFix] = useState<SaleDateTarget | null>(null);
  if (!sales.length || machine.machine_type === "타사기계") return null;

  return (
    <Card className="mb-4 print:hidden">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold flex items-center gap-2"><Calculator className="h-4 w-4 text-muted-foreground" /> 판매 손익 <span className="text-xs font-normal text-muted-foreground">세금 관리용</span></CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {sales.map((s) => {
          const c = costs.find((x) => x.history_id === s.id) ?? null;
          const hint = purchaseHintFor(history, s.id, machine.purchase_price);
          const purchase = c?.purchase_cost != null ? Number(c.purchase_cost) : hint;
          const estimated = c?.purchase_cost == null && hint != null;
          const extra = Number(c?.parts_cost ?? 0) + Number(c?.labor_cost ?? 0) + Number(c?.other_cost ?? 0);
          const price = Number(s.price ?? 0);
          const profit = purchase == null ? null : price - purchase - extra;
          const label = `${machine.model_name ?? "기계"}${s.to_customer?.name ? ` → ${s.to_customer.name}` : ""}`;
          return (
            <div key={s.id} className="rounded-2xl border p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-semibold tabular-nums">{s.event_date} 판매</span>
                <span className="text-muted-foreground">{won(price)}{s.to_customer?.name ? ` · ${s.to_customer.name}` : ""}</span>
                <span className="ml-auto flex gap-1.5">
                  {canFixDate && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setDateFix({ historyId: s.id, date: s.event_date, label, price })}><CalendarClock className="h-3.5 w-3.5" />판매일 고치기</Button>}
                  {canEdit && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setEdit({ historyId: s.id, label, saleDate: s.event_date, price, initial: costFormFrom(c, hint), hint: hint ? { amount: hint, label: "중고 인수가·기계 매입가" } : null })}><Pencil className="h-3.5 w-3.5" />{c ? "고치기" : "넣기"}</Button>}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
                <Cell label={estimated ? "매입가 (추정)" : "매입가"} value={won(purchase)} muted={estimated} />
                <Cell label="부품대금" value={won(c?.parts_cost ?? 0)} />
                <Cell label="공임" value={won(c?.labor_cost ?? 0)} />
                <Cell label="기타 비용" value={won(c?.other_cost ?? 0)} />
                <Cell className="col-span-2 sm:col-span-1" label="남는 돈" value={profit == null ? "매입가 필요" : `${signedWon(profit)} (${pct(price > 0 ? profit / price : null)})`}
                  tone={profit == null ? "text-amber-700 dark:text-amber-300" : profit < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300"} />
              </div>
              {c?.memo && <p className="text-xs text-muted-foreground">메모: {c.memo}</p>}
              {!c && <p className="text-xs text-muted-foreground">아직 손익을 안 넣었어요.{estimated ? " 매입가는 중고 인수가·기계 매입가로 추정했어요." : ""}</p>}
            </div>
          );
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
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("font-semibold tabular-nums truncate", tone, muted && "text-muted-foreground")}>{value}</p>
    </div>
  );
}
