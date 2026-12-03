import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { costTotal, costsPayload, pct, profitOf, type CostForm } from "@/lib/saleProfit";
import { signedWon } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** 판매가 − (매입가 + 부품대금 + 공임 + 기타) = 남는 돈 (판매 처리 창·손익 고치기 창이 같이 쓴다) */
export function SaleProfitFields({ value, onChange, price, purchaseHint }: {
  value: CostForm; onChange: (v: CostForm) => void; price: number;
  /** 매입가 칸이 비었을 때 넣어 볼 값 (중고 인수가·기계 매입가) */
  purchaseHint?: { amount: number; label: string } | null;
}) {
  const set = (k: keyof CostForm, v: string) => onChange({ ...value, [k]: v });
  const cost = costTotal(value);
  const known = digits(value.purchase) !== "";
  const { profit, rate } = profitOf(price, cost);
  const field = (k: "purchase" | "parts" | "labor" | "other", label: string, placeholder: string) => (
    <div className="space-y-1 min-w-0">
      <Label className="text-xs">{label}</Label>
      <Input inputMode="numeric" aria-label={label} className="text-right tabular-nums h-9" value={money(value[k])} onChange={(e) => set(k, digits(e.target.value))} placeholder={placeholder} />
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {field("purchase", "매입가", "예: 40,000,000")}
        {field("parts", "부품대금", "0")}
        {field("labor", "공임", "0")}
        {field("other", "기타 비용", "운반·수수료")}
      </div>
      {!known && purchaseHint && (
        <button type="button" onClick={() => set("purchase", String(purchaseHint.amount))} className="h-8 px-3 rounded-full border text-xs text-primary border-primary/40 hover:bg-primary/10">
          매입가 {won(purchaseHint.amount)} 넣기 ({purchaseHint.label})
        </button>
      )}
      <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm space-y-0.5">
        <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
          <span className="text-muted-foreground">판매가 {won(price)} − 비용 {won(cost)} =</span>
          <b className={cn(profit < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-300")}>남는 돈 {signedWon(profit)}</b>
          {price > 0 && <span className="text-xs text-muted-foreground">({pct(rate)})</span>}
        </p>
        {!known && <p className="text-xs text-amber-700 dark:text-amber-300">매입가를 넣어야 남는 돈이 맞아요.</p>}
      </div>
      <Input aria-label="손익 메모" value={value.memo} onChange={(e) => set("memo", e.target.value)} placeholder="메모 (예: 타이어 2개 교체, 세차·도색, 운반비)" maxLength={300} className="h-9" />
    </div>
  );
}

export function SaleProfitHeading() {
  return (
    <div className="flex items-start gap-3">
      <Calculator className="h-5 w-5 text-primary shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="font-semibold text-sm">판매 손익 <span className="font-normal text-xs text-muted-foreground">세금 관리용 · 안 적어도 판매는 돼요</span></p>
        <p className="text-[11px] text-muted-foreground">판매가 − (매입가 + 부품대금 + 공임 + 기타) = 남는 돈. 중고기계 「판매 손익」에서 기간별로 모아 보고 엑셀로 받아요. 매입가를 고치면 기계 매입가도 그 값으로 바뀌어요.</p>
      </div>
    </div>
  );
}

export type ProfitTarget = { historyId: string; label: string; saleDate: string; price: number; initial: CostForm; hint?: { amount: number; label: string } | null };

/** 판매 한 건의 손익 넣기·고치기 (기계 상세·판매 손익 표) */
export function SaleProfitDialog({ target, onOpenChange }: { target: ProfitTarget | null; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<CostForm>(target?.initial ?? { purchase: "", parts: "", labor: "", other: "", memo: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (target) setForm(target.initial); }, [target]);

  const save = async () => {
    if (!target) return;
    setSaving(true);
    const p = costsPayload(form) ?? { purchase_cost: null, parts_cost: 0, labor_cost: 0, other_cost: 0, memo: null };
    const { error } = await supabase.rpc("set_machine_sale_costs" as never, { p: { history_id: target.historyId, ...p } } as never);
    setSaving(false);
    if (error) { toast.error("판매 손익을 저장하지 못했어요", { description: error.message }); return; }
    for (const k of ["sale-costs", "sale-profits", "machine", "machines", "used-listings"]) qc.invalidateQueries({ queryKey: [k] });
    const { profit } = profitOf(target.price, costTotal(form));
    toast.success("판매 손익을 저장했어요", { description: digits(form.purchase) ? `남는 돈 ${signedWon(profit)}` : "매입가를 넣으면 남는 돈이 맞아요" });
    onOpenChange(false);
  };

  return (
    <Dialog open={!!target} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>판매 손익</DialogTitle>
          <DialogDescription>{target?.label} · {target?.saleDate} 판매 · {target ? won(target.price) : ""}</DialogDescription>
        </DialogHeader>
        {target && <SaleProfitFields value={form} onChange={setForm} price={target.price} purchaseHint={target.hint} />}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>취소</Button>
          <Button onClick={save} disabled={saving}>{saving ? "저장 중…" : "저장"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
