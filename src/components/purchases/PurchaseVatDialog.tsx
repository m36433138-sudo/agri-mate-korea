import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Loader2 } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { VAT_MODES, isCredit, revatPurchase, revatUnit, vatModeOf, type PurchaseRow, type VatMode } from "@/lib/purchases";
import { cn } from "@/lib/utils";
import { db, invalidatePurchases, won } from "./purchaseData";

/**
 * 저장한 매입의 부가세 구분 고치기 (set_purchase_vat_mode).
 * 적은 단가는 그대로 두고 공급가·부가세·합계와 같이 만든 지출·입고 대기·부품 매입가를 다시 계산한다.
 */
export default function PurchaseVatDialog({ purchase, open, onOpenChange }: {
  purchase: PurchaseRow; open: boolean; onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const from = vatModeOf(purchase.vat_mode);
  const [to, setTo] = useState<VatMode>(from === "포함" ? "별도" : "포함");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setTo(from === "포함" ? "별도" : "포함"); }, [open, from]);

  const before = { supply: purchase.supply_amount ?? revatPurchase(purchase, from).supply, vat: purchase.vat_amount ?? revatPurchase(purchase, from).vat, total: Number(purchase.total_amount) };
  const after = revatPurchase(purchase, to);
  const items = (purchase.purchase_items ?? []).slice(0, 4);
  const diff = after.total - before.total;

  const save = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("set_purchase_vat_mode", { p_id: purchase.id, p_mode: to });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const r = data as { total: number; expenses: number } | null;
    toast.success(`「${VAT_MODES.find((m) => m.value === to)!.label}」로 고쳤어요 · 합계 ${won(r?.total ?? after.total)}`,
      { description: r?.expenses ? `같이 만든 지출 ${r.expenses}줄도 고쳤어요` : undefined });
    invalidatePurchases(qc);
    qc.invalidateQueries({ queryKey: ["inventory"] });
    onOpenChange(false);
  };

  const row = (label: string, a: number, b: number) => (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-16 shrink-0 text-muted-foreground">{label}</span>
      <span className="tabular-nums">{won(a)}</span>
      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      <span className={cn("tabular-nums font-semibold", a !== b && "text-primary")}>{won(b)}</span>
    </div>
  );

  return (
    <AlertDialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>부가세 고치기</AlertDialogTitle>
          <AlertDialogDescription>지금은 「{VAT_MODES.find((m) => m.value === from)!.label}」로 적혀 있어요. 적은 단가는 그대로 두고 합계만 다시 계산해요.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="새 부가세 구분">
            {VAT_MODES.map((m) => (
              <button key={m.value} type="button" role="radio" aria-checked={to === m.value} disabled={m.value === from} onClick={() => setTo(m.value)}
                className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-40",
                  to === m.value ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted")}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-muted/60 px-3 py-2 space-y-1">
            {row("공급가", before.supply, after.supply)}
            {row("부가세", before.vat, after.vat)}
            {row("합계", before.total, after.total)}
          </div>
          {items.length > 0 && (
            <ul className="text-xs text-muted-foreground space-y-0.5">
              {items.map((i) => (
                <li key={i.id} className="flex gap-1.5 min-w-0">
                  <span className="truncate min-w-0 flex-1">{i.name}</span>
                  <span className="tabular-nums shrink-0">단가 {won(Number(i.unit_price))} → {won(revatUnit(Number(i.unit_price), from, to))}</span>
                </li>
              ))}
              {(purchase.purchase_items?.length ?? 0) > items.length && <li>외 {(purchase.purchase_items?.length ?? 0) - items.length}줄</li>}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            같이 만든 지출·부품 입고 대기·입고한 부품의 매입가·기계 매입가도 같이 고쳐요.
            {isCredit(purchase.payment_method) && diff !== 0 && ` 이 업체 미지급이 ${diff > 0 ? "" : "−"}${won(Math.abs(diff))} ${diff > 0 ? "늘어요" : "줄어요"}.`}
          </p>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>그만두기</AlertDialogCancel>
          <Button disabled={busy || to === from} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}이대로 고치기</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
