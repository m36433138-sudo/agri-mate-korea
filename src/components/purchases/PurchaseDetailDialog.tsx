import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, ChevronRight, ExternalLink, FileText, Loader2, PackageCheck, Percent, Receipt, Trash2, Tractor, Undo2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useCards, cardLabel } from "@/components/expenses/Cards";
import { supabase } from "@/integrations/supabase/client";
import { isUnknownSerial } from "@/lib/machineValidation";
import { KIND_LABEL, PAY_METHODS, SOURCE_LABEL, dueChoices, isCredit, payBadge, payChangeProblem, purchaseTitle, returnableLines, vatModeLabel, type Allocation, type PurchaseRow } from "@/lib/purchases";
import { cn } from "@/lib/utils";
import PurchaseReturnDialog from "./PurchaseReturnDialog";
import PurchaseVatDialog from "./PurchaseVatDialog";
import { PHOTO_BUCKET, db, invalidatePurchases, kstToday, openReceiptFile, uploadPurchasePhotos, usePhotoUrls, won } from "./purchaseData";

export const BADGE_TONE: Record<string, string> = {
  paid: "bg-muted text-muted-foreground",
  credit: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  partial: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  late: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  return: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};
const RECEIPT_STATUS: Record<string, string> = { pending: "입고 대기", partial: "일부 입고", done: "입고 완료", cancelled: "취소" };

/** 저장된 매입의 사진: 보기·더하기·빼기 (part-photos/purchases/…) */
export function PurchasePhotos({ purchase, canEdit }: { purchase: PurchaseRow; canEdit: boolean }) {
  const qc = useQueryClient();
  const [paths, setPaths] = useState(purchase.photo_paths ?? []);
  useEffect(() => setPaths(purchase.photo_paths ?? []), [purchase.photo_paths]);
  const { data: urls } = usePhotoUrls(paths);
  const [zoom, setZoom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const save = async (next: string[]) => {
    const { error } = await db.from("purchases").update({ photo_paths: next, updated_at: new Date().toISOString() }).eq("id", purchase.id);
    if (error) throw new Error(error.message);
    setPaths(next);
    qc.invalidateQueries({ queryKey: ["purchases"] });
  };
  const add = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const added = await uploadPurchasePhotos(files, purchase.id);
      try { await save([...paths, ...added]); } catch (e) { await supabase.storage.from(PHOTO_BUCKET).remove(added); throw e; }
      toast.success(`사진 ${added.length}장을 붙였어요`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const drop = async (p: string) => {
    if (!(await confirmAction("이 사진을 뺄까요?", "discard"))) return;
    try { await save(paths.filter((x) => x !== p)); await supabase.storage.from(PHOTO_BUCKET).remove([p]); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-bold flex-1">사진 <span className="font-normal text-muted-foreground">{paths.length}장</span></h3>
        {canEdit && (
          <>
            <Button size="sm" variant="outline" className="gap-1" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}사진 더하기
            </Button>
            <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          </>
        )}
      </div>
      {paths.length ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {paths.map((p) => (
            <div key={p} className="relative aspect-square rounded-xl overflow-hidden border bg-muted">
              <button type="button" className="h-full w-full" onClick={() => urls?.get(p) && setZoom(urls.get(p)!)} aria-label="사진 크게 보기">
                {urls?.get(p) ? <img src={urls.get(p)} alt="매입 사진" className="h-full w-full object-cover" loading="lazy" /> : null}
              </button>
              {canEdit && <button type="button" aria-label="사진 빼기" onClick={() => void drop(p)} className="absolute top-1 right-1 rounded-full bg-background/80 p-0.5"><X className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
        </div>
      ) : <p className="text-xs text-muted-foreground">사진이 없어요{canEdit ? ". 명세서나 들어온 물건을 찍어 두면 다른 직원도 바로 확인해요." : "."}</p>}
      <Dialog open={!!zoom} onOpenChange={(v) => !v && setZoom(null)}>
        <DialogContent className="max-w-3xl p-2">
          <DialogTitle className="sr-only">매입 사진</DialogTitle>
          {zoom && <img src={zoom} alt="매입 사진" className="w-full max-h-[82vh] object-contain rounded-2xl" />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/**
 * 매입 한 건: 품목(부품 입고 상태, 기계로 가기), 결제·예정일·세금계산서·메모 고치기, 사진, 같이 생긴 지출, 반품, 지우기.
 * 반품 전표면 원래 매입으로 가는 길을, 원래 매입이면 붙은 반품을 보여 준다.
 */
export default function PurchaseDetailDialog({ purchase, purchases = [], alloc, canEdit, onOpenChange, onOpenPurchase }: {
  purchase: PurchaseRow | null; purchases?: PurchaseRow[]; alloc: Map<string, Allocation>; canEdit: boolean; onOpenChange: (v: boolean) => void;
  /** 원래 매입·반품 전표로 옮겨 가기 */ onOpenPurchase?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: cards = [] } = useCards();
  const [edit, setEdit] = useState<{ payment_method: string; card_id: string | null; due_date: string; tax_invoice: boolean; memo: string; doc_number: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState(false);
  const [revat, setRevat] = useState(false);
  useEffect(() => {
    if (!purchase) return;
    setEdit({ payment_method: purchase.payment_method, card_id: purchase.card_id ?? null, due_date: purchase.due_date ?? "", tax_invoice: purchase.tax_invoice, memo: purchase.memo ?? "", doc_number: purchase.doc_number ?? "" });
  }, [purchase]);

  const { data: expenses = [] } = useQuery({
    queryKey: ["purchase-expenses", purchase?.expense_group],
    enabled: !!purchase?.expense_group,
    queryFn: async () => {
      const { data } = await db.from("expenses").select("id, expense_date, category, description, amount").eq("receipt_group", purchase!.expense_group);
      return (data ?? []) as { id: string; expense_date: string; category: string; description: string; amount: number }[];
    },
  });

  if (!purchase || !edit) return null;
  const today = kstToday();
  const badge = payBadge(purchase, alloc, today);
  const changed = edit.payment_method !== purchase.payment_method || (edit.card_id ?? null) !== (purchase.card_id ?? null) || edit.due_date !== (purchase.due_date ?? "")
    || edit.tax_invoice !== purchase.tax_invoice || edit.memo !== (purchase.memo ?? "") || edit.doc_number !== (purchase.doc_number ?? "");
  const payProblem = payChangeProblem(purchase, edit.payment_method, alloc);
  const go = (to: string) => { onOpenChange(false); navigate(to); };

  const saveEdit = async () => {
    if (edit.payment_method === "카드" && !edit.card_id) { toast.error("어느 카드로 냈는지 골라 주세요"); return; }
    if (payProblem) { toast.error("결제 방법을 바꿀 수 없어요", { description: payProblem }); return; }
    setBusy(true);
    const { error } = await db.from("purchases").update({
      payment_method: edit.payment_method, card_id: edit.payment_method === "카드" ? edit.card_id : null,
      due_date: isCredit(edit.payment_method) ? edit.due_date || null : null, tax_invoice: edit.tax_invoice,
      memo: edit.memo.trim() || null, doc_number: edit.doc_number.trim() || null, updated_at: new Date().toISOString(),
    }).eq("id", purchase.id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("고쳤어요");
    invalidatePurchases(qc);
  };

  const isReturn = !!purchase.is_return;
  const remove = async () => {
    const ask = isReturn
      ? `「${purchase.vendor_name} ${won(purchase.total_amount)}」 반품을 지울까요?\n반품으로 뺀 부품 재고는 다시 늘고, 지출·미지급도 원래대로 돌아가요.`
      : `「${purchase.vendor_name} ${won(purchase.total_amount)}」 매입을 지울까요?\n같이 만든 지출·입고 대기·재고 기계도 지워져요. (이미 입고했거나 판 것이 있으면 못 지워요)`;
    if (!(await confirmAction(ask, "delete"))) return;
    setBusy(true);
    const { data, error } = await db.rpc("delete_purchase", { p_id: purchase.id });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const paths = (data as string[] | null) ?? [];
    if (paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(paths);
    toast.success(isReturn ? "반품을 지웠어요" : "매입을 지웠어요");
    if (isReturn) qc.invalidateQueries({ queryKey: ["inventory"] });
    invalidatePurchases(qc);
    onOpenChange(false);
  };

  const items = purchase.purchase_items ?? [];
  const receipt = isReturn ? undefined : purchase.part_receipts?.status;
  const orig = isReturn && purchase.return_of ? purchases.find((p) => p.id === purchase.return_of) ?? null : null;
  const returns = isReturn ? [] : purchases.filter((p) => p.is_return && p.return_of === purchase.id);
  const canReturn = canEdit && !isReturn && returnableLines(purchase, purchases).length > 0;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-2xl max-h-[92vh] flex flex-col gap-3 ${formDialogContentClass}`} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="-mx-6 -mt-6 px-6 pt-4 pb-3 border-b bg-background sm:rounded-t-lg max-sm:-mx-4 max-sm:mt-0 max-sm:px-3 max-sm:pt-[max(0.5rem,var(--sat))] max-sm:pb-2 flex items-center gap-2">
          <Button type="button" variant="outline" size="lg" className="h-11 px-3 gap-1 shrink-0" onClick={() => onOpenChange(false)}><X className="h-5 w-5" /> 닫기</Button>
          <DialogTitle className="flex-1 min-w-0 truncate text-center text-base sm:text-lg">{purchase.vendor_name} {isReturn ? "반품" : "매입"}</DialogTitle>
          <span className="w-[88px] shrink-0" />
        </div>
        <div className="flex-1 overflow-y-auto space-y-5 -mx-6 px-6 max-sm:-mx-4 max-sm:px-4 pb-3">
          <DialogDescription asChild>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("text-2xl font-extrabold tabular-nums", isReturn ? "text-violet-700 dark:text-violet-300" : "text-foreground")}>{isReturn ? "−" : ""}{won(purchase.total_amount)}</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", BADGE_TONE[badge.tone])}>{badge.label}{badge.remaining > 0 && badge.tone !== "credit" ? ` ${won(badge.remaining)}` : ""}</span>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">{KIND_LABEL[purchase.kind]}</span>
              {purchase.tax_invoice ? <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-xs font-semibold">계산서 받음</span>
                : !isReturn && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">계산서 아직</span>}
            </div>
          </DialogDescription>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
            {[
              [isReturn ? "반품일" : "매입일", purchase.purchase_date],
              ["지점", purchase.branch ?? "-"],
              ["공급가 · 부가세", purchase.supply_amount != null ? `${won(purchase.supply_amount)} · ${won(purchase.vat_amount)}` : "-"],
              ["부가세 구분", vatModeLabel(purchase.vat_mode)],
              ["등록", SOURCE_LABEL[purchase.source] ?? purchase.source],
              isReturn ? ["정산", isCredit(purchase.payment_method) ? "미지급에서 뺌" : `${purchase.payment_method}로 돌려받음`]
                : ["결제 예정일", purchase.due_date ?? (isCredit(purchase.payment_method) ? "안 정함" : "-")],
              ["업체 명세서 잔액", purchase.statement_balance != null ? won(purchase.statement_balance) : "-"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-muted/60 px-3 py-2 min-w-0"><p className="text-[11px] text-muted-foreground">{k}</p><p className="font-semibold truncate">{v}</p></div>
            ))}
          </div>

          {isReturn && (
            <button type="button" disabled={!orig || !onOpenPurchase} onClick={() => orig && onOpenPurchase?.(orig.id)}
              className="w-full flex items-center gap-2 rounded-2xl border border-violet-500/30 bg-violet-500/10 px-3 py-2.5 text-left text-sm disabled:opacity-70">
              <Undo2 className="h-4 w-4 text-violet-700 dark:text-violet-300 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="font-semibold">원래 매입</span>
                <span className="block text-xs text-muted-foreground truncate">{orig ? `${orig.purchase_date} · ${purchaseTitle(orig.purchase_items ?? [], orig.kind)} · ${won(orig.total_amount)}` : "원래 매입이 지워졌어요"}</span>
              </span>
              {orig && onOpenPurchase && <ChevronRight className="h-4 w-4 shrink-0" />}
            </button>
          )}

          <section className="space-y-2">
            <h3 className="text-sm font-bold">{isReturn ? "반품한 것" : "품목"} {items.length}줄 <span className="font-normal text-muted-foreground">· {purchaseTitle(items, purchase.kind)}</span></h3>
            <ul className="divide-y rounded-2xl border">
              {items.map((i) => (
                <li key={i.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="rounded bg-muted px-1.5 text-[11px] font-semibold shrink-0">{i.item_kind}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{i.name || i.part_code}</span>
                    {i.part_code && i.part_code !== i.name && <span className="ml-1.5 font-mono text-xs text-muted-foreground">{i.part_code}</span>}
                    {i.machines && (
                      <span className="block text-xs text-muted-foreground">
                        제조번호 {i.machines.serial_number && !isUnknownSerial(i.machines.serial_number) ? i.machines.serial_number : "없음"} · {i.machines.status}
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums text-xs text-muted-foreground shrink-0">{i.quantity} × {won(i.unit_price)}</span>
                  <span className="tabular-nums font-semibold shrink-0">{won(i.amount)}</span>
                  {i.machine_id && <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label="기계 보기" onClick={() => go(`/machines/${i.machine_id}`)}><ChevronRight className="h-4 w-4" /></Button>}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {receipt && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => go("/parts?tab=receiving")}>
                  <PackageCheck className="h-4 w-4" />부품 {RECEIPT_STATUS[receipt] ?? receipt}{receipt === "pending" ? " · 입고하러 가기" : ""}
                </Button>
              )}
              {items.some((i) => i.machine_id) && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => go("/machines")}><Tractor className="h-4 w-4" />기계관리 재고</Button>
              )}
              {canReturn && (
                <Button size="sm" variant="outline" className="gap-1 border-violet-500/40 text-violet-700 dark:text-violet-300" onClick={() => setReturning(true)}>
                  <Undo2 className="h-4 w-4" />반품
                </Button>
              )}
              {canEdit && !isReturn && returns.length === 0 && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => setRevat(true)}>
                  <Percent className="h-4 w-4" />부가세 고치기
                </Button>
              )}
              {expenses.length > 0 && (
                <Button asChild size="sm" variant="outline" className="gap-1">
                  <Link to="/expenses" onClick={() => onOpenChange(false)}><Receipt className="h-4 w-4" />지출 {expenses.length}줄 · {won(expenses.reduce((s, e) => s + Number(e.amount), 0))}</Link>
                </Button>
              )}
              {purchase.file_path && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => openReceiptFile(purchase.file_path!).catch((e) => toast.error(e.message))}>
                  <FileText className="h-4 w-4" />명세서 원본<ExternalLink className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </section>

          {returns.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-bold">반품 {returns.length}건 <span className="font-normal text-muted-foreground">· −{won(returns.reduce((s, r) => s + Number(r.total_amount), 0))}</span></h3>
              <ul className="rounded-2xl border divide-y">
                {returns.map((r) => (
                  <li key={r.id}>
                    <button type="button" disabled={!onOpenPurchase} onClick={() => onOpenPurchase?.(r.id)} className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50">
                      <span className="tabular-nums text-xs text-muted-foreground w-20 shrink-0">{r.purchase_date}</span>
                      <span className="min-w-0 flex-1 truncate">{purchaseTitle(r.purchase_items ?? [], r.kind)}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold shrink-0", BADGE_TONE.return)}>{isCredit(r.payment_method) ? "미지급에서 뺌" : "돌려받음"}</span>
                      <span className="tabular-nums font-semibold shrink-0 text-violet-700 dark:text-violet-300">−{won(r.total_amount)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <PurchasePhotos purchase={purchase} canEdit={canEdit} />

          {canEdit ? (
            <section className="space-y-3 rounded-2xl border p-3">
              <h3 className="text-sm font-bold">{isReturn ? "계산서 · 메모" : "결제 · 계산서 · 메모"}</h3>
              {!isReturn && <div className="flex flex-wrap gap-1.5">
                {PAY_METHODS.map((m) => (
                  <button key={m} type="button" onClick={() => setEdit({ ...edit, payment_method: m })}
                    className={cn("rounded-full border px-3 py-1 text-sm", edit.payment_method === m ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted")}>{m}</button>
                ))}
              </div>}
              {edit.payment_method === "카드" && (
                <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={edit.card_id ?? ""} onChange={(e) => setEdit({ ...edit, card_id: e.target.value || null })} aria-label="카드">
                  <option value="">어느 카드로 냈나요</option>
                  {cards.map((c) => <option key={c.id} value={c.id}>{cardLabel(c)}</option>)}
                </select>
              )}
              {!isReturn && isCredit(edit.payment_method) && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">결제 예정일</span>
                  <Input type="date" className="w-40" value={edit.due_date} onChange={(e) => setEdit({ ...edit, due_date: e.target.value })} />
                  {dueChoices(today).map((c) => <Button key={c.label} size="sm" variant="outline" className="h-8" onClick={() => setEdit({ ...edit, due_date: c.date })}>{c.label}</Button>)}
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <div><Label className="text-xs">명세서·계산서 번호</Label><Input value={edit.doc_number} onChange={(e) => setEdit({ ...edit, doc_number: e.target.value })} /></div>
                <label className="flex items-center gap-2 text-sm cursor-pointer self-end h-10"><Checkbox checked={edit.tax_invoice} onCheckedChange={(v) => setEdit({ ...edit, tax_invoice: !!v })} />{isReturn ? "수정 세금계산서 받았어요" : "세금계산서 받았어요"}</label>
              </div>
              <Textarea rows={2} value={edit.memo} onChange={(e) => setEdit({ ...edit, memo: e.target.value })} placeholder="메모" />
              <div className="flex gap-2">
                <Button disabled={!changed || busy} onClick={saveEdit}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}고친 것 저장</Button>
                <Button variant="ghost" className="ml-auto gap-1 text-destructive hover:text-destructive" disabled={busy} onClick={remove}><Trash2 className="h-4 w-4" />{isReturn ? "반품 지우기" : "매입 지우기"}</Button>
              </div>
              {payProblem ? (
                <p role="alert" className="text-xs rounded-xl bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300">{payProblem} 정말 바꿔야 하면 그 출금 기록부터 지워 주세요.</p>
              ) : !isReturn && isCredit(purchase.payment_method) !== isCredit(edit.payment_method) && (
                <p className="text-xs text-amber-700 dark:text-amber-300">결제 방법을 바꾸면 거래처 미지급이 {isCredit(edit.payment_method) ? "늘어요" : "줄어요"}.</p>
              )}
            </section>
          ) : purchase.memo ? <p className="text-sm whitespace-pre-wrap rounded-2xl bg-muted/60 px-3 py-2">{purchase.memo}</p> : null}
        </div>
        {canReturn && <PurchaseReturnDialog orig={purchase} purchases={purchases} open={returning} onOpenChange={setReturning} onSaved={(id) => onOpenPurchase?.(id)} />}
        {canEdit && !isReturn && <PurchaseVatDialog purchase={purchase} open={revat} onOpenChange={setRevat} />}
      </DialogContent>
    </Dialog>
  );
}
