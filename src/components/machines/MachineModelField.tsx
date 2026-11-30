import { useState } from "react";
import { LayoutGrid, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProductGrid } from "@/components/quotes/ProductGrid";
import { useDiagramModelOptions, useMachineProducts } from "@/components/machines/modelData";
import type { QuoteProduct } from "@/lib/quoteTypes";
import { groupOf } from "@/lib/productCatalog";
import { classificationForProduct, matchProducts, optionFor, productByName } from "@/lib/machineModels";
import { cn } from "@/lib/utils";

export type PickedModel = { model: string; classification: string; manufacturer: string | null };

const toPicked = (p: QuoteProduct): PickedModel => ({
  model: p.name.trim().toUpperCase(),
  classification: classificationForProduct(groupOf(p), p.category),
  manufacturer: p.brand ?? null,
});

/**
 * 기계 등록·수정의 모델명 칸: 직접 적거나 제품 카탈로그 카드에서 고른다.
 * 고르면 모델명·기종·제조사가 같이 채워진다. 단종 모델도 고를 수 있다.
 */
export function MachineModelField({ value, onChange, onPick, placeholder = "예: YT5113A" }: {
  value: string;
  onChange: (v: string) => void;
  onPick: (m: PickedModel) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const products = useMachineProducts();
  const diagrams = useDiagramModelOptions(true);
  const exact = productByName(value, products);
  const hints = typed && !exact ? matchProducts(value, products) : [];
  const figures = (name: string) => optionFor(name, diagrams)?.figures ?? 0;
  const exactFig = exact ? figures(exact.name) : value ? optionFor(value, diagrams)?.figures ?? 0 : 0;

  const pick = (p: QuoteProduct) => {
    onPick(toPicked(p));
    setTyped(false);
    setOpen(false);
  };

  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex gap-2">
        <Input value={value} onChange={(e) => { setTyped(true); onChange(e.target.value); }} placeholder={placeholder} className="flex-1 min-w-0" />
        <Button type="button" variant="outline" className="shrink-0 gap-1.5" onClick={() => setOpen(true)}>
          <LayoutGrid className="h-4 w-4" />카탈로그
        </Button>
      </div>
      {hints.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="카탈로그에 있는 비슷한 모델">
          {hints.map((p) => (
            <button key={p.id} type="button" onClick={() => pick(p)}
              className={cn("h-8 px-2.5 rounded-full border text-xs font-medium flex items-center gap-1 hover:border-primary/60", p.discontinued && "text-muted-foreground")}>
              {p.name.toUpperCase()}
              {p.discontinued && <span className="rounded-full bg-amber-500/15 px-1 text-[10px] text-amber-800 dark:text-amber-300">단종</span>}
            </button>
          ))}
        </div>
      )}
      {exact ? (
        <p className="text-xs text-muted-foreground">
          카탈로그: {[groupOf(exact), exact.spec].filter(Boolean).join(" · ")}
          {exact.discontinued && <span className="ml-1 rounded-full bg-amber-500/15 px-1.5 text-amber-800 dark:text-amber-300">단종</span>}
          {exactFig > 0 && <span className="ml-1">· 부품 도면 {exactFig}장</span>}
        </p>
      ) : value.trim() && exactFig > 0 ? (
        <p className="text-xs text-muted-foreground">부품 도면 {exactFig}장 있는 계열이에요</p>
      ) : null}
      <MachineModelPicker open={open} onOpenChange={setOpen} products={products} figures={figures} onPick={pick} />
    </div>
  );
}

function MachineModelPicker({ open, onOpenChange, products, figures, onPick }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  products: QuoteProduct[];
  figures: (name: string) => number;
  onPick: (p: QuoteProduct) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-4xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>모델 고르기</DialogTitle>
          <DialogDescription>카드를 누르면 모델명·기종·제조사가 채워져요. 없는 모델은 닫고 직접 적어 주세요.</DialogDescription>
        </DialogHeader>
        {open && (
          <ProductGrid products={products} compact showInactive initialShowDiscontinued hidePrice onOpen={onPick}
            badge={(p) => {
              const n = figures(p.name);
              return n > 0 ? <p className="flex items-center gap-1 text-[11px] text-primary"><BookOpen className="h-3 w-3" />부품 도면 {n}장</p> : null;
            }} />
        )}
      </DialogContent>
    </Dialog>
  );
}
