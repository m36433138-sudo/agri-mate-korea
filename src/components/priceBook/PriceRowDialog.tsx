import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { emptyPriceForm, formOf, priceFormPayload, priceFormProblems, type PriceForm, type PriceRow, type ProductRef } from "@/lib/priceBook";
import { useDeletePriceRow, useSavePriceRow } from "./priceBookData";

const NONE = "__none__";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-sm">{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** 공급가·원가표 한 줄 추가·고치기·지우기. 지운 줄은 휴지통에 가지 않는다 (가격이 다른 곳에 남지 않게) */
export function PriceRowDialog({
  open, onOpenChange, row, products, defaultBrand,
}: { open: boolean; onOpenChange: (o: boolean) => void; row: PriceRow | null; products: ProductRef[]; defaultBrand?: string }) {
  const [form, setForm] = useState<PriceForm>(emptyPriceForm(defaultBrand));
  const [askDelete, setAskDelete] = useState(false);
  const save = useSavePriceRow();
  const del = useDeletePriceRow();

  useEffect(() => {
    if (open) setForm(row ? formOf(row) : emptyPriceForm(defaultBrand || "얀마"));
  }, [open, row, defaultBrand]);

  const set = <K extends keyof PriceForm>(k: K, v: PriceForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const problems = priceFormProblems(form);
  const brandProducts = useMemo(
    () => products.filter((p) => !form.brand.trim() || (p.brand ?? "얀마") === form.brand.trim()),
    [products, form.brand],
  );

  const submit = () => {
    if (problems.length) return;
    save.mutate({ id: row?.id ?? null, payload: priceFormPayload(form) }, {
      onSuccess: () => { toast.success(row ? "고쳤어요" : "넣었어요"); onOpenChange(false); },
      onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
    });
  };

  const remove = () => {
    if (!row) return;
    del.mutate(row.id, {
      onSuccess: () => { toast.success("지웠어요"); setAskDelete(false); onOpenChange(false); },
      onError: (e: Error) => toast.error("지우지 못했어요", { description: e.message }),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`}
        onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">{row ? "가격 고치기" : "가격 넣기"}</DialogTitle>
        <DialogDescription className="sr-only">제조사·모델별 참고가·공급가·원가</DialogDescription>
        <FormDialogTopBar title={row ? "가격 고치기" : "가격 넣기"} onClose={() => onOpenChange(false)} onSave={submit}
          saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems.map((p) => `${p}을(를) 확인해 주세요`)} />
        <div className={`flex-1 overflow-y-auto space-y-4 py-2 ${formDialogBodyClass}`}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="제조사"><Input value={form.brand} onChange={(e) => set("brand", e.target.value)} placeholder="얀마" /></Field>
            <Field label="모델"><Input value={form.model} onChange={(e) => set("model", e.target.value)} placeholder="모델명" /></Field>
            <Field label="구분 (선택)"><Input value={form.variant} onChange={(e) => set("variant", e.target.value)} placeholder="광폭, 6조 축조 …" /></Field>
            <Field label="연식·버전 (선택)"><Input value={form.edition} onChange={(e) => set("edition", e.target.value)} placeholder="현행기, 신형, 2026년식" /></Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="참고가"><Input inputMode="numeric" value={form.list_price} onChange={(e) => set("list_price", e.target.value)} placeholder="원" /></Field>
            <Field label="공급가"><Input inputMode="numeric" value={form.supply_price} onChange={(e) => set("supply_price", e.target.value)} placeholder="원" /></Field>
            <Field label="원가"><Input inputMode="numeric" value={form.cost_price} onChange={(e) => set("cost_price", e.target.value)} placeholder="원" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="원가 기준 (선택)"><Input value={form.cost_basis} onChange={(e) => set("cost_basis", e.target.value)} placeholder="대리점평가 2% 기준" /></Field>
            <Field label="공급처 재고 대수 (안내문, 선택)"><Input inputMode="numeric" value={form.stock_qty} onChange={(e) => set("stock_qty", e.target.value)} placeholder="대" /></Field>
            <Field label="부가세">
              <Select value={form.vat || NONE} onValueChange={(v) => set("vat", v === NONE ? "" : (v as PriceForm["vat"]))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>모름</SelectItem>
                  <SelectItem value="excluded">부가세 별도</SelectItem>
                  <SelectItem value="included">부가세 포함</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="적용일 (선택)"><Input type="date" value={form.effective_on} onChange={(e) => set("effective_on", e.target.value)} /></Field>
          </div>
          <Field label="비고 (선택)"><Input value={form.price_note} onChange={(e) => set("price_note", e.target.value)} placeholder="미정/추후공지 등" /></Field>
          <Field label="출처 (선택)" hint="누가 언제 보낸 가격표인지 (사람 이름·전화번호는 적지 마세요)">
            <Input value={form.source} onChange={(e) => set("source", e.target.value)} placeholder="얀마 가격표 2026-12" />
          </Field>
          <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
            <Field label="제품 목록 모델 (선택)" hint="견적서 제품 목록의 어느 모델 가격인지 이어 둬요. 직원에게 가격이 보이지는 않아요.">
              <Select value={form.product_id || NONE} onValueChange={(v) => set("product_id", v === NONE ? "" : v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>잇지 않음</SelectItem>
                  {brandProducts.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}{p.brand && p.brand !== "얀마" ? ` · ${p.brand}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="순서"><Input className="w-20" inputMode="numeric" value={form.sort_order} onChange={(e) => set("sort_order", e.target.value)} /></Field>
          </div>
          {row ? (
            <div className="pt-2 border-t">
              <Button type="button" variant="ghost" className="text-rose-600 hover:text-rose-700" onClick={() => setAskDelete(true)}>
                <Trash2 className="h-4 w-4 mr-1.5" /> 이 줄 지우기
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
      <AlertDialog open={askDelete} onOpenChange={setAskDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 가격 줄을 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>가격이 다른 곳에 남지 않도록 휴지통에도 가지 않아요. 지우면 되살릴 수 없어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>그만두기</AlertDialogCancel>
            <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={(e) => { e.preventDefault(); remove(); }}>지우기</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
