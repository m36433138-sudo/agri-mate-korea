import { useMemo } from "react";
import { Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cart, useCart } from "@/lib/partOrderCart";
import PartsStockList from "./PartsStockList";

/** 담은 부품들의 두 창고 위치·재고 (설계 변경 번호 포함). 고르지 않아도 바로 나온다 */
export default function PartOrderCartContents() {
  const items = useCart();
  const parts = useMemo(() => [...items].reverse().map((x) => ({ code: x.partCode, name: x.partName, need: x.qty })), [items]);
  if (!items.length) return <p className="py-3 text-sm text-muted-foreground">담은 부품이 없어요.</p>;
  return (
    <PartsStockList parts={parts} showCost={false} printTitle="고른 부품" actions={(p) => (
      <div className="flex shrink-0 items-center">
        <Button size="icon" variant="ghost" className="h-9 w-8" aria-label={`${p.code} 하나 빼기`} disabled={(p.need ?? 1) <= 1} onClick={() => cart.setQty(p.code, (p.need ?? 1) - 1)}><Minus className="h-4 w-4" /></Button>
        <span className="min-w-6 text-center text-sm font-semibold tabular-nums" aria-label={`${p.code} 수량`}>{p.need}</span>
        <Button size="icon" variant="ghost" className="h-9 w-8" aria-label={`${p.code} 하나 더`} onClick={() => cart.setQty(p.code, (p.need ?? 1) + 1)}><Plus className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="ml-1 h-9 w-8 text-muted-foreground" aria-label={`${p.code} 목록에서 빼기`} onClick={() => cart.remove(p.code)}><X className="h-4 w-4" /></Button>
      </div>
    )} />
  );
}
