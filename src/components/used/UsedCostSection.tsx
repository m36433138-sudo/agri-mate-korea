import { useState } from "react";
import { Calculator, ChevronDown, Pencil, Plus, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import RepairInputModal from "@/components/RepairInputModal";
import RepairEditDialog from "@/components/RepairEditDialog";
import { SaleProfitDialog, type ProfitTarget } from "@/components/machines/SaleProfitFields";
import { useStockCostSheet, type StockRepairDetail } from "@/components/machines/costData";
import { useUserRole } from "@/hooks/useUserRole";
import { NO_REPAIRS, costFormFrom, pct, repairCost, stockRowOf, stockView } from "@/lib/saleProfit";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";
import { won } from "./usedData";

type Machine = {
  id: string; model_name: string | null; manufacturer: string | null; serial_number: string | null; classification: string | null;
  entry_date: string | null; purchase_price: number | null;
};

const tone = (v: number) => (v < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300");

/**
 * 중고 매물 창의 「정비 · 원가」: 이 재고 기계에 든 돈과 판매 가격 기준 예상 손익.
 * 부품·공임은 수리 등록 창(부품관리 재고에서 찾기·단가·창고 재고 빠짐)으로 넣고, 재고 기계라 손님 청구 없이 재고 수리로 저장돼
 * 원가에 저절로 들어간다. 매입가·운송비·기타는 재고 원가표(set_machine_sale_costs)로 넣는다. 판매 처리하면 이 원가가 그 판매로 넘어간다.
 */
export default function UsedCostSection({ machine, asking, canEdit }: { machine: Machine; asking: number | null; canEdit: boolean }) {
  const { isAdmin, hasPermission } = useUserRole();
  const canAddRepair = isAdmin || hasPermission("manage_repairs");
  const canEditRepair = isAdmin || hasPermission("edit_repairs");
  const { data, isLoading, error } = useStockCostSheet(machine.id, true);
  const [repairOpen, setRepairOpen] = useState(false);
  const [editRepair, setEditRepair] = useState<StockRepairDetail | null>(null);
  const [costEdit, setCostEdit] = useState<ProfitTarget | null>(null);
  const [openRepair, setOpenRepair] = useState<string | null>(null);

  const repairs = data?.repairs ?? [];
  const repair = data?.repair ?? NO_REPAIRS;
  const v = stockView(stockRowOf({ ...machine, machine_type: "중고기계" }, data?.sheet, repair, asking));
  const extraParts = v.parts - repair.parts, extraLabor = v.labor - repair.labor;
  const name = `${machine.manufacturer ?? ""} ${machine.model_name ?? ""}`.trim() || "기계";

  const openCost = () => setCostEdit({
    machineId: machine.id, stock: true, label: name, price: asking,
    initial: costFormFrom(data?.sheet ?? null, machine.purchase_price), repair, repairs,
    hint: machine.purchase_price ? { amount: machine.purchase_price, label: "기계 매입가" } : null,
  });

  const line = (label: React.ReactNode, value: React.ReactNode, cls?: string) => (
    <div className={cn("flex items-baseline justify-between gap-3", cls)}><span className="text-muted-foreground">{label}</span><span className="tabular-nums text-right">{value}</span></div>
  );

  return (
    <section className="space-y-3 rounded-2xl border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold flex flex-wrap items-center gap-x-1.5 basis-full sm:basis-auto sm:flex-1 min-w-0"><Calculator className="h-4 w-4" /><span className="whitespace-nowrap">정비 · 원가</span> <span className="font-normal text-xs text-muted-foreground">우리끼리만 봐요 (마켓에 안 나감)</span></h3>
        {canAddRepair && <Button type="button" size="sm" className="gap-1" onClick={() => setRepairOpen(true)}><Plus className="h-4 w-4" />부품·공임 넣기</Button>}
        {canEdit && <Button type="button" size="sm" variant="outline" className="gap-1" onClick={openCost}><Pencil className="h-3.5 w-3.5" />매입가·운송비</Button>}
      </div>
      <p className="text-[11px] text-muted-foreground">「부품·공임 넣기」는 부품관리 재고에서 부품을 찾아 단가가 채워지고, 고른 창고 재고에서 빠져요. 손님 청구 없이 이 기계 원가로 들어가고, 판매 처리하면 그 판매의 손익으로 넘어가요.</p>

      {error ? <p className="text-sm text-rose-700 dark:text-rose-300">원가를 불러오지 못했어요: {(error as Error).message}</p> : (
        <>
          <div className="space-y-1.5">
            {isLoading ? <p className="text-sm text-muted-foreground">불러오는 중…</p>
              : repairs.length === 0 ? <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-3 text-center">아직 넣은 정비 부품·공임이 없어요.</p>
              : repairs.map((r) => {
                const c = repairCost(r);
                const open = openRepair === r.id;
                return (
                  <div key={r.id} className="rounded-xl border">
                    <div className="flex items-center gap-2 px-3 py-2 text-sm">
                      <button type="button" className="flex-1 min-w-0 flex items-center gap-2 text-left" onClick={() => setOpenRepair(open ? null : r.id)} aria-expanded={open}>
                        <Wrench className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span className="tabular-nums text-muted-foreground shrink-0">{r.repair_date.slice(2)}</span>
                        <span className="truncate">{r.repair_content || "정비"}</span>
                        <span className="ml-auto tabular-nums font-semibold shrink-0">{won(c.parts + c.labor)}</span>
                        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                      </button>
                      {canEditRepair && <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="이 정비 고치기" onClick={() => setEditRepair(r)}><Pencil className="h-3.5 w-3.5" /></Button>}
                    </div>
                    {open && (
                      <ul className="border-t px-3 py-2 text-xs space-y-1">
                        {(r.repair_parts ?? []).map((p, i) => (
                          <li key={i} className="flex gap-2 min-w-0">
                            <span className="truncate">{p.parts?.part_name || "부품"} <span className="text-muted-foreground font-mono">{p.parts?.part_number}</span></span>
                            <span className="ml-auto tabular-nums shrink-0 text-muted-foreground">{p.quantity} × {won(p.unit_price)}</span>
                            <span className="tabular-nums shrink-0 w-24 text-right">{won(Number(p.quantity) * Number(p.unit_price))}</span>
                          </li>
                        ))}
                        {c.labor > 0 && <li className="flex gap-2"><span>공임</span><span className="ml-auto tabular-nums w-24 text-right">{won(c.labor)}</span></li>}
                        {r.technician && <li className="text-muted-foreground">담당 {r.technician}</li>}
                      </ul>
                    )}
                  </div>
                );
              })}
          </div>

          <div className="rounded-xl bg-muted/50 px-3 py-2 text-sm space-y-1">
            {line(v.purchase != null && v.estimated ? "매입가 (기계 등록)" : "매입가", v.purchase == null ? <span className="text-amber-700 dark:text-amber-300">모름 · 「매입가·운송비」로 넣어 주세요</span> : won(v.purchase))}
            {line(<>정비 부품{repair.count ? ` (${repair.count}건)` : ""}{extraParts ? ` + 그 밖 ${won(extraParts)}` : ""}</>, won(v.parts))}
            {line(<>공임{extraLabor ? ` (그 밖 ${won(extraLabor)} 포함)` : ""}</>, won(v.labor))}
            {(v.transport > 0 || v.other > 0) && line("운송비 · 기타", won(v.transport + v.other))}
            {line(<span className="font-semibold text-foreground">원가 합계</span>, <span className="font-bold">{won(v.cost)}{v.purchase == null ? " + 매입가" : ""}</span>, "border-t pt-1")}
            {line("판매 가격", asking ? won(asking) : "안 정함")}
            {line(<span className="font-semibold text-foreground">예상 손익</span>,
              v.purchase == null ? <span className="text-muted-foreground">매입가를 넣으면 나와요</span>
                : v.expected == null ? <span className="text-muted-foreground">{won(v.cost)}보다 비싸게 팔아야 남아요</span>
                  : <span className={cn("font-bold", tone(v.expected))}>{signedWon(v.expected)} <span className="font-normal text-xs text-muted-foreground">({pct(asking ? v.expected / asking : null)})</span></span>)}
          </div>
          {data?.sheet?.memo && <p className="text-xs text-muted-foreground">원가 메모: {data.sheet.memo}</p>}
        </>
      )}

      {repairOpen && <RepairInputModal open={repairOpen} onOpenChange={setRepairOpen} machineId={machine.id} machineName={`${machine.model_name ?? ""} (${machine.serial_number ?? ""})`} />}
      {editRepair && <RepairEditDialog open onOpenChange={(o) => !o && setEditRepair(null)} repair={editRepair} />}
      {costEdit && <SaleProfitDialog target={costEdit} onOpenChange={(o) => !o && setCostEdit(null)} />}
    </section>
  );
}
