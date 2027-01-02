import { confirmAction } from "@/components/ui/confirmAction";
import { showAfterSave } from "@/lib/guideBus";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Building2, Camera, FileText, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Segmented } from "@/components/page/PageParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import PartCodeAutocomplete from "@/components/PartCodeAutocomplete";
import { MachineModelField } from "@/components/machines/MachineModelField";
import { useCards, cardLabel } from "@/components/expenses/Cards";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import ReceiptCheckNote from "@/components/expenses/ReceiptCheckNote";
import { categoryChoices } from "@/lib/expenses";
import { totalGap, type ReceiptCheck } from "@/lib/receiptCheck";
import { classificationChoices, classificationLabel } from "@/lib/machineModels";
import {
  KIND_LABEL, PAY_METHODS, PURCHASE_KINDS, draftItemsPayload, draftProblem, draftTotals, dueChoices, isCredit, lastPartPrice, lineAmount, newDraftItem, samePurchases,
  type DraftItem, type PayMethod, type PriceRow, type PurchaseKind, type VatMode,
} from "@/lib/purchases";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { PHOTO_BUCKET, db, invalidatePurchases, kstToday, uploadPurchasePhotos, useAllPurchases, useVendorsInfo, won } from "./purchaseData";
import VatModeChips from "./VatModeChips";

const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "존디어", "펜트", "도이치바", "기타"];
const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (n: number) => (n ? n.toLocaleString("ko-KR") : "");

export type PurchaseFormInitial = Partial<{
  kind: PurchaseKind; vendorName: string; businessNumber: string; date: string; docNumber: string; branch: "장흥" | "강진";
  payment: PayMethod; cardId: string | null; items: DraftItem[]; statementBalance: number | null; filePath: string | null;
  source: "manual" | "statement"; memo: string; photos: File[]; vatMode: VatMode;
  /** 명세서에 찍힌 합계와 AI가 읽은 뒤 검산한 결과 */ printedTotal: number | null; check: ReceiptCheck | null;
}>;

type CatalogOption = { id: string; brand: string; name: string; model: string | null };

/**
 * 매입 등록 (직접 쓰거나, 명세서 판독 결과를 고쳐서): 종류별로 부품·기계·작업기·기타 줄을 적고 결제 방법과 사진을 붙인다.
 * 저장(create_purchase)하면 부품은 입고 대기, 기계·작업기는 기계관리 재고, 지출 1줄, 외상이면 미지급이 한 번에 생긴다.
 */
export default function PurchaseFormDialog({ open, onOpenChange, initial, onSaved }: {
  open: boolean; onOpenChange: (v: boolean) => void; initial?: PurchaseFormInitial | null; /** told: 결과 창이 이미 떴다 (상세를 또 열지 않는다) */ onSaved?: (id: string, told: boolean) => void;
}) {
  const qc = useQueryClient();
  const { data: vendors = [] } = useVendorsInfo(open);
  // 「지난번 매입가」: 매입관리에서 이미 읽어 둔 매입을 같이 쓴다
  const { data: pastPurchases = [] } = useAllPurchases(open);
  const { data: cards = [] } = useCards();
  const [kind, setKind] = useState<PurchaseKind>("parts");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [bizNo, setBizNo] = useState("");
  const [date, setDate] = useState(kstToday());
  const [docNumber, setDocNumber] = useState("");
  const [branch, setBranch] = useState<"장흥" | "강진">("장흥");
  const [items, setItems] = useState<DraftItem[]>([newDraftItem("parts")]);
  const [vatMode, setVatMode] = useState<VatMode>("포함");
  const [payment, setPayment] = useState<PayMethod>("외상");
  const [cardId, setCardId] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [taxInvoice, setTaxInvoice] = useState(false);
  const [memo, setMemo] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [vendorOpen, setVendorOpen] = useState(false);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const k = initial?.kind ?? "parts";
    setKind(k);
    setVendorId(null); setVendorName(initial?.vendorName ?? ""); setBizNo(initial?.businessNumber ?? "");
    setDate(initial?.date ?? kstToday()); setDocNumber(initial?.docNumber ?? ""); setBranch(initial?.branch ?? "장흥");
    setItems(initial?.items?.length ? initial.items : [newDraftItem(k)]);
    setVatMode(initial?.vatMode ?? "포함"); setPayment(initial?.payment ?? "외상"); setCardId(initial?.cardId ?? null);
    setDueDate(""); setTaxInvoice(false); setMemo(initial?.memo ?? ""); setPhotos(initial?.photos ?? []);
  }, [open, initial]);

  // 이름이 정확히 같은 거래처가 있으면 고른 것으로
  useEffect(() => {
    if (vendorId || !vendorName.trim()) return;
    const hit = vendors.find((v) => v.name.trim().toLowerCase() === vendorName.trim().toLowerCase());
    if (hit) setVendorId(hit.id);
  }, [vendors, vendorName, vendorId]);

  const { data: catalog = [] } = useQuery({
    queryKey: ["purchase-attachment-catalog"],
    enabled: open && kind === "attachment",
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("attachment_catalog").select("id, brand, name, model").eq("is_active", true).order("brand").order("name");
      if (error) throw new Error(error.message);
      return (data ?? []) as CatalogOption[];
    },
  });

  const totals = draftTotals(items, vatMode);
  const gap = totalGap(totals.total, initial?.printedTotal);
  const twins = samePurchases(pastPurchases, { vendorId, vendorName, date, total: totals.total });
  const snapshot = JSON.stringify([kind, vendorName, date, docNumber, items, vatMode, payment, memo, photos.length]);
  const guard = useUnsavedGuard({ open, snapshot, onClose: () => onOpenChange(false) });

  const changeKind = (k: PurchaseKind) => {
    setKind(k);
    setItems((prev) => {
      const filled = prev.filter((i) => i.name.trim() || i.part_code.trim() || i.unit_price);
      return filled.length ? prev.map((i) => (i.item_kind === "기타" && k !== "other" ? i : { ...newDraftItem(k), ...i, item_kind: newDraftItem(k).item_kind })) : [newDraftItem(k)];
    });
  };
  const update = (key: string, patch: Partial<DraftItem>) => setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const remove = (key: string) => setItems((prev) => (prev.length > 1 ? prev.filter((i) => i.key !== key) : [newDraftItem(kind)]));
  const add = (patch: Partial<DraftItem> = {}) => setItems((prev) => {
    // 비어 있는 첫 줄은 채워 쓴다
    const blank = prev.findIndex((i) => !i.name.trim() && !i.part_code.trim() && !i.unit_price);
    if (blank >= 0 && Object.keys(patch).length) return prev.map((i, n) => (n === blank ? { ...i, ...patch } : i));
    return [...prev, newDraftItem(kind, patch)];
  });

  const addFromStock = async (p: { part_code: string; part_name: string }) => {
    let price = 0;
    try {
      const { data } = await db.from("inventory").select("purchase_price").eq("part_code", p.part_code).not("purchase_price", "is", null).limit(1);
      price = Number(data?.[0]?.purchase_price) || 0;
    } catch { /* 매입가 없이 담는다 */ }
    if (!price) price = lastPartPrice(pastPurchases, p.part_code)?.unit_price ?? 0;
    add({ item_kind: "부품", part_code: p.part_code, name: p.part_name, unit_price: price });
  };

  const save = async () => {
    const problem = draftProblem({ kind, vendorName, date, items, payment, cardId });
    if (problem) { toast.error(problem); return; }
    const doubts = [
      gap ? `합계가 명세서에 찍힌 ${won(initial!.printedTotal!)}과 ${won(Math.abs(gap))} 달라요.` : "",
      twins.length ? `같은 거래처·같은 날·같은 금액 매입이 이미 ${twins.length}건 있어요 (${twins.map((t) => t.branch).join("·")}).` : "",
    ].filter(Boolean);
    if (doubts.length && !(await confirmAction(`${doubts.join("\n")}\n\n이대로 저장할까요?`))) return;
    setSaving(true);
    let uploaded: string[] = [];
    try {
      uploaded = photos.length ? await uploadPurchasePhotos(photos, crypto.randomUUID()) : [];
      const lines = draftItemsPayload(items, vendorName, vatMode);
      const { data, error } = await db.rpc("create_purchase", {
        p: {
          kind, source: initial?.source ?? "manual", vendor_id: vendorId, vendor_name: vendorName.trim(), business_number: bizNo.trim() || null,
          purchase_date: date, doc_number: docNumber.trim() || null, branch,
          supply_amount: totals.supply, vat_amount: totals.vat, total_amount: totals.total, vat_mode: vatMode,
          payment_method: payment, card_id: payment === "카드" ? cardId : null, due_date: isCredit(payment) ? dueDate || null : null,
          tax_invoice: taxInvoice, statement_balance: initial?.statementBalance ?? null, file_path: initial?.filePath ?? null,
          photo_paths: uploaded, memo: memo.trim() || null,
          used_by: payment === "카드" ? cards.find((c) => c.id === cardId)?.holder ?? null : null,
          items: lines,
        },
      });
      if (error) throw new Error(error.message);
      const parts = lines.filter((l) => l.item_kind === "부품").length;
      const units = lines.filter((l) => l.item_kind === "기계" || l.item_kind === "작업기").reduce((s, l) => s + Number(l.quantity), 0);
      const told = showAfterSave({ kind: "purchase", id: data as string });
      if (!told) toast.success(`${vendorName.trim()} 매입 ${won(totals.total)} 등록`, {
        description: [parts && `${branch} 부품 입고 대기 ${parts}줄`, units && `기계관리 재고 ${units}대`, "지출 1줄", isCredit(payment) && `미지급 +${won(totals.total)}`].filter(Boolean).join(" · "),
      });
      invalidatePurchases(qc);
      guard.markClean();
      onSaved?.(data as string, told);
      onOpenChange(false);
    } catch (e) {
      if (uploaded.length) await supabase.storage.from(PHOTO_BUCKET).remove(uploaded);
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const vendorHits = useMemo(() => {
    const t = vendorName.trim().toLowerCase();
    return vendors.filter((v) => !t || v.name.toLowerCase().includes(t)).slice(0, 8);
  }, [vendors, vendorName]);
  const isNewVendor = !!vendorName.trim() && !vendorId;

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : guard.requestClose())}>
      <DialogContent hideClose className={`sm:max-w-3xl max-h-[92vh] flex flex-col ${formDialogContentClass}`}
        onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={initial?.source === "statement" ? "명세서로 매입 등록" : "매입 등록"} onClose={guard.requestClose} onSave={save} saving={saving} saveLabel="등록" />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">
            저장하면 부품은 <b>입고 대기</b>, 기계·작업기는 <b>기계관리 재고</b>로 들어가고, 지출 관리에 1줄, 외상이면 거래처 <b>미지급</b>에 더해져요.
          </DialogDescription>

          {initial?.filePath && (
            <p className="rounded-xl bg-primary/10 text-primary text-sm px-3 py-2 flex items-center gap-2"><FileText className="h-4 w-4 shrink-0" />명세서 원본이 같이 저장돼요. AI가 읽은 내용이 맞는지 확인해 주세요.</p>
          )}
          <ReceiptCheckNote check={initial?.check} />
          {twins.length > 0 && (
            <p role="alert" className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
              같은 거래처·같은 날·같은 금액 매입이 이미 {twins.length}건 있어요 ({twins.map((t) => `${t.branch} ${won(t.total_amount)}`).join(", ")}). 같은 명세서를 두 번 올린 건 아닌지 봐 주세요.
            </p>
          )}

          <section className="space-y-2">
            <Label>무엇을 샀나요</Label>
            <Segmented<PurchaseKind> label="매입 종류" value={kind} onChange={changeKind} options={PURCHASE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="relative sm:col-span-2">
              <Label>거래처 *</Label>
              <div className="relative">
                <Building2 className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input className="pl-9" value={vendorName} placeholder="거래처 이름 (없으면 새로 등록돼요)"
                  onFocus={() => setVendorOpen(true)} onBlur={() => window.setTimeout(() => setVendorOpen(false), 150)}
                  onChange={(e) => { setVendorName(e.target.value); setVendorId(null); setVendorOpen(true); }} />
              </div>
              {vendorOpen && vendorHits.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border bg-popover shadow-lg max-h-56 overflow-y-auto">
                  {vendorHits.map((v) => (
                    <button key={v.id} type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2"
                      onMouseDown={(e) => e.preventDefault()} onClick={() => { setVendorId(v.id); setVendorName(v.name); setVendorOpen(false); }}>
                      <span className="font-medium flex-1 truncate">{v.name}</span>
                      {v.business_number && <span className="text-xs text-muted-foreground">{v.business_number}</span>}
                    </button>
                  ))}
                </div>
              )}
              {isNewVendor && <p className="text-xs text-primary mt-1">「{vendorName.trim()}」 거래처가 새로 등록돼요{vendorHits.length > 0 && <b className="block text-amber-600 dark:text-amber-400">비슷한 거래처가 있어요. 이름 칸을 눌러 목록에서 골라 주세요</b>}</p>}
            </div>
            {isNewVendor && <div><Label>사업자등록번호</Label><Input inputMode="numeric" value={bizNo} onChange={(e) => setBizNo(e.target.value)} placeholder="선택" /></div>}
            <div><Label>매입일 *</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><Label>명세서·계산서 번호</Label><Input value={docNumber} onChange={(e) => setDocNumber(e.target.value)} placeholder="선택" /></div>
            <div>
              <Label>{kind === "parts" ? "입고 지점" : "지점"}</Label>
              <Segmented<"장흥" | "강진"> label="지점" value={branch} onChange={setBranch} options={[{ value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }]} />
            </div>
          </section>

          <section className="space-y-2">
            <Label>품목</Label>
            <VatModeChips value={vatMode} onChange={setVatMode} label="단가에 부가세가 어떻게 들어 있어요?" />
            {kind === "parts" && (
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <PartCodeAutocomplete branch={branch} onSelect={(p) => void addFromStock(p)} placeholder="재고에서 부품번호·이름으로 찾아 담기 (3자 이상)" />
                <Button type="button" variant="outline" className="gap-1" onClick={() => add({ item_kind: "기타", name: "운임" })}><Plus className="h-4 w-4" />운임·기타 줄</Button>
              </div>
            )}
            {kind === "attachment" && (
              <p className="text-xs text-muted-foreground">작업기 모델이 목록에 없으면 <Link to="/attachments" className="text-primary underline">작업기 관리</Link>에서 먼저 등록하거나, 모델명을 직접 적어 주세요.</p>
            )}
            <div className="space-y-2">
              {items.map((it, n) => (
                <ItemRow key={it.key} no={n + 1} it={it} catalog={catalog} onChange={(p) => update(it.key, p)} onRemove={() => remove(it.key)}
                  last={it.item_kind === "부품" && it.part_code.trim().length >= 3 ? lastPartPrice(pastPurchases, it.part_code) : null} />
              ))}
            </div>
            <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => add()}>
              <Plus className="h-4 w-4" />{kind === "parts" ? "부품 줄 추가" : kind === "other" ? "줄 추가" : `${KIND_LABEL[kind]} 추가`}
            </Button>
            <div className="rounded-2xl bg-muted/60 px-4 py-3 grid grid-cols-3 gap-2 text-sm">
              <div><p className="text-xs text-muted-foreground">공급가액</p><p className="font-semibold tabular-nums">{won(totals.supply)}</p></div>
              <div><p className="text-xs text-muted-foreground">부가세</p><p className="font-semibold tabular-nums">{won(totals.vat)}</p></div>
              <div><p className="text-xs text-muted-foreground">합계</p><p className="text-base sm:text-lg font-extrabold tabular-nums whitespace-nowrap text-primary">{won(totals.total)}</p></div>
              {gap != null && (
                <p className={cn("col-span-3 text-sm", gap ? "text-amber-800 dark:text-amber-300" : "text-emerald-800 dark:text-emerald-300")}>
                  명세서에 찍힌 합계 <b className="tabular-nums">{won(initial!.printedTotal!)}</b>
                  {gap ? ` · ${won(Math.abs(gap))} ${gap > 0 ? "많아요" : "모자라요"}. 줄 금액과 위의 부가세 구분을 확인해 주세요` : " · 같아요"}
                </p>
              )}
            </div>
          </section>

          <section className="space-y-2">
            <Label>결제</Label>
            <div className="flex flex-wrap gap-1.5">
              {PAY_METHODS.map((m) => (
                <button key={m} type="button" onClick={() => setPayment(m)}
                  className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition-colors", payment === m ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted")}>
                  {m === "외상" ? "외상 (나중에 출금)" : m}
                </button>
              ))}
            </div>
            {payment === "카드" && (
              <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={cardId ?? ""} onChange={(e) => setCardId(e.target.value || null)} aria-label="카드">
                <option value="">어느 카드로 냈나요</option>
                {cards.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{cardLabel(c)}{c.holder ? ` · ${c.holder}` : ""}</option>)}
              </select>
            )}
            {isCredit(payment) && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">결제 예정일</span>
                <Input type="date" className="w-40" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                {dueChoices(kstToday()).map((c) => (
                  <Button key={c.label} type="button" size="sm" variant={dueDate === c.date ? "default" : "outline"} className="h-8" onClick={() => setDueDate(c.date)}>{c.label}</Button>
                ))}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={taxInvoice} onCheckedChange={(v) => setTaxInvoice(!!v)} />세금계산서 받았어요
            </label>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <Label className="flex-1">사진 <span className="font-normal text-xs text-muted-foreground">(명세서·물건 사진 — 다른 직원도 보고 확인해요)</span></Label>
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => camRef.current?.click()}><Camera className="h-4 w-4" />찍기</Button>
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => galRef.current?.click()}><ImagePlus className="h-4 w-4" />고르기</Button>
              <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { setPhotos((p) => [...p, ...Array.from(e.target.files ?? [])].slice(0, 12)); e.target.value = ""; }} />
              <input ref={galRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { setPhotos((p) => [...p, ...Array.from(e.target.files ?? [])].slice(0, 12)); e.target.value = ""; }} />
            </div>
            {photos.length > 0 ? <LocalPhotos files={photos} onRemove={(i) => setPhotos((p) => p.filter((_, n) => n !== i))} />
              : <p className="text-xs text-muted-foreground">사진이 없어요. 명세서나 들어온 물건을 찍어 두면 나중에 찾기 쉬워요.</p>}
          </section>

          <section><Label>메모</Label><Textarea rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 대호 영업소 김 과장 · 12월 말 결제" /></section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MoneyInput({ value, onChange, placeholder, label }: { value: number; onChange: (n: number) => void; placeholder?: string; label: string }) {
  return <Input aria-label={label} inputMode="numeric" className="text-right tabular-nums" value={money(value)} placeholder={placeholder} onChange={(e) => onChange(Number(digits(e.target.value)) || 0)} />;
}

function Qty({ value, onChange, int }: { value: number; onChange: (n: number) => void; int?: boolean }) {
  return (
    <Input aria-label="수량" inputMode="decimal" className="text-right tabular-nums" value={String(value)}
      onChange={(e) => { const n = Number(e.target.value.replace(/[^\d.]/g, "")) || 0; onChange(int ? Math.min(50, Math.max(1, Math.round(n) || 1)) : n); }} />
  );
}

/** 한 줄: 종류마다 칸이 다르다 */
function ItemRow({ no, it, catalog, onChange, onRemove, last }: {
  no: number; it: DraftItem; catalog: CatalogOption[]; onChange: (p: Partial<DraftItem>) => void; onRemove: () => void;
  /** 같은 부품번호의 가장 최근 매입 */ last?: PriceRow | null;
}) {
  const unit = it.item_kind === "기계" || it.item_kind === "작업기";
  const head = (
    <div className="flex items-center gap-2">
      <span className="text-xs font-semibold text-muted-foreground w-5">{no}</span>
      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold">{it.item_kind}</span>
      <span className="ml-auto text-sm font-semibold tabular-nums">{won(lineAmount(it))}</span>
      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="줄 지우기" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
    </div>
  );

  if (it.item_kind === "부품") {
    return (
      <div className="rounded-2xl border p-2.5 space-y-2">
        {head}
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-[9rem_1fr_4.5rem_7rem]">
          <Input aria-label="부품번호" className="font-mono" value={it.part_code} onChange={(e) => onChange({ part_code: e.target.value.toUpperCase() })} placeholder="부품번호" />
          <Input aria-label="품명" value={it.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="품명" />
          <Qty value={it.quantity} onChange={(n) => onChange({ quantity: n })} />
          <MoneyInput label="단가" value={it.unit_price} onChange={(n) => onChange({ unit_price: n })} placeholder="매입 단가" />
        </div>
        {!it.part_code.trim() && it.name.trim() && <p className="text-[11px] text-muted-foreground">부품번호가 없으면 거래처+품명으로 번호를 만들어 재고에 넣어요.</p>}
        {last && (
          <p className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-1.5">
            <span>지난번 매입가 <b className="text-foreground tabular-nums">{won(last.unit_price)}</b> ({last.vendor} · {last.date})</span>
            {it.unit_price > 0 && it.unit_price !== last.unit_price && (
              <span className={cn("font-semibold tabular-nums", it.unit_price > last.unit_price ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                {it.unit_price > last.unit_price ? "▲" : "▼"} {won(Math.abs(it.unit_price - last.unit_price))}
              </span>
            )}
            {!it.unit_price && <button type="button" className="text-primary font-semibold" onClick={() => onChange({ unit_price: last.unit_price })}>그 값으로</button>}
          </p>
        )}
      </div>
    );
  }
  if (it.item_kind === "기타") {
    return (
      <div className="rounded-2xl border p-2.5 space-y-2">
        {head}
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-[1fr_9rem_4.5rem_7rem]">
          <Input aria-label="내용" className="col-span-2 sm:col-span-1" value={it.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="내용 (예: 운임, 공구, 수리비)" />
          <select aria-label="지출 분류" className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm" value={it.expense_category} onChange={(e) => onChange({ expense_category: e.target.value })}>
            {categoryChoices(it.expense_category).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <Qty value={it.quantity} onChange={(n) => onChange({ quantity: n })} />
          <MoneyInput label="단가" value={it.unit_price} onChange={(n) => onChange({ unit_price: n })} placeholder="단가" />
        </div>
      </div>
    );
  }
  // 기계 · 작업기: 한 대씩 제조번호
  const serials = Array.from({ length: Math.max(1, Math.round(it.quantity) || 1) }, (_, i) => it.serials[i] ?? "");
  return (
    <div className="rounded-2xl border p-2.5 space-y-2 min-w-0">
      {head}
      {it.item_kind === "기계" ? (
        <div className="space-y-2">
          <MachineModelField value={it.name} onChange={(v) => onChange({ name: v })}
            onPick={(m) => onChange({ name: m.model, classification: m.classification, manufacturer: m.manufacturer && MANUFACTURERS.includes(m.manufacturer) ? m.manufacturer : it.manufacturer })} />
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-3">
            <select aria-label="제조사" className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm" value={it.manufacturer} onChange={(e) => onChange({ manufacturer: e.target.value })}>
              {MANUFACTURERS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select aria-label="기종" className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm" value={it.classification} onChange={(e) => onChange({ classification: e.target.value })}>
              {classificationChoices(it.classification).map((c) => <option key={c} value={c}>{classificationLabel(c)}</option>)}
            </select>
            <Segmented<string> label="새것·중고" value={it.machine_type} onChange={(v) => onChange({ machine_type: v })} options={[{ value: "새기계", label: "새기계" }, { value: "중고기계", label: "중고" }]} />
          </div>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr] min-w-0">
          <select aria-label="작업기 모델" className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm" value={it.catalog_id ?? ""}
            onChange={(e) => {
              const c = catalog.find((x) => x.id === e.target.value);
              onChange(c ? { catalog_id: c.id, name: (c.model || c.name).toUpperCase(), manufacturer: c.brand } : { catalog_id: null });
            }}>
            <option value="">작업기 관리에서 고르기</option>
            {catalog.map((c) => <option key={c.id} value={c.id}>{c.brand} · {c.name}{c.model && !c.name.includes(c.model) ? ` (${c.model})` : ""}</option>)}
          </select>
          <Input aria-label="모델명" value={it.name} onChange={(e) => onChange({ name: e.target.value.toUpperCase(), catalog_id: null })} placeholder="모델명 (예: KR5500++)" />
        </div>
      )}
      <div className="grid gap-2 grid-cols-2">
        <div><Label className="text-xs">대수</Label><Qty int value={it.quantity} onChange={(n) => onChange({ quantity: n })} /></div>
        <div><Label className="text-xs">대당 매입가</Label><MoneyInput label="대당 매입가" value={it.unit_price} onChange={(n) => onChange({ unit_price: n })} placeholder="0" /></div>
      </div>
      {unit && (
        <div className="space-y-1">
          <Label className="text-xs">제조번호 {it.item_kind === "기계" && it.manufacturer === "얀마" ? "(얀마는 꼭)" : "(모르면 비워 두세요)"}</Label>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {serials.map((s, i) => (
              <Input key={i} value={s} placeholder={serials.length > 1 ? `${i + 1}번째 제조번호` : "제조번호"}
                onChange={(e) => { const next = [...serials]; next[i] = e.target.value; onChange({ serials: next }); }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 아직 안 올린 사진 미리보기 */
function LocalPhotos({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {urls.map((u, i) => (
        <div key={u} className="relative h-20 w-20 shrink-0 rounded-xl overflow-hidden border bg-muted">
          <img src={u} alt="" className="h-full w-full object-cover" />
          <button type="button" aria-label="사진 빼기" onClick={() => onRemove(i)} className="absolute top-1 right-1 rounded-full bg-background/80 p-0.5"><X className="h-3.5 w-3.5" /></button>
        </div>
      ))}
    </div>
  );
}
