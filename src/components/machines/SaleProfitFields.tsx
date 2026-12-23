import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { costLines, costTotal, costsPayload, NO_REPAIRS, pct, profitOf, repairCost, type CostForm, type RepairSums, type StockRepair } from "@/lib/saleProfit";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const tone = (v: number) => (v < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300");

/**
 * 판매가 − (매입가 + 부품대금 + 공임 + 운송비 + 기타) = 손익.
 * 부품대금·공임은 재고일 때 적은 수리이력이 자동으로 들어오고, 수리이력 밖에 든 돈만 칸에 더 적는다.
 * price가 없으면(재고) 원가 합계와 「이보다 비싸게 팔아야 남아요」만 보여 준다.
 */
export function SaleProfitFields({ value, onChange, price, priceLabel = "판매가", purchaseHint, repair = NO_REPAIRS, repairs }: {
  value: CostForm; onChange: (v: CostForm) => void;
  /** 판매가 (재고면 판매 희망가, 모르면 null) */
  price: number | null;
  priceLabel?: string;
  /** 매입가 칸이 비었을 때 넣어 볼 값 (중고 인수가·기계 매입가) */
  purchaseHint?: { amount: number; label: string } | null;
  /** 재고 수리에서 자동으로 들어오는 부품·공임 */
  repair?: RepairSums;
  repairs?: StockRepair[];
}) {
  const set = (k: keyof CostForm, v: string) => onChange({ ...value, [k]: v });
  const cost = costTotal(value, repair);
  const l = costLines(value, repair);
  const known = l.purchase != null;
  const hasPrice = price != null && price > 0;
  const { profit, rate } = profitOf(price ?? 0, cost);
  const [showRepairs, setShowRepairs] = useState(false);
  const field = (k: "purchase" | "parts" | "labor" | "transport" | "other", label: string, placeholder: string) => (
    <div className="space-y-1 min-w-0">
      <Label className="text-xs">{label}</Label>
      <Input inputMode="numeric" aria-label={label} className="text-right tabular-nums h-9" value={money(value[k])} onChange={(e) => set(k, digits(e.target.value))} placeholder={placeholder} />
    </div>
  );
  const line = (label: string, amount: number | null, sub?: string) => (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-muted-foreground shrink-0">− {label}</span>
      <span className={cn("tabular-nums ml-auto", amount == null && "text-amber-700 dark:text-amber-300")}>{amount == null ? "모름" : won(amount)}</span>
      {sub && <span className="text-[11px] text-muted-foreground basis-full text-right">{sub}</span>}
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 [&>*:first-child]:col-span-2 sm:[&>*:first-child]:col-span-1">
        {field("purchase", "매입가", "예: 40,000,000")}
        {field("transport", "운송비", "0")}
        {field("other", "기타 비용", "수수료·세차")}
      </div>
      {!known && purchaseHint && (
        <button type="button" onClick={() => set("purchase", String(purchaseHint.amount))} className="h-8 px-3 rounded-full border text-xs text-primary border-primary/40 hover:bg-primary/10">
          매입가 {won(purchaseHint.amount)} 넣기 ({purchaseHint.label})
        </button>
      )}

      <div className="rounded-xl border px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          <Wrench className="h-4 w-4 text-primary shrink-0" />
          <span className="font-semibold whitespace-nowrap">수리이력에서 자동</span>
          {repair.count > 0 ? (
            <span className="ml-auto tabular-nums text-xs sm:text-sm">부품 {won(repair.parts)} · 공임 {won(repair.labor)} <span className="text-muted-foreground">({repair.count}건)</span></span>
          ) : <span className="ml-auto text-xs text-muted-foreground">아직 없어요</span>}
        </div>
        {repair.count === 0 && <p className="text-[11px] text-muted-foreground">재고일 때 기계 상세 「수리 이력 추가」로 적은 수리이력의 부품·공임이 여기 저절로 들어와요.</p>}
        {repairs && repairs.length > 0 && (
          <>
            <button type="button" className="text-xs text-primary" onClick={() => setShowRepairs((v) => !v)}>{showRepairs ? "수리 목록 접기" : "수리 목록 보기"}</button>
            {showRepairs && (
              <ul className="text-xs space-y-1">
                {repairs.map((r) => {
                  const c = repairCost(r);
                  return (
                    <li key={r.id} className="flex gap-2 min-w-0">
                      <span className="tabular-nums text-muted-foreground shrink-0">{r.repair_date.slice(2)}</span>
                      <span className="truncate">{r.repair_content || "수리"}</span>
                      <span className="ml-auto tabular-nums shrink-0">{won(c.parts + c.labor)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          {field("parts", "그 밖의 부품대금", "0")}
          {field("labor", "그 밖의 공임 (외주·도색)", "0")}
        </div>
      </div>

      <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm space-y-1">
        <div className="flex items-baseline gap-2"><span className="text-muted-foreground">{priceLabel}</span><span className="tabular-nums ml-auto font-semibold">{hasPrice ? won(price!) : "아직 몰라요"}</span></div>
        {line("매입가", l.purchase)}
        {line("부품대금", l.parts, l.partsRepair && l.partsExtra ? `수리이력 ${won(l.partsRepair)} + 그 밖 ${won(l.partsExtra)}` : undefined)}
        {line("공임", l.labor, l.laborRepair && l.laborExtra ? `수리이력 ${won(l.laborRepair)} + 그 밖 ${won(l.laborExtra)}` : undefined)}
        {line("운송비", l.transport)}
        {line("기타", l.other)}
        <div className="border-t pt-1 flex flex-wrap items-baseline gap-x-2">
          {hasPrice ? (
            <>
              <span className="text-muted-foreground">= {priceLabel === "판매가" ? "손익" : "예상 손익"}</span>
              <b className={cn("ml-auto tabular-nums", tone(profit))}>{signedWon(profit)}</b>
              <span className="text-xs text-muted-foreground">({pct(rate)})</span>
            </>
          ) : (
            <>
              <span className="text-muted-foreground">= 원가 합계</span>
              <b className="ml-auto tabular-nums">{won(cost)}</b>
              {known && <span className="basis-full text-xs text-muted-foreground text-right">이 금액보다 비싸게 팔아야 남아요</span>}
            </>
          )}
        </div>
        {!known && <p className="text-xs text-amber-700 dark:text-amber-300">매입가를 넣어야 손익이 맞아요.</p>}
      </div>
      <Input aria-label="손익 메모" value={value.memo} onChange={(e) => set("memo", e.target.value)} placeholder="메모 (예: 타이어 2개 교체, 세차·도색, 탁송)" maxLength={300} className="h-9" />
    </div>
  );
}

/** brief: 접어 둔 채라 계산식 설명은 뺀다 */
export function SaleProfitHeading({ brief }: { brief?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <Calculator className="h-5 w-5 text-primary shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="font-semibold text-sm">판매 손익 <span className="font-normal text-xs text-muted-foreground">안 적어도 판매는 돼요</span></p>
        {!brief && <p className="text-[11px] text-muted-foreground">판매가 − (매입가 + 부품대금 + 공임 + 운송비 + 기타) = 손익. 재고일 때 적은 수리이력은 저절로 들어가요. 중고기계 「손익·매출」에서 기간별로 모아 보고 엑셀로 받아요.</p>}
      </div>
    </div>
  );
}

export type ProfitTarget = {
  /** 판매 건 (없으면 machineId로 재고 원가 또는 앱 이전 판매) */
  historyId?: string | null;
  machineId?: string;
  /** 재고 원가 (아직 안 판 기계) */
  stock?: boolean;
  label: string;
  saleDate?: string | null;
  /** 판매가 (재고면 판매 희망가, 모르면 null) */
  price: number | null;
  initial: CostForm;
  hint?: { amount: number; label: string } | null;
  repair?: RepairSums;
  repairs?: StockRepair[];
};

/** 판매 한 건 · 재고 원가의 손익 넣기·고치기 (기계 상세·손익 표) */
export function SaleProfitDialog({ target, onOpenChange }: { target: ProfitTarget | null; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<CostForm>(target?.initial ?? { purchase: "", parts: "", labor: "", transport: "", other: "", memo: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (target) setForm(target.initial); }, [target]);

  const save = async () => {
    if (!target) return;
    setSaving(true);
    const p = costsPayload(form) ?? { purchase_cost: null, parts_cost: 0, labor_cost: 0, transport_cost: 0, other_cost: 0, memo: null };
    const key = target.historyId ? { history_id: target.historyId } : { machine_id: target.machineId };
    const { error } = await supabase.rpc("set_machine_sale_costs" as never, { p: { ...key, ...p } } as never);
    setSaving(false);
    if (error) { toast.error(target.stock ? "재고 원가를 저장하지 못했어요" : "판매 손익을 저장하지 못했어요", { description: error.message }); return; }
    for (const k of ["sale-costs", "sale-profits", "stock-costs", "machine", "machines", "machine-sales-history", "used-listings"]) qc.invalidateQueries({ queryKey: [k] });
    const cost = costTotal(form, target.repair);
    const { profit } = profitOf(target.price ?? 0, cost);
    toast.success(target.stock ? "재고 원가를 저장했어요" : "판매 손익을 저장했어요", {
      description: !digits(form.purchase) ? "매입가를 넣으면 손익이 맞아요"
        : target.price ? `${target.stock ? "예상 손익" : "손익"} ${signedWon(profit)}` : `원가 합계 ${won(cost)}`,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={!!target} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[92vh] overflow-y-auto" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>{target?.stock ? "재고 원가" : "판매 손익"}</DialogTitle>
          <DialogDescription>
            {target?.label}
            {target?.stock ? " · 아직 안 판 기계 — 판매 처리하면 이 원가가 그 판매로 넘어가요"
              : ` · ${target?.saleDate ?? ""} 판매${target?.price ? ` · ${won(target.price)}` : ""}${!target?.historyId ? " · 앱 이전 판매" : ""}`}
          </DialogDescription>
        </DialogHeader>
        {target && (
          <SaleProfitFields value={form} onChange={setForm} price={target.price} priceLabel={target.stock ? "판매 희망가" : "판매가"}
            purchaseHint={target.hint} repair={target.repair} repairs={target.repairs} />
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>취소</Button>
          <Button onClick={save} disabled={saving}>{saving ? "저장 중…" : "저장"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
